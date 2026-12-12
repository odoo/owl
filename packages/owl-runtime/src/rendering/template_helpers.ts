import type { Template } from "@odoo/owl-compiler";
import { atomSymbol, computed, markRaw, OwlError, untrack } from "@odoo/owl-core";
import { eventHost } from "../event_handling";
import { ComponentNode } from "../component_node";
import {
  catcher,
  Content,
  EffectKind,
  keyed,
  LazyValue,
  list,
  multi,
  out,
  Region,
  renderEffect,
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
  const fn = ctx[zero];
  return fn ? fn() : text("");
}

// Only expressions arrive as functions. A callback expression is itself wrapped
// in a getter. Define an own property so a local can shadow an inherited getter.
function defineLocal(target: any, key: string, value: any) {
  const descriptor: PropertyDescriptor = { enumerable: true, configurable: true };
  if (typeof value === "function") {
    descriptor.get = computed(value);
  } else {
    descriptor.value = value;
    descriptor.writable = true;
  }
  Object.defineProperty(target, key, descriptor);
}

function defineLocals(target: any, getters: Record<string, () => any> | null) {
  for (const key in getters) {
    defineLocal(target, key, getters[key]);
  }
  return target;
}

function tset(ctx: any, name: string, value: any) {
  const result = Object.create(ctx);
  defineLocal(result, name, value);
  return result;
}

/**
 * The slots given to a component, created once. The attributes of a slot
 * (`<t t-set-slot="x" title="..."/>`) are getters, computed when read.
 */
function makeSlots(slots: Record<string, any>): Record<string, any> {
  for (const name in slots) {
    const slot = slots[name];
    const attrs = slot.__attrs;
    if (attrs) {
      delete slot.__attrs;
      defineLocals(slot, attrs);
    }
  }
  return markRaw(slots);
}

function lazy(fn: () => Content): LazyValue {
  return new LazyValue(fn);
}

/** the context of a t-call: its attributes are getters on the caller context */
function callCtx(base: any, getters: Record<string, () => any>, zeroFn: (() => Content) | null) {
  const result = defineLocals(base ? Object.create(base) : {}, getters);
  if (zeroFn) {
    result[zero] = zeroFn;
  }
  return result;
}

function callTemplate(
  name: string,
  owner: any,
  ctx: any,
  node: ComponentNode,
  refs?: Record<string, Template>
): Content {
  return node.app.getTemplate(refs?.[name] ?? name).call(owner, ctx, node);
}

const viewSlots = Symbol("view slots");

export function defaultSlot(ctx: any, node: ComponentNode): Content {
  return callSlot(ctx, node, "default", null, null, null);
}

function callSlot(
  ctx: any,
  node: ComponentNode,
  name: string,
  scope: Record<string, () => any> | null,
  dynScope: (() => any) | null,
  defaultContent: (() => Content) | null
): Content {
  const slots = ctx[viewSlots];
  // A dynamic slots argument can itself suspend or change which slot is used.
  if (typeof slots === "function") {
    return keyed(
      () => slots()?.[name],
      (slot) => renderSlot(slot, node, scope, dynScope, defaultContent)
    );
  }
  return renderSlot(
    (slots ?? ctx.__owl__.props.slots)?.[name],
    node,
    scope,
    dynScope,
    defaultContent
  );
}

function renderSlot(
  slot: any,
  node: ComponentNode,
  scope: Record<string, () => any> | null,
  dynScope: (() => any) | null,
  defaultContent: (() => Content) | null
): Content {
  if (slot && slot.__render) {
    const slotCtx = Object.create(slot.__ctx || {});
    slotCtx[eventHost] = node;
    if (slot.__scope) {
      const slotScope = dynScope
        ? () => defineLocals({ ...dynScope() }, scope)
        : defineLocals({}, scope);
      defineLocal(slotCtx, slot.__scope, slotScope);
    }
    return slot.__render(slotCtx, node);
  }
  if (defaultContent) {
    return defaultContent();
  }
  return text("");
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

/** The first successful props read creates the child. Subsequent reads
 * update the same instance, even while its loading boundary is hidden. */
class ComponentSite extends Region {
  constructor(C: any, node: ComponentNode, propsFn: () => any) {
    super();
    let child: ComponentNode | undefined;
    this.init(() => {
      const props = propsFn();
      untrack(() => {
        if (child) {
          child.updateProps(props);
          return;
        }
        child = new ComponentNode(C, props, node.app, node, this.owner);
        try {
          this.show(C, child.renderContent(), null);
        } catch (error) {
          handleError({ node: child, error });
        }
      });
    }, EffectKind.PROPS);
  }
}

function component(
  parent: any,
  ctx: any,
  node: ComponentNode,
  name: string,
  propsFn: () => any
): Content {
  return new ComponentSite(resolveComponent(parent, name), node, propsFn);
}

// A named view borrows its instance, but owns its locals at the insertion site.
function view(
  parent: any,
  node: ComponentNode,
  name: string,
  getters: Record<string, () => any>,
  spread: (() => any) | null,
  slots: Record<string, any> | null
): Content {
  const dot = name.indexOf(".");
  const C = resolveComponent(parent, name.slice(0, dot));
  const instance = node.resolve(C, true);
  const template = instance.constructor[name.slice(dot + 1)];
  if (typeof template !== "string" && typeof template !== "function")
    throw new OwlError(`Unknown view "${name}"`);
  const dynamic = spread && computed(spread);
  // Only a spread needs a fallback for names unknown at compile time. Never
  // consult it for internal symbols, such as a loop's row or an event host.
  const locals = dynamic
    ? new Proxy(Object.create(null), {
        get(target, key) {
          return typeof key === "string" && !Object.hasOwn(target, key)
            ? dynamic()?.[key]
            : target[key];
        },
      })
    : Object.create(null);
  delete getters.this;
  delete getters.__owl__;
  locals.this = instance;
  locals.__owl__ = node;
  if (getters.slots || dynamic) {
    const read = getters.slots || (() => dynamic!()?.slots);
    getters.slots = slots ? () => markRaw(Object.assign({}, slots, read())) : read;
    locals[viewSlots] = () => locals.slots;
  } else {
    locals[viewSlots] = slots ?? {};
    locals.slots = slots ?? undefined;
  }
  defineLocals(locals, getters);
  return node.app.getTemplate(template).call(instance, locals, node);
}

function dynamicComponent(
  parent: any,
  ctx: any,
  node: ComponentNode,
  classFn: () => any,
  propsFn: () => any
): Content {
  return keyed(classFn, (C) => (C ? new ComponentSite(C, node, propsFn) : text("")));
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

function callHandler(fn: any, ctx: any, ev: Event) {
  if (typeof fn !== "function") {
    throw new OwlError(
      `Invalid handler expression: the \`t-on\` expression should evaluate to a function, but got '${typeof fn}'. ` +
        `Did you mean to use an arrow function? (e.g. \`t-on-click="() => expr"\`)`
    );
  }
  return fn.call(ctx["this"], ev);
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
  renderEffect,
  callZero,
  callTemplate,
  callCtx,
  callSlot,
  component,
  view,
  dynamicComponent,
  tset,
  lazy,
  makeSlots,
  withDefault,
  createRef,
  modelExpr,
  toNumber,
  callHandler,
  markRaw,
};
