import type { Template } from "@odoo/owl-compiler";
import { atomSymbol, computed, withOwner, markRaw, OwlError } from "@odoo/owl-core";
import { ComponentNode, ComponentRow } from "../component_node";
import {
  attach,
  Branch,
  type ComponentRows,
  disposeTree,
  catcher,
  Content,
  getCurrentOwner,
  keyed,
  LazyValue,
  list,
  multi,
  out,
  text,
  toggle,
} from "./content";
import { handleError } from "./error_handling";

/**
 * This file contains utility functions that will be injected in each template,
 * to perform various useful tasks in the compiled code.
 */

function withDefault(value: any, defaultValue: any): any {
  return value === undefined || value === null || value === false ? defaultValue : value;
}

const zero = Symbol("zero");

/** t-out="0": the body of the t-call that called the current template */
function callZero(ctx: any): Content {
  const fn = ctx?.[zero];
  return fn ? fn() : text("");
}

// Only t-set wraps expressions in a computed. Arguments, including functions,
// are ordinary values captured when the template or component is created.
function tset(ctx: any, name: string, value: any) {
  const descriptor = typeof value === "function" ? { get: computed(value) } : { value };
  return Object.defineProperty(Object.create(ctx), name, { ...descriptor, enumerable: true });
}

function withSlots(args: any, slots: Record<string, any>) {
  args.slots = markRaw({ ...slots, ...args.slots });
  return args;
}

function lazy(fn: () => Content): LazyValue {
  return new LazyValue(fn);
}

// A call starts a fresh lexical scope. Only the receiver and rendering
// metadata cross the boundary. Its lazy body closes over the caller.
function callTemplate(
  name: string,
  owner: any,
  caller: any,
  args: any,
  node: ComponentNode,
  refs?: Record<string, Template>
): Content {
  if (!("this" in args)) args.this = caller === null ? owner : caller.this;
  args.__owl__ = caller?.__owl__ ?? node;
  if (caller?.[viewSlots]) args[viewSlots] = caller[viewSlots];
  return node.app.getTemplate(refs?.[name] ?? name).call(owner, args, node);
}

const viewSlots = Symbol("view slots");

export function defaultSlot(ctx: any, node: ComponentNode): Content {
  return callSlot(ctx, node, "default", null, null);
}

function callSlot(
  ctx: any,
  node: ComponentNode,
  name: string,
  scope: Record<string, any> | null,
  defaultContent: (() => Content) | null
): Content {
  const slots = ctx?.[viewSlots] ?? (ctx?.__owl__ ?? node).props.slots;
  const slot = slots?.[name];
  if (slot?.__render) {
    const slotCtx = Object.create(slot.__ctx || {});
    if (slot.__scope) {
      Object.defineProperty(slotCtx, slot.__scope, { value: scope ?? {}, enumerable: true });
    }
    return slot.__render(slotCtx, node);
  }
  return defaultContent ? defaultContent() : text("");
}

function resolveComponent(parent: any, name: string): any {
  const components = parent.constructor.components;
  if (!components) {
    throw new OwlError(
      `Cannot find the definition of component "${name}", missing static components key in parent`
    );
  }
  const C = components[name];
  if (!C) {
    throw new OwlError(`Cannot find the definition of component "${name}"`);
  } else if (typeof C !== "function" || !C.prototype) {
    throw new OwlError(`"${name}" is not a class`);
  }
  return C;
}

function createChild(
  C: any,
  node: ComponentNode,
  props: Record<string, any>,
  row?: ComponentRow
): Content {
  const owner = getCurrentOwner();
  let child: ComponentNode | undefined;
  try {
    const scope = row ?? new ComponentNode(node.app, node, owner.node);
    const template = scope.initComponent(C, props);
    if (!row) attach(owner, scope);
    child = scope;
    return child.renderContent(template);
  } catch (error) {
    handleError({ node: child ?? owner.node, error });
    return text("");
  }
}

