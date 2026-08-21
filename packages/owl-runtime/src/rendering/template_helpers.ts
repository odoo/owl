import {
  atomSymbol,
  computed,
  getCurrentComputation,
  markRaw,
  OwlError,
  ReactiveValue,
  setComputation,
  shallowEqual,
  signal,
  Signal,
  STATUS,
  untrack,
  updateComputation,
} from "@odoo/owl-core";
import type { TemplateHelpers } from "@odoo/owl-compiler";
import { App } from "../app";
import { BDom, createCatcher, html, multi, text, toggler } from "@odoo/owl-blockdom";
import { Component } from "../component";
import { ComponentNode } from "../component_node";
import { Markup } from "../utils";
import { fibersInError, handleError } from "./error_handling";
import { APPLIED_TO_DOM, Fiber, makeChildFiber, subRootHosts } from "./fibers";

const ObjectCreate = Object.create;
/**
 * This file contains utility functions that will be injected in each template,
 * to perform various useful tasks in the compiled code.
 */

function withDefault(value: any, defaultValue: any): any {
  return value === undefined || value === null || value === false ? defaultValue : value;
}

function callSlot(
  ctx: any,
  parent: any,
  key: string,
  name: string,
  dynamic: boolean,
  extra: any,
  defaultContent?: (ctx: any, node: any, key: string) => BDom
): BDom {
  key = key + "__slot_" + name;
  const slots = ctx.__owl__.props.slots || {};
  const { __render, __ctx, __scope } = slots[name] || {};
  const slotScope = ObjectCreate(__ctx || {});
  if (__scope) {
    slotScope[__scope] = extra;
  }
  const slotBDom = __render ? __render(slotScope, parent, key) : null;
  if (defaultContent) {
    let child1: BDom | undefined = undefined;
    let child2: BDom | undefined = undefined;
    if (slotBDom) {
      child1 = dynamic ? toggler(name, slotBDom) : slotBDom;
    } else {
      child2 = defaultContent(ctx, parent, key + "__default");
    }
    return multi([child1, child2]);
  }
  return slotBDom || text("");
}

function withKey(elem: any, k: string) {
  elem.key = k;
  return elem;
}

function prepareList(collection: unknown): [unknown[], unknown[], number, undefined[]] {
  let keys: unknown[];
  let values: unknown[];

  if (Array.isArray(collection)) {
    keys = collection;
    values = collection;
  } else if (collection instanceof Map) {
    keys = [...collection.keys()];
    values = [...collection.values()];
  } else if (Symbol.iterator in Object(collection)) {
    keys = [...(<Iterable<unknown>>collection)];
    values = keys;
  } else if (collection && typeof collection === "object") {
    values = Object.values(collection);
    keys = Object.keys(collection);
  } else {
    throw new OwlError(`Invalid loop expression: "${collection}" is not iterable`);
  }
  const n = values.length;
  return [keys, values, n, new Array(n)];
}

function toNumber(val: string): number | string {
  const n = parseFloat(val);
  return isNaN(n) ? val : n;
}

class LazyValue {
  fn: any;
  ctx: any;
  component: any;
  node: any;
  key: any;

  constructor(fn: any, ctx: any, component: any, node: any, key: any) {
    this.fn = fn;
    this.ctx = ctx;
    this.component = component;
    this.node = node;
    this.key = key;
  }

  evaluate(): any {
    return this.fn.call(this.component, this.ctx, this.node, this.key);
  }

  toString() {
    return this.evaluate().toString();
  }
}

/*
 * Safely outputs `value` as a block depending on the nature of `value`
 */
export function safeOutput(value: any, defaultValue?: any): ReturnType<typeof toggler> {
  if (value === undefined || value === null) {
    return defaultValue ? toggler("default", defaultValue) : toggler("undefined", text(""));
  }
  let safeKey;
  let block;
  if (value instanceof Markup) {
    safeKey = `string_safe`;
    block = html(value as string);
  } else if (value instanceof LazyValue) {
    safeKey = `lazy_value`;
    block = value.evaluate();
  } else {
    safeKey = "string_unsafe";
    block = text(value);
  }
  return toggler(safeKey, block);
}

