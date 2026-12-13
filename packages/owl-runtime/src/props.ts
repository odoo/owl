import {
  assertType,
  getDefault,
  objectType,
  GetDefaultedKeys,
  ResolveObjectType,
  ResolveReaderObjectType,
} from "@odoo/owl-core";
import { getPropsContext } from "./component_node";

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

export function useProps(): Props<Record<string, any>>;
export function useProps<const Keys extends string[]>(keys: Keys): Props<ResolveObjectType<Keys>>;
export function useProps<Shape extends {}>(
  shape: Shape
): Props<ResolveReaderObjectType<Shape>, GetDefaultedKeys<Shape> & PropertyKey>;
export function useProps(type?: any): Props<{}> {
  const node = getPropsContext();
  const props = node.props;
  // Starting from a literal lets V8 share the shape of frozen snapshots.
  // Drop the prototype before copying so even "__proto__" is an ordinary key.
  const result = Object.setPrototypeOf({}, null);
  if (!type) return Object.freeze(Object.assign(result, props));

  const dev = node.app.dev;
  if (Array.isArray(type)) {
    for (let i = 0; i < type.length; i++) {
      const key = type[i];
      result[key] = Object.hasOwn(props, key) ? props[key] : undefined;
    }
  } else {
    const keys = Object.keys(type);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      const fallback = getDefault(type[key])?.();
      if (dev && fallback !== undefined) {
        assertType(fallback, type[key], `Invalid component default props (${node.componentName})`);
      }
      const value = Object.hasOwn(props, key) ? props[key] : undefined;
      result[key] = value === undefined ? fallback : value;
    }
  }
  if (dev) {
    assertType(props, objectType(type), `Invalid component props (${node.componentName})`);
  }
  return Object.freeze(result);
}