function component(
  parent: any,
  node: ComponentNode,
  name: string,
  props: Record<string, any>
): Content {
  return createChild(resolveComponent(parent, name), node, props);
}

function componentRows(
  parent: any,
  node: ComponentNode,
  name: string,
  props: (ctx: any) => Record<string, any>
): ComponentRows {
  // Evaluate arguments as caller code, outside the new component's scope.
  // Reuse the empty frame unless an expression acquires its own resources.
  let frame: Branch | undefined;
  function build(row: ComponentRow, ctx: any) {
    const inputs = frame!;
    let args, C;
    try {
      args = props(ctx);
      C = resolveComponent(parent, name);
    } finally {
      if (inputs.cleanups || inputs.children || inputs.pending) {
        frame = undefined;
        row.onDestroy(() => disposeTree(inputs));
      }
    }
    return createChild(C, node, args, row);
  }
  return {
    create: (owner) => new ComponentRow(node, owner),
    render(row, ctx) {
      frame ??= new Branch(null, row.parent);
      return withOwner(frame, build, row, ctx);
    },
  };
}

function view(parent: any, node: ComponentNode, name: string, args: Record<string, any>): Content {
  const dot = name.indexOf(".");
  const C = resolveComponent(parent, name.slice(0, dot));
  const instance = node.resolve(C, true);
  const template = instance.constructor[name.slice(dot + 1)];
  if (typeof template !== "string" && typeof template !== "function")
    throw new OwlError(`Unknown view "${name}"`);
  const locals = Object.assign(Object.create(null), args);
  locals.this = instance;
  locals.__owl__ = node;
  locals[viewSlots] = args.slots ?? {};
  return node.app.getTemplate(template).call(instance, locals, node);
}

function dynamicComponent(node: ComponentNode, classFn: () => any, args: () => any): Content {
  return keyed(classFn, (C) => (C ? createChild(C, node, args()) : text("")));
}

function createRef(ref: any) {
  if (!ref) {
    throw new OwlError(`Ref is undefined or null`);
  }
  if (ref.add && ref.delete) {
    return (el: HTMLElement | null, previousEl: HTMLElement | null) => {
      if (previousEl) {
        ref.delete(previousEl);
      }
      if (el) {
        ref.add(el);
      }
    };
  }
  if (ref.set) {
    // A sibling (e.g. t-if/t-else with a shared ref) may have taken the ref
    // over: only clear it if it still points to our element.
    const atom = ref[atomSymbol];
    return (el: HTMLElement | null, previousEl: HTMLElement | null) => {
      if (previousEl && (!atom || atom.value === previousEl)) {
        ref.set(null);
      }
      if (el) {
        ref.set(el);
      }
    };
  }
  throw new OwlError(
    `Ref should implement either a 'set' function or 'add' and 'delete' functions`
  );
}

function toNumber(val: string): number | string {
  const n = parseFloat(val);
  return isNaN(n) ? val : n;
}

function callHandler(fn: any, receiver: any, ev: Event) {
  if (typeof fn !== "function") {
    throw new OwlError(
      `Invalid handler expression: the \`t-on\` expression should evaluate to a function, but got '${typeof fn}'. ` +
        `Did you mean to use an arrow function? (e.g. \`t-on-click="() => expr"\`)`
    );
  }
  return fn.call(receiver, ev);
}

function modelExpr(value: any) {
  if (typeof value !== "function" || typeof value.set !== "function") {
    throw new OwlError(
      `Invalid t-model expression: expression should evaluate to a function with a 'set' method defined on it`
    );
  }
  return value;
}

export {
  text,
  multi,
  toggle,
  keyed,
  list,
  out,
  catcher,
  callZero,
  callTemplate,
  zero,
  callSlot,
  component,
  componentRows,
  view,
  dynamicComponent,
  tset,
  lazy,
  withSlots,
  withDefault,
  createRef,
  modelExpr,
  toNumber,
  callHandler,
  markRaw,
};
