import {
  assertType,
  getDefault,
  GetDefaultedKeys,
  ResolveObjectType,
  ResolveReaderObjectType,
  type Atom,
  type WithDefault,
  type Optional,
  type StripBrands,
  OwlError,
  getCurrentComputation,
  onReadAtom,
  onWriteAtom,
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

export interface PropsFunction {
  (): Props<Record<string, any>>;
  <const Keys extends string[]>(keys: Keys): Props<ResolveObjectType<Keys>>;
  <Shape extends {}>(
    shape: Shape
  ): Props<ResolveReaderObjectType<Shape>, GetDefaultedKeys<Shape> & PropertyKey>;
  static: typeof staticProp;
}

function propValue(props: Record<string, any>, key: string, fallback?: unknown) {
  const raw = Object.hasOwn(props, key) ? props[key] : undefined;
  return raw === undefined ? fallback : raw;
}

function dependency<T>(value: T): Atom<T> {
  return { value, observers: new Set() };
}

function notify(atom: Atom, next: unknown) {
  if (!Object.is(atom.value, next)) {
    atom.value = next;
    onWriteAtom(atom);
  }
}

// Values come from the current snapshot, even during synchronous notification.
// An untracked read (e.g. in setup) needs no subscription.
function propGetter(node: ComponentNode, key: string, fallback?: unknown) {
  let atom: Atom;
  return () => {
    const current = propValue(node.props, key, fallback);
    if (getCurrentComputation()) {
      if (!atom) {
        atom = dependency(current);
        (node.propsUpdated ??= []).push(() => notify(atom, propValue(node.props, key, fallback)));
      }
      onReadAtom(atom);
    }
    return current;
  };
}

function makeProps(type?: any): Props<{}> {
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
  (node.propsUpdated ??= []).push(() => {
    for (const key in reads) {
      // A computed key can change arbitrarily often. Drop abandoned keys.
      if (!reads[key].observers.size) delete reads[key];
      else notify(reads[key], propValue(node.props, key));
    }
    if (keys) {
      const next = Object.keys(node.props);
      if (!shallowEqual(keys.value, next)) notify(keys, next);
    }
  });

  function trackKeys() {
    if (getCurrentComputation()) {
      onReadAtom((keys ??= dependency(Object.keys(node.props))));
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
        onReadAtom((reads[key] ??= dependency(current)));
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

function staticProp<T = any>(key: string): T;
function staticProp<T>(key: string, type: WithDefault<T>): T;
function staticProp<T>(key: string, type: Optional<T>): T | undefined;
function staticProp<T>(key: string, type: T): StripBrands<T>;
function staticProp(key: string, type?: any): any {
  const node = getComponentScope();
  const defaultFactory = getDefault(type);
  const initial = propValue(node.props, key);

  if (node.app.dev) {
    if (type !== undefined && (!defaultFactory || initial !== undefined)) {
      assertType(initial, type, `Invalid prop '${key}' in '${node.componentName}'`);
    }
    (node.validateProps ??= []).push((nextProps: Record<string, any>) => {
      if (!Object.is(propValue(nextProps, key), initial)) {
        throw new OwlError(
          `Prop '${key}' changed in component '${node.componentName}'. ` +
            `Read changing values with useProps(). The reference passed to useProps.static() must stay the same.`
        );
      }
    });
  }

  return initial === undefined && defaultFactory ? defaultFactory() : initial;
}

export const useProps = Object.assign(makeProps, { static: staticProp }) as PropsFunction;