function createRef(ref: any, node: ComponentNode) {
  if (!ref) {
    throw new OwlError(`Ref is undefined or null`);
  }

  let add: (el: HTMLElement) => void;
  let remove: (el: HTMLElement) => void;

  if (ref.add && ref.delete) {
    add = ref.add.bind(ref);
    remove = ref.delete.bind(ref);
  } else if (ref.set) {
    add = ref.set.bind(ref);
    // A sibling slot in the same patch may have already taken ownership of the
    // signal (e.g. t-if/t-else swap with a shared ref). In that case the new
    // element is mounted before this branch's remove runs, so only clear the
    // ref if it still points to the element we're unbinding.
    const atom = (ref as any)[atomSymbol];
    remove = atom
      ? (prevEl: HTMLElement) => {
          if (atom.value === prevEl) ref.set(null);
        }
      : () => ref.set(null);
    // The block-ref callback above only fires when this block's own remove() is
    // called. When an enclosing block is removed in bulk (e.g. a slot host),
    // the callback is skipped and the signal would keep pointing at a detached
    // element. Track the ref on its host component, which clears it on unmount
    // and sweeps detached refs after each patch. `node` is the host even for
    // forwarded slot content (createRef sees the innermost host via callSlot).
    if (atom) {
      node.trackRef(ref, atom);
    }
  } else {
    throw new OwlError(
      `Ref should implement either a 'set' function or 'add' and 'delete' functions`
    );
  }

  return (el: HTMLElement | null, previousEl: HTMLElement | null) => {
    if (previousEl) {
      remove(previousEl);
    }
    if (el) {
      add(el);
    }
  };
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

export interface CachedComputed {
  value: ReactiveValue<any>;
  captures?: Signal<any[]>;
}

function ancestorsOf(node: ComponentNode): ComponentNode[] {
  const ancestors: ComponentNode[] = [];
  for (
    let current: ComponentNode | null = node;
    current;
    current = current.parent || subRootHosts.get(current) || null
  ) {
    ancestors.push(current);
  }
  return ancestors;
}

// applied and in error: a fiber that handleError put back on its node after a hook crashed
function hasUnappliedRender(node: ComponentNode): boolean {
  const fiber = node.fiber;
  return !!fiber && !(fiber.renderState & APPLIED_TO_DOM && fibersInError.has(fiber));
}

function findUnappliedRenders(node: ComponentNode): ComponentNode[] {
  const ancestors = ancestorsOf(node);
  // top down: a notified render that did not run yet creates its fiber here
  // and cancels the pending fibers of the nodes below
  for (let i = ancestors.length - 1; i >= 0; i--) {
    updateComputation(ancestors[i].signalComputation);
  }
  return ancestors.filter(hasUnappliedRender);
}

// `fn` runs inside the cached computed, never here, so the parent's render
// does not subscribe to what the `.signal=` expression reads.
function toComputed(
  node: ComponentNode,
  cacheKey: string,
  fn: (captures: any[]) => any,
  captures?: any[]
): ReactiveValue<any> {
  const cache = (node.computedCache ||= new Map());
  if (node.fiber) {
    (node.fiber.reachedComputedKeys ||= new Set()).add(cacheKey);
  }
  const existing = cache.get(cacheKey);
  if (existing) {
    existing.captures?.set(captures!);
    return existing.value;
  }
  const entry: CachedComputed = {} as CachedComputed;
  let evaluate = fn as () => any;
  if (captures) {
    const capturesSignal = signal(captures, { equals: shallowEqual });
    entry.captures = capturesSignal;
    evaluate = () => fn(capturesSignal());
  }
  const rerun = signal(undefined);
  // weak: the cache outlives the fiber tree of the render that created it
  const createdIn = node.fiber ? new WeakRef(node.fiber) : null;
  // makeRootFiber reuses a pending fiber for the next render and bumps its recycle count
  const createdAt = node.fiber ? node.fiber.renderState >> 1 : -1;
  const topmostRoot = ancestorsOf(node).filter(hasUnappliedRender).at(-1)?.fiber!.root;
  const createdRoot = topmostRoot ? new WeakRef(topmostRoot) : null;
  let evaluated = false;
  let last: any;
  entry.value = computed(() => {
    rerun();
    try {
      last = evaluate();
      evaluated = true;
      return last;
    } catch (error) {
      if (node.status >= STATUS.DESTROYED || cache.get(cacheKey) !== entry) {
        return last;
      }
      // a t-if guard of a render not applied yet may no longer hold
      const unapplied = findUnappliedRenders(node);
      if (!unapplied.length) {
        untrack(() => handleError({ node, error }));
        return last;
      }
      if (
        !evaluated &&
        node.fiber === createdIn?.deref() &&
        node.fiber!.renderState >> 1 === createdAt &&
        unapplied[unapplied.length - 1].fiber!.root === createdRoot?.deref()
      ) {
        throw error;
      }
      (unapplied[0].rerunOnPatch ||= new Set()).add(rerun);
      return last;
    }
  });
  cache.set(cacheKey, entry);
  return entry.value;
}

function modelExpr(value: any) {
  if (typeof value !== "function" || typeof value.set !== "function") {
    throw new OwlError(
      `Invalid t-model expression: expression should evaluate to a function with a 'set' method defined on it`
    );
  }
  return value;
}

function createComponent<P extends Record<string, any>>(
  app: App,
  name: string | null,
  isStatic: boolean,
  hasSlotsProp: boolean,
  hasDynamicPropList: boolean,
  propList: string[]
) {
  const isDynamic = !isStatic;
  let arePropsDifferent: (p1: P, p2: P) => boolean;
  const hasNoProp = propList.length === 0;
  if (hasSlotsProp) {
    arePropsDifferent = (_1, _2) => true;
  } else if (hasDynamicPropList) {
    arePropsDifferent = function (props1: P, props2: P) {
      for (let k in props1) {
        if (props1[k] !== props2[k]) {
          return true;
        }
      }
      return Object.keys(props1).length !== Object.keys(props2).length;
    };
  } else if (hasNoProp) {
    arePropsDifferent = (_1: any, _2: any) => false;
  } else {
    arePropsDifferent = function (props1: P, props2: P) {
      for (let p of propList) {
        if (props1[p] !== props2[p]) {
          return true;
        }
      }
      return false;
    };
  }

  const initiateRender = ComponentNode.prototype.initiateRender;

  return (props: P, key: string, ctx: ComponentNode, parent: any, C: any) => {
    let children = ctx.children;
    let node: any = children[key];
    if (isDynamic && node && node.component.constructor !== C) {
      node = undefined;
    }
    const parentFiber = ctx.fiber!;
    if (node) {
      if (arePropsDifferent(node.props, props) || parentFiber.deep || node.forceNextRender) {
        node.forceNextRender = false;
        const hooks = node.willUpdateProps;
        const fiber = makeChildFiber(node, parentFiber);
        node.fiber = fiber;
        const parentRoot = parentFiber.root!;
        if (node.willPatch.length) parentRoot.willPatch.push(fiber);
        if (node.patched.length) parentRoot.patched.push(fiber);
        let promises: Promise<any>[] | undefined;
        if (hooks.length) {
          // Defaults must reach the hooks but must NOT be stored on node.props:
          // otherwise the next arePropsDifferent call sees ghost diffs on default
          // keys and re-renders on every parent render. Consumers (`props.static`/`props`)
          // already resolve defaults lazily from raw node.props.
          let nextProps = props;
          const defaultProps = node.defaultProps;
          if (defaultProps) {
            nextProps = Object.assign({}, props) as P;
            for (const k in defaultProps) {
              if ((nextProps as any)[k] === undefined) {
                (nextProps as any)[k] = defaultProps[k];
              }
            }
          }
          const component = node.component;
          const prev = getCurrentComputation();
          setComputation(undefined);
          for (const f of hooks) {
            const r = f.call(component, nextProps);
            if (r && typeof r.then === "function") {
              (promises ||= []).push(r);
            }
          }
          setComputation(prev);
        }
        if (promises) {
          const p = promises.length === 1 ? promises[0] : Promise.all(promises);
          p.then(
            () => {
              if (fiber !== node.fiber) return;
              node.props = props;
              for (const f of node.propsUpdated) f();
              fiber.render();
            },
            (error) => {
              handleError({ node, error });
            }
          );
        } else {
          node.props = props;
          for (const f of node.propsUpdated) f();
          fiber.render();
        }
      }
    } else {
      // new component
      if (isStatic) {
        const components = parent.constructor.components;
        if (!components) {
          throw new OwlError(
            `Cannot find the definition of component "${name}", missing static components key in parent`
          );
        }
        C = components[name as any];
        if (!C) {
          throw new OwlError(`Cannot find the definition of component "${name}"`);
        } else if (!(C.prototype instanceof Component)) {
          throw new OwlError(
            `"${name}" is not a Component. It must inherit from the Component class`
          );
        }
      }
      node = new ComponentNode(C, props, app, ctx.pluginManager, ctx, key);
      children[key] = node;
      const fiber = new Fiber(node, parentFiber);
      if (node.willStart.length) {
        initiateRender.call(node, fiber);
      } else {
        node.fiber = fiber;
        if (node.mounted.length) {
          fiber.root!.mounted.push(fiber);
        }
        fiber.render();
      }
    }
    parentFiber.childrenMap[key] = node;
    return node;
  };
}

function callTemplate(
  subTemplate: string,
  owner: any,
  app: App,
  ctx: any,
  parent: any,
  key: any
): any {
  const template = app.getTemplate(subTemplate);
  return toggler(subTemplate, template.call(owner, ctx, parent, key + subTemplate));
}

// Implements the contract that compiled templates rely on. `__globals__` is
// added by each template set.
export const helpers = {
  withDefault,
  zero: Symbol("zero"),
  callSlot,
  withKey,
  prepareList,
  toNumber,
  LazyValue,
  safeOutput,
  createCatcher,
  markRaw,
  OwlError,
  createRef,
  modelExpr,
  createComponent,
  callTemplate,
  callHandler,
  toComputed,
} satisfies Omit<TemplateHelpers, "__globals__">;
