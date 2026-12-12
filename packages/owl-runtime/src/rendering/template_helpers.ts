import {
  atomSymbol,
  computed,
  markRaw,
  OwlError,
  ReactiveValue,
  signal,
  STATUS,
  untrack,
} from "@odoo/owl-core";
import type { App } from "../app";
import { ComponentNode, propsChanged, resolveInstance } from "../component_node";
import {
  catcher,
  Content,
  EffectKind,
  getCurrentOwner,
  inTransition,
  keyed,
  LazyValue,
  list,
  multi,
  out,
  Owner,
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

function defineComputed(target: any, key: string, fn: () => any) {
  Object.defineProperty(target, key, {
    get: computed(fn),
    enumerable: true,
    configurable: true,
  });
}

/**
 * t-set: a new context layer. A value given as a function is a getter, computed
 * when read (and kept up to date), in the previous layer.
 */
function tset(ctx: any, name: string, isGetter: boolean, value: any): any {
  const result = Object.create(ctx);
  if (isGetter) {
    defineComputed(result, name, value);
  } else {
    // defined, not assigned: it may shadow an inherited getter
    Object.defineProperty(result, name, {
      value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }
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
      for (const key in attrs) {
        defineComputed(slot, key, attrs[key]);
      }
    }
  }
  return markRaw(slots);
}

function lazy(fn: () => Content): LazyValue {
  return new LazyValue(fn);
}

/** the context of a t-call: its attributes are getters on the caller context */
function callCtx(base: any, getters: Record<string, () => any>, zeroFn: (() => Content) | null) {
  const result = base ? Object.create(base) : {};
  for (const key in getters) {
    defineComputed(result, key, getters[key]);
  }
  if (zeroFn) {
    result[zero] = zeroFn;
  }
  return result;
}

function callTemplate(name: string, owner: any, app: App, ctx: any, node: ComponentNode): Content {
  return app.getTemplate(name).call(owner, ctx, node);
}

const viewArgs = Symbol("view arguments");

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
  const slot = (ctx[viewArgs] ?? ctx.__owl__.props).slots?.[name];
  if (slot && slot.__render) {
    const slotCtx = Object.create(slot.__ctx || {});
    if (slot.__scope) {
      const slotScope = dynScope ? Object.assign({}, dynScope()) : {};
      for (const key in scope) {
        defineComputed(slotScope, key, scope[key]);
      }
      slotCtx[slot.__scope] = slotScope;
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

/**
 * A child component. Its props are computed by a render effect in the parent:
 * the first run creates the component, the next ones update its props. A
 * component that is not mounted yet (waiting for onWillStart, or in a content
 * waiting for a transition) is re-created instead, as with the vdom runtime:
 * its onWillStart hooks run again, with the new props.
 */
class ComponentSite implements Content {
  C: any;
  node: ComponentNode;
  owner: Owner;
  child: ComponentNode | null = null;
  // if the component could not be created
  empty: Content | null = null;

  constructor(C: any, node: ComponentNode, propsFn: () => any) {
    this.C = C;
    this.node = node;
    this.owner = getCurrentOwner();
    let failed = false;
    renderEffect(() => {
      const props = propsFn();
      const child = this.child;
      if (child) {
        untrack(() =>
          child.status === STATUS.NEW && (child.pending || !child.owner.boundary?.hidden)
            ? this.recreate(props)
            : child.updateProps(props)
        );
        return;
      }
      if (failed) {
        return;
      }
      untrack(() => {
        try {
          const child = this.create(props, null);
          // The props themselves may have suspended on the first read.
          if (this.empty) {
            const placeholder = this.empty.firstNode();
            if (placeholder.parentNode) child.mount(placeholder.parentNode, placeholder);
            this.empty.remove();
            this.empty = null;
          }
        } catch (e) {
          failed = true;
          throw e;
        }
      });
    }, EffectKind.PROPS);
    if (!this.child) {
      this.empty = text("");
    }
  }

  create(props: any, previous: ComponentNode | null): ComponentNode {
    const node = this.node;
    const child = new ComponentNode(this.C, props, node.app, node.pluginManager, node, this.owner);
    this.child = child;
    const components = this.owner.components;
    const index = previous ? components.indexOf(previous) : -1;
    if (index >= 0) {
      components[index] = child;
    } else {
      components.push(child);
    }
    try {
      child.start();
    } catch (error) {
      handleError({ node: child, error });
    }
    return child;
  }

  recreate(props: any) {
    const previous = this.child!;
    if (!propsChanged(previous.props, props)) {
      return;
    }
    // its transition cannot commit while the component is replaced
    const transition =
      previous.transition && !previous.transition.committed ? previous.transition : null;
    transition?.add();
    try {
      const first = previous.firstNode();
      const parent = first.parentNode;
      const next = previous.lastNode().nextSibling;
      previous.destroy();
      const child = inTransition(transition, () => this.create(props, previous));
      if (parent) {
        child.mount(parent, next);
      }
    } finally {
      transition?.decrement();
    }
  }

  current(): Content {
    return this.child || this.empty!;
  }

  mount(parent: Node, ref: Node | null) {
    this.current().mount(parent, ref);
  }

  remove() {
    this.current().remove();
  }

  firstNode(): Node {
    return this.current().firstNode();
  }

  lastNode(): Node {
    return this.current().lastNode();
  }
}

function createComponent(C: any, node: ComponentNode, propsFn: () => any): Content {
  return new ComponentSite(C, node, propsFn);
}

function component(
  parent: any,
  ctx: any,
  node: ComponentNode,
  name: string,
  propsFn: () => any
): Content {
  const dot = name.indexOf(".");
  if (dot === -1) return createComponent(resolveComponent(parent, name), node, propsFn);

  // The provider supplies only `this`. The current owner keeps all DOM,
  // subscriptions and child instances created by this occurrence of the view.
  const C = resolveComponent(parent, name.slice(0, dot));
  const instance = resolveInstance(C, node, true);
  const template = instance.constructor[name.slice(dot + 1)];
  if (typeof template !== "string") throw new OwlError(`Unknown view "${name}"`);
  const args = computed(propsFn);
  const locals = new Proxy(
    { this: instance, __owl__: node },
    {
      get(target: any, key) {
        if (key === "this" || key === "__owl__") return target[key];
        return key === viewArgs ? args() : args()[key];
      },
    }
  );
  return node.app.getTemplate(template).call(instance, locals, node);
}

function dynamicComponent(
  parent: any,
  ctx: any,
  node: ComponentNode,
  classFn: () => any,
  propsFn: () => any
): Content {
  return keyed(classFn, (C) => (C ? createComponent(C, node, propsFn) : text("")));
}

/** a .signal prop: one signal per component site, set by the props effect */
function propSignal(): (value: any) => ReactiveValue<any> {
  const s = signal<any>(undefined);
  const readonly = computed(s);
  return (value: any) => {
    s.set(value);
    return readonly;
  };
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
  fn.call(ctx["this"], ev);
}

function modelExpr(value: any) {
  if (typeof value !== "function" || typeof value.set !== "function") {
    throw new OwlError(
      `Invalid t-model expression: expression should evaluate to a function with a 'set' method defined on it`
    );
  }
  return value;
}

export const helpers = {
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
  dynamicComponent,
  tset,
  lazy,
  makeSlots,
  withDefault,
  zero,
  createRef,
  propSignal,
  modelExpr,
  toNumber,
  callHandler,
  markRaw,
  OwlError,
};
