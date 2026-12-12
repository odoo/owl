import {
  assertType,
  getDefault,
  GetDefaultedKeys,
  ResolveObjectType,
  ResolveReaderObjectType,
  type Atom,
  getCurrentComputation,
  createAtom,
  readAtom,
  writeAtom,
  shallowEqual,
} from "@odoo/owl-core";
import { type ComponentNode, getComponentScope } from "./component_node";
import { types } from "./types";

export declare const isProps: unique symbol;

// The brand stores the defaulted key names: those keys are required for the
// component reading the props (the default fills them), but may be omitted by
// the parent providing them. The props type itself is the flat reader view,
// so editors display it expanded.
export type Props<T extends {}, DK extends PropertyKey = never> = Readonly<T> & { [isProps]: DK };

// Recovers the parent view from the branded reader view: keys with a default
// become optional again.
type GetPropsWithOptionals<T> = T extends { [isProps]: infer DK extends PropertyKey }
  ? Omit<T, typeof isProps | (DK & keyof T)> & Partial<Pick<T, DK & keyof T>>
  : never;
export type GetProps<T> = {
  [K in keyof T]: T[K] extends { [isProps]: PropertyKey }
    ? (x: GetPropsWithOptionals<T[K]>) => void
    : never;
}[keyof T] extends (x: infer I) => void
  ? { -readonly [K in keyof I]: I[K] }
  : never;

function propValue(props: Record<string, any>, key: string, fallback?: unknown) {
  const raw = Object.hasOwn(props, key) ? props[key] : undefined;
  return raw === undefined ? fallback : raw;
}

function onPropsUpdated(node: ComponentNode, update: () => void) {
  const previous = node.propsUpdated;
  if (!previous) node.propsUpdated = update;
  else if (typeof previous === "function") node.propsUpdated = [previous, update];
  else previous.push(update);
}

// Values come from the current snapshot, even during synchronous notification.
// An untracked read (e.g. in setup) needs no subscription.
function propGetter(node: ComponentNode, key: string, fallback?: unknown) {
  let atom: Atom;
  return () => {
    const current = propValue(node.props, key, fallback);
    if (getCurrentComputation()) {
      if (!atom) {
        atom = createAtom(current);
        onPropsUpdated(node, () => writeAtom(atom, propValue(node.props, key, fallback)));
      }
      readAtom(atom);
    }
    return current;
  };
}

export function useProps(): Props<Record<string, any>>;
export function useProps<const Keys extends string[]>(keys: Keys): Props<ResolveObjectType<Keys>>;
export function useProps<Shape extends {}>(
  shape: Shape
): Props<ResolveReaderObjectType<Shape>, GetDefaultedKeys<Shape> & PropertyKey>;
export function useProps(type?: any): Props<{}> {
  const node = getComponentScope();
  if (!type) return openProps(node);

  const result = Object.create(null);
  for (const key of Array.isArray(type) ? type : Object.keys(type)) {
    const fallback = getDefault(type[key])?.();
    if (node.app.dev && fallback !== undefined) {
      assertType(fallback, type[key], `Invalid component default props (${node.componentName})`);
    }
    Object.defineProperty(result, key, { enumerable: true, get: propGetter(node, key, fallback) });
  }
  if (node.app.dev) {
    const validation = types.object(type);
    const validate = (props: Record<string, any>) =>
      assertType(props, validation, `Invalid component props (${node.componentName})`);
    validate(node.props);
    (node.validateProps ??= []).push(validate);
  }
  return Object.preventExtensions(result);
}

// With no schema, keys can come and go independently of their values.
function openProps(node: ComponentNode) {
  const reads: Record<string, Atom> = Object.create(null);
  let keys: Atom<string[]> | undefined;
  onPropsUpdated(node, () => {
    for (const key in reads) {
      // A computed key can change arbitrarily often. Drop abandoned keys.
      if (!reads[key].observers) delete reads[key];
      else writeAtom(reads[key], propValue(node.props, key));
    }
    if (keys) {
      const next = Object.keys(node.props);
      writeAtom(keys, next, shallowEqual);
    }
  });

  function trackKeys() {
    if (getCurrentComputation()) {
      readAtom((keys ??= createAtom(Object.keys(node.props))));
    }
  }
  function has(_: object, key: PropertyKey) {
    trackKeys();
    return Object.hasOwn(node.props, key);
  }
  return new Proxy(Object.create(null), {
    get(_, key) {
      if (typeof key !== "string") return;
      const current = propValue(node.props, key);
      if (getCurrentComputation()) {
        readAtom((reads[key] ??= createAtom(current)));
      }
      return current;
    },
    ownKeys() {
      trackKeys();
      return Object.keys(node.props);
    },
    has,
    getOwnPropertyDescriptor(target, key) {
      if (!has(target, key)) return;
      return { enumerable: true, configurable: true, value: node.props[key as string] };
    },
    set: () => false,
    defineProperty: () => false,
    setPrototypeOf: () => false,
    deleteProperty: () => false,
    preventExtensions: () => false,
  });
}
