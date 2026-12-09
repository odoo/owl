import { atomSymbol, type ReactiveValue, type WritableReactiveValue } from "./computations";
import { ValidationContext, ValidationIssue } from "./validation";

export type Constructor<T = any> = { new (...args: any[]): T };

// Runtime metadata attached to validators by `.optional(value)`. The default
// is normalized to a factory: an explicit factory produces a fresh value per
// consumer, a plain value is wrapped in a constant factory (so it is shared).
const defaultSymbol = Symbol("default");
// The wrapped type, so that `applyDefaults` can recurse through a default.
const innerTypeSymbol = Symbol("innerType");
// Attached to object/tuple validators, so that `applyDefaults` can walk them.
const shapeSymbol = Symbol("shape");
// Attached to array validators, so that `applyDefaults` can visit elements.
const elementTypeSymbol = Symbol("elementType");
// Attached to validators created by `.optional()`: an object key with an
// optional type may be omitted.
const optionalSymbol = Symbol("optional");
// Attached to validators created by `.static()`: the consumer of the schema
// (props) reads such a key once and pins it.
const staticSymbol = Symbol("static");
// Attached to validators created by `types.signal()`, carrying the inner type
// and the settable flag, so that props can give signal keys their behavior.
const signalSymbol = Symbol("signal");
// Attached to intersection validators (`and`), so that `applyDefaults` can
// fold defaults from every member type into the value.
const intersectionSymbol = Symbol("intersection");

// Type-level brand carried by `.optional(value)`. It is phantom (declare):
// nothing exists at runtime under this key. The brand stores the wrapped type
// so it can be recovered with `infer`. Exported so that dependent
// declarations (e.g. a `Resource<T>` field) can be emitted across modules.
export declare const hasDefault: unique symbol;
export type WithDefault<T> = T & {
  [hasDefault]: T;
  static(): Static<T & { [hasDefault]: T }>;
};

// Type-level brand carried by `.optional()`, phantom like `hasDefault`.
export declare const isOptional: unique symbol;
export type Optional<T> = T & {
  [isOptional]: T;
  static(): Static<T & { [isOptional]: T }>;
};

// Type-level brand carried by `.static()`, phantom like `hasDefault`.
export declare const isStatic: unique symbol;
export type Static<T> = T & {
  [isStatic]: T;
  optional(): Optional<T & { [isStatic]: T }>;
  optional(value: DefaultValue<T>): WithDefault<T & { [isStatic]: T }>;
};

// A string type also accepts a `String` object: `stringType` validates one, and
// the vdom renders it as text.
export type StringLike<T> = [string] extends [T] ? T | String : T;

export type DefaultValue<T> = T extends Function ? () => T : StringLike<T> | (() => StringLike<T>);

// Phantom brand of a read-only `types.signal()`: props promote a plain value passed on it.
export declare const isPromotable: unique symbol;
export type Promotable<T> = { [isPromotable]: T };

// Type-level brand carried by every type built by the `types` factories. It
// is phantom: at runtime, only the `optional` method exists on the validator.
export declare const typeBrand: unique symbol;
export type Type<T> = T & {
  [typeBrand]: T;
  /**
   * Marks the type as optional: `undefined` passes validation, and an object
   * key with an optional type may be omitted.
   */
  optional(): Optional<T>;
  /**
   * Marks the type as optional, with a default value to fill it: the reader
   * of the value always gets one (the default replaces an omitted value). The
   * default can be given as a factory (`() => value`), which is called once
   * per consumer, so mutable defaults ([], {}) are not shared. A default for
   * a function type must use the factory form.
   */
  optional(value: DefaultValue<T>): WithDefault<T>;
  /**
   * Marks the type as static: props read such a key once and keep it. Only
   * meaningful at the top level of a prop declaration.
   */
  static(): Static<T>;

  type: T;
};

/**
 * A {@link Type} that also carries the object shape it was built from, exposed
 * through `toShape()`: `t.object`/`t.strictObject` return their own shape, and
 * `t.and` merges the shapes of the members that have one. The shape is the
 * `{ key: type }` map (with `.optional()` brands intact), so it can be reused —
 * most notably to drive component props: `useProps(schema.toShape())`.
 */
export type ShapeType<Shape, T> = Type<T> & {
  toShape(): Shape;
};

// The shape carried by an intersection member, or `never` if it has none (only
// object/intersection types expose `toShape`).
type MemberShape<M> = M extends { toShape(): infer S } ? S : never;
// Merges the shapes of the members of an intersection that carry one, so
// `t.and(...)` exposes a single shape like a plain object schema. Overlapping
// keys intersect at the type level (the runtime merge lets later members win).
type MergedShape<T extends any[]> = UnionToIntersection<MemberShape<T[number]>>;

type IsAny<T> = 0 extends 1 & T ? true : false;
type HasDefault<T> = IsAny<T> extends true ? false : T extends { [hasDefault]: any } ? true : false;
type IsOptional<T> = IsAny<T> extends true ? false : T extends { [isOptional]: any } ? true : false;
type StripDefault<T> = T extends { [hasDefault]: infer U } ? U : T;
type StripOptional<T> = T extends { [isOptional]: infer U } ? U | undefined : T;
type StripStatic<T> = T extends { [isStatic]: infer U } ? U : T;
type StripType<T> = T extends { [typeBrand]: infer U } ? U : T;
// Recovers the value type carried by a validator: brands are removed, and an
// optional type resolves to `T | undefined`.
export type StripBrands<T> = StripType<StripStatic<StripDefault<StripOptional<T>>>>;
type StripBrandsAll<T extends any[]> = { [K in keyof T]: StripBrands<T[K]> };

// Keys whose type carries a default. The distributive conditional makes the
// union resolve eagerly, so editors display the plain union of key names
// (`"p" | "q"`) instead of the unevaluated alias.
export type GetDefaultedKeys<T> = keyof T extends infer K
  ? K extends keyof T
    ? HasDefault<T[K]> extends true
      ? K
      : never
    : never
  : never;

export type GetOptionalEntries<T> = {
  [K in keyof T as IsOptional<T[K]> extends true
    ? K
    : HasDefault<T[K]> extends true
      ? K
      : never]?: StripBrands<T[K]>;
};
type GetRequiredEntries<T> = {
  [K in keyof T as IsOptional<T[K]> extends true
    ? never
    : HasDefault<T[K]> extends true
      ? never
      : K]: StripBrands<T[K]>;
};
export type PrettifyShape<T> = T extends Function ? T : { [K in keyof T]: T[K] };
export type ResolveOptionalEntries<T> = PrettifyShape<
  GetRequiredEntries<T> & GetOptionalEntries<T>
>;

type Not<B extends boolean> = B extends true ? false : true;
type IsPromotable<T> = IsAny<T> extends true ? false : T extends Promotable<any> ? true : false;
type PromotedValue<T> = T extends Promotable<infer U> ? U : never;
type IsAbsentForReader<T> = IsOptional<T> extends true ? Not<IsPromotable<T>> : false;
type IsOmittable<T> = IsOptional<T> extends true ? true : HasDefault<T>;
type ReaderValue<T> =
  IsPromotable<T> extends true
    ? IsOptional<T> extends true
      ? ReactiveValue<PromotedValue<T> | undefined>
      : StripBrands<T>
    : StripBrands<T>;
type ParentValue<T> =
  IsPromotable<T> extends true ? StripBrands<T> | PromotedValue<T> : StripBrands<T>;

// Object type as seen by the reader of the values once defaults are applied:
// defaulted keys are required (the default fills them), only optional keys
// may be absent, except a read-only signal key, which props promote even when
// omitted. Resolves to a flat object type, so editors display it expanded.
export type ResolveReaderObjectType<T> = PrettifyShape<
  {
    [K in keyof T as IsAbsentForReader<T[K]> extends true ? never : K]: ReaderValue<T[K]>;
  } & {
    [K in keyof T as IsAbsentForReader<T[K]> extends true ? K : never]?: StripBrands<T[K]>;
  }
>;

// Object type as seen by the parent giving the props: a read-only signal key
// also takes the plain value that props promote.
export type ResolveParentObjectType<T> = PrettifyShape<
  {
    [K in keyof T as IsOmittable<T[K]> extends true ? never : K]: ParentValue<T[K]>;
  } & {
    [K in keyof T as IsOmittable<T[K]> extends true ? K : never]?: ParentValue<T[K]>;
  }
>;

export type KeyedObject<K extends string[]> = {
  [P in K[number]]: any;
};

type ResolveShapedObject<T extends {}> = PrettifyShape<ResolveOptionalEntries<T>>;
export type ResolveObjectType<T extends {}> = ResolveShapedObject<
  T extends string[] ? KeyedObject<T> : T
>;

export type UnionToIntersection<U> = (U extends any ? (_: U) => any : never) extends (
  _: infer I
) => void
  ? I
  : never;

/**
 * Returns the default value factory attached to a type by `.optional(value)`,
 * if any. This is how consumers (props, config, ...) resolve defaults at
 * runtime: validation only runs in dev mode, so defaults are metadata on the
 * schema, not a validation side-effect.
 */
export function getDefault(type: any): (() => any) | undefined {
  return findInChain(type, defaultSymbol)?.[defaultSymbol];
}

// Walk the wrapper chain, as `.optional()` and `.static()` compose in any
// order, so a brand can sit on any layer.
function findInChain(type: any, symbol: symbol): any | undefined {
  while (typeof type === "function") {
    if (symbol in type) {
      return type;
    }
    type = type[innerTypeSymbol];
  }
  return undefined;
}

/** Returns whether the type was marked with `.static()`. */
export function isStaticType(type: any): boolean {
  return !!findInChain(type, staticSymbol);
}

export interface SignalTypeMeta {
  settable: boolean;
  type: any;
}

/** Returns the signal metadata of a `types.signal(...)` type, if it is one. */
export function getSignalType(type: any): SignalTypeMeta | undefined {
  return findInChain(type, signalSymbol)?.[signalSymbol];
}

/**
 * Returns the validator of a prop typed `type`: props promote a plain value
 * passed on a read-only signal key, so that value is checked against the
 * inner type.
 */
export function promotableType(type: any): any {
  const meta = getSignalType(type);
  if (!meta || meta.settable) {
    return type;
  }
  const validate = function validatePromotable(context: ValidationContext) {
    const value = context.value;
    if (value === undefined || (typeof value === "function" && value[atomSymbol])) {
      context.validate(type);
    } else if (meta.type) {
      context.validate(meta.type);
    }
  } as any;
  validate[innerTypeSymbol] = type;
  return validate;
}

// Runtime implementation of the `optional` method declared on `Type`. With a
// `value` argument, the type also carries a default: it fills the value for
// the reader when it is omitted.
function makeOptional(type: any, value?: any): any {
  const validate = function validateOptional(context: ValidationContext) {
    if (context.value === undefined) {
      return;
    }
    context.validate(type);
  } as any;
  validate[optionalSymbol] = true;
  validate[innerTypeSymbol] = type;
  validate.static = () => makeStatic(validate);
  if (value !== undefined) {
    validate[defaultSymbol] = typeof value === "function" ? value : () => value;
  }
  return validate;
}

function isOptionalType(type: any): boolean {
  return !!findInChain(type, optionalSymbol);
}

function makeStatic(type: any): any {
  const validate = makeType(function validateStatic(context: ValidationContext) {
    if (context.path.length > 1) {
      context.addIssue({ message: "a static type is only valid on a prop" });
      return;
    }
    context.validate(type);
  });
  validate[staticSymbol] = true;
  validate[innerTypeSymbol] = type;
  return validate;
}

// Attaches the `optional` and `static` methods to a validator: every `types`
// factory funnels its validator through this.
function makeType(validate: (context: ValidationContext) => void): any {
  (validate as any).optional = (value?: any) => makeOptional(validate, value);
  (validate as any).static = () => makeStatic(validate);
  return validate;
}

/**
 * Returns `value` with defaults from the schema filled in, at any depth: a
 * default fires when the value at its schema position is `undefined`. The
 * input is never mutated; objects are copied along the changed paths only, so
 * if nothing is filled in, `value` is returned as is.
 *
 * Note that this only recurses through object shapes, tuples, arrays and
 * intersections: other types expose nothing to walk.
 */
export function applyDefaults<T>(value: unknown, type: T): StripBrands<T> {
  return applyDefaultsRec(value, type);
}

function applyDefaultsRec(value: any, type: any): any {
  if (typeof type !== "function") {
    return value;
  }
  if (value === undefined) {
    const factory = type[defaultSymbol];
    if (!factory) {
      return value;
    }
    value = factory();
  }
  const inner = type[innerTypeSymbol] || type;
  if (typeof inner !== "function" || !value || typeof value !== "object") {
    return value;
  }
  const members = inner[intersectionSymbol];
  if (members) {
    let result = value;
    for (const member of members) {
      result = applyDefaultsRec(result, member);
    }
    return result;
  }
  const elementType = inner[elementTypeSymbol];
  if (elementType && Array.isArray(value)) {
    let result = value;
    for (let index = 0; index < value.length; index++) {
      const newValue = applyDefaultsRec(value[index], elementType);
      if (newValue !== value[index]) {
        if (result === value) {
          result = [...value];
        }
        result[index] = newValue;
      }
    }
    return result;
  }
  const shape = inner[shapeSymbol];
  if (!shape) {
    return value;
  }
  let result = value;
  for (const key in shape) {
    const subValue = result[key];
    const newValue = applyDefaultsRec(subValue, shape[key]);
    if (newValue !== subValue) {
      if (result === value) {
        result = Array.isArray(value) ? [...value] : { ...value };
      }
      result[key] = newValue;
    }
  }
  return result;
}

function anyType(): Type<any> {
  return makeType(function validateAny() {});
}

function booleanType(): Type<boolean> {
  return makeType(function validateBoolean(context: ValidationContext) {
    if (typeof context.value !== "boolean") {
      context.addIssue({ message: "value is not a boolean" });
    }
  });
}

function numberType<T extends number = number>(): Type<T> {
  return makeType(function validateNumber(context: ValidationContext) {
    if (typeof context.value !== "number") {
      context.addIssue({ message: "value is not a number" });
    }
  });
}

function stringType<T extends string = string>(): Type<T> {
  return makeType(function validateString(context: ValidationContext) {
    if (typeof context.value !== "string" && !(context.value instanceof String)) {
      context.addIssue({ message: "value is not a string" });
    }
  });
}

function arrayType(): Type<any[]>;
function arrayType<T>(): Type<T[]>;
function arrayType<T>(elementType: T): Type<StripBrands<T>[]>;
function arrayType(elementType?: any): any {
  const validate = makeType(function validateArray(context: ValidationContext) {
    if (!Array.isArray(context.value)) {
      context.addIssue({ message: "value is not an array" });
      return;
    }
    if (!elementType) {
      return;
    }

    for (let index = 0; index < context.value.length; index++) {
      context.withKey(index).validate(elementType);
    }
  });
  if (elementType) {
    validate[elementTypeSymbol] = elementType;
  }
  return validate;
}

export function constructorType<T extends Constructor>(constructor: T): Type<T> {
  return makeType(function validateConstructor(context: ValidationContext) {
    if (
      !(typeof context.value === "function") ||
      !(context.value === constructor || context.value.prototype instanceof constructor)
    ) {
      context.addIssue({ message: `value is not '${constructor.name}' or an extension` });
    }
  });
}

function customValidator<T>(
  type: T,
  validator: (value: StripBrands<T>) => boolean,
  errorMessage: string = "value does not match custom validation"
): Type<StripBrands<T>> {
  return makeType(function validateCustom(context: ValidationContext) {
    context.validate(type);
    if (!context.isValid) {
      return;
    }

    if (!validator(context.value)) {
      context.addIssue({ message: errorMessage });
    }
  });
}

function functionType(): Type<(...parameters: any[]) => any>;
function functionType<const P extends unknown[]>(
  parameters: P
): Type<(...parameters: StripBrandsAll<P>) => void>;
function functionType<const P extends unknown[], R>(): Type<(...parameters: P) => R>;
function functionType<const P extends unknown[], R>(
  parameters: P,
  result: R
): Type<(...parameters: StripBrandsAll<P>) => StripBrands<R>>;
function functionType(parameters = [], result = undefined): any {
  return makeType(function validateFunction(context: ValidationContext) {
    if (typeof context.value !== "function") {
      context.addIssue({ message: "value is not a function" });
    }
  });
}

function instanceType<T extends Constructor>(constructor: T): Type<InstanceType<T>> {
  return makeType(function validateInstanceType(context: ValidationContext) {
    if (!(context.value instanceof constructor)) {
      context.addIssue({ message: `value is not an instance of '${constructor.name}'` });
    }
  });
}

function intersection<T extends any[]>(
  types: T
): ShapeType<MergedShape<T>, UnionToIntersection<StripBrands<T[number]>>> {
  const validate = makeType(function validateIntersection(context: ValidationContext) {
    for (const type of types) {
      context.validate(type);
    }
  });
  validate[intersectionSymbol] = types;
  // Merge the members that carry a keyed shape (`t.object`/`t.strictObject`/
  // `t.and`), so the intersection exposes one shape usable by `useProps()`. Later
  // members win, mirroring `applyDefaults` folding defaults in order. The
  // key-list form (`t.object(["a"])`) exposes its keys as an array, which has
  // no per-key types to merge, so it is skipped.
  validate.toShape = () => {
    const shape: Record<string, any> = {};
    for (const member of types as any[]) {
      const memberShape = typeof member.toShape === "function" ? member.toShape() : undefined;
      if (memberShape && !Array.isArray(memberShape)) {
        Object.assign(shape, memberShape);
      }
    }
    return shape;
  };
  return validate;
}

export type LiteralTypes = number | string | boolean | null | undefined;
function literalType<const T extends LiteralTypes>(literal: T): Type<T> {
  return makeType(function validateLiteral(context: ValidationContext) {
    if (context.value !== literal) {
      context.addIssue({
        message: `value is not equal to ${typeof literal === "string" ? `'${literal}'` : literal}`,
      });
    }
  });
}

function literalSelection<const T extends LiteralTypes>(literals: T[]): Type<T> {
  return union(literals.map(literalType)) as any;
}

function validateObject(context: ValidationContext, schema: any, isStrict: boolean) {
  if (typeof context.value !== "object" || Array.isArray(context.value) || context.value === null) {
    context.addIssue({ message: "value is not an object" });
    return;
  }
  if (!schema) {
    return;
  }

  const isShape = !Array.isArray(schema);
  let shape: Record<string, any>;
  let keys: string[];
  if (isShape) {
    keys = Object.keys(schema);
    shape = schema;
  } else {
    keys = schema;
    shape = {};
    for (const key of keys) {
      shape[key] = null;
    }
  }

  const missingKeys: string[] = [];
  for (const key of keys) {
    if (context.value[key] === undefined) {
      // optional keys (with or without a default) may be omitted
      if (!isOptionalType(shape[key])) {
        missingKeys.push(key);
      }
      continue;
    }
    if (isShape) {
      context.withKey(key).validate(shape[key]);
    }
  }
  if (missingKeys.length) {
    context.addIssue({
      message: "object value has missing keys",
      missingKeys,
    });
  }
  if (isStrict) {
    const unknownKeys: string[] = [];
    for (const key in context.value) {
      if (!keys.includes(key)) {
        unknownKeys.push(key);
      }
    }
    if (unknownKeys.length) {
      context.addIssue({
        message: "object value has unknown keys",
        unknownKeys,
      });
    }
  }
}

function objectType(): ShapeType<Record<string, any>, Record<string, any>>;
function objectType<const Keys extends string[]>(
  keys: Keys
): ShapeType<Keys, ResolveOptionalEntries<KeyedObject<Keys>>>;
function objectType<Shape extends {}>(): ShapeType<Shape, ResolveOptionalEntries<Shape>>;
function objectType<Shape extends {}>(
  shape: Shape
): ShapeType<Shape, ResolveOptionalEntries<Shape>>;
function objectType(schema = {}): any {
  const validate = makeType(function validateLooseObject(context: ValidationContext) {
    validateObject(context, schema, false);
  });
  if (!Array.isArray(schema)) {
    validate[shapeSymbol] = schema;
  }
  validate.toShape = () => schema;
  return validate;
}

function strictObjectType<const Keys extends string[]>(
  keys: Keys
): ShapeType<Keys, ResolveOptionalEntries<KeyedObject<Keys>>>;
function strictObjectType<Shape extends {}>(
  shape: Shape
): ShapeType<Shape, ResolveOptionalEntries<Shape>>;
function strictObjectType(schema: any): any {
  const validate = makeType(function validateStrictObject(context: ValidationContext) {
    validateObject(context, schema, true);
  });
  if (!Array.isArray(schema)) {
    validate[shapeSymbol] = schema;
  }
  validate.toShape = () => schema;
  return validate;
}

function promiseType(): Type<Promise<void>>;
function promiseType<T>(type: T): Type<Promise<StripBrands<T>>>;
function promiseType(type?: any): any {
  return makeType(function validatePromise(context: ValidationContext) {
    if (!(context.value instanceof Promise)) {
      context.addIssue({ message: "value is not a promise" });
    }
  });
}

function recordType(): Type<Record<PropertyKey, any>>;
function recordType<V>(valueType: V): Type<Record<PropertyKey, StripBrands<V>>>;
function recordType(valueType?: any): any {
  return makeType(function validateRecord(context: ValidationContext) {
    if (
      typeof context.value !== "object" ||
      Array.isArray(context.value) ||
      context.value === null
    ) {
      context.addIssue({ message: "value is not an object" });
      return;
    }
    if (!valueType) {
      return;
    }
    for (const key in context.value) {
      context.withKey(key).validate(valueType);
    }
  });
}

function setType(): Type<Set<any>>;
function setType<V>(): Type<Set<V>>;
function setType<V>(valueType: V): Type<Set<StripBrands<V>>>;
function setType(valueType?: any): any {
  return makeType(function validateSet(context: ValidationContext) {
    if (!(context.value instanceof Set)) {
      context.addIssue({ message: "value is not a set" });
      return;
    }
    if (!valueType) {
      return;
    }
    let index = 0;
    for (const value of context.value) {
      context.withEntry(index++, value).validate(valueType);
    }
  });
}

function mapType(): Type<Map<any, any>>;
function mapType<K, V>(): Type<Map<K, V>>;
function mapType<K extends {}, V extends {}>(
  keyType: K,
  valueType: V
): Type<Map<StripBrands<K>, StripBrands<V>>>;
function mapType(keyType?: any, valueType?: any): any {
  return makeType(function validateMap(context: ValidationContext) {
    if (!(context.value instanceof Map)) {
      context.addIssue({ message: "value is not a map" });
      return;
    }
    if (!keyType && !valueType) {
      return;
    }
    // A map key can be any value, so an entry is located by its iteration index.
    let index = 0;
    for (const [key, value] of context.value) {
      if (keyType) {
        context.withEntry([index, "key"], key).validate(keyType);
      }
      if (valueType) {
        context.withEntry([index, "value"], value).validate(valueType);
      }
      index++;
    }
  });
}

function tuple<const T extends unknown[]>(types: T): Type<StripBrandsAll<T>> {
  const validate = makeType(function validateTuple(context: ValidationContext) {
    if (!Array.isArray(context.value)) {
      context.addIssue({ message: "value is not an array" });
      return;
    }
    if (context.value.length !== types.length) {
      context.addIssue({ message: "tuple value does not have the correct length" });
      return;
    }
    for (let index = 0; index < types.length; index++) {
      context.withKey(index).validate(types[index]);
    }
  });
  validate[shapeSymbol] = types;
  return validate;
}

function union<T extends unknown[]>(types: T): Type<StripBrands<T[number]>> {
  return makeType(function validateUnion(context: ValidationContext) {
    let firstIssueIndex = 0;
    const subIssues: ValidationIssue[] = [];
    for (const type of types) {
      const subContext = context.withIssues(subIssues);
      subContext.validate(type);
      if (subIssues.length === firstIssueIndex || subContext.issueDepth > 0) {
        context.mergeIssues(subIssues.slice(firstIssueIndex));
        return;
      }
      firstIssueIndex = subIssues.length;
    }
    context.addIssue({
      message: "value does not match union type",
      subIssues,
    });
  });
}

interface SignalTypeOptions {
  /**
   * The consumer writes the received signal: validation requires a `set`
   * method on it.
   */
  settable?: boolean;
}

// No `.static()`: a signal prop is static by nature, and the wrapper would drop
// the promotion brand.
type NoStatic = { static: never };

// A signal default would be called as a factory: the child would get a copy.
type NotASignal<V> = V extends Function ? V & { set?: never } : V;

type ReadonlySignalType<T> = {
  optional(): Optional<ReactiveValue<T>> & Promotable<T> & NoStatic;
  optional(
    value: NotASignal<DefaultValue<T>> | (() => ReactiveValue<T>)
  ): WithDefault<ReactiveValue<T>> & Promotable<T> & NoStatic;
} & Type<ReactiveValue<T>> &
  Promotable<T> &
  NoStatic;

function reactiveValueType(): ReadonlySignalType<any>;
function reactiveValueType<T>(): ReadonlySignalType<T>;
function reactiveValueType<T>(type: T): ReadonlySignalType<StripBrands<T>>;
function reactiveValueType<T>(
  type: T,
  options: { settable: true }
): Type<WritableReactiveValue<StripBrands<T>>>;
function reactiveValueType(type?: any, options?: SignalTypeOptions): any {
  const settable = options?.settable ?? false;
  const validate = makeType(function validateReactiveValue(context: ValidationContext) {
    if (typeof context.value !== "function" || !context.value[atomSymbol]) {
      context.addIssue({ message: "value is not a reactive value" });
      return;
    }
    if (settable && typeof context.value.set !== "function") {
      context.addIssue({ message: "value is not a settable reactive value" });
    }
  });
  validate[signalSymbol] = { settable, type } satisfies SignalTypeMeta;
  return validate;
}

function ref(): Type<HTMLElement | null>;
function ref<T extends Constructor<HTMLElement>>(type: T): Type<InstanceType<T> | null>;
function ref(type?: any): any {
  if (typeof HTMLElement === "undefined") {
    throw new Error("Cannot use ref in a non-DOM environment");
  }
  return union([literalType(null), instanceType(type || HTMLElement)]);
}

export const types = {
  and: intersection,
  any: anyType,
  array: arrayType,
  boolean: booleanType,
  constructor: constructorType,
  customValidator: customValidator,
  function: functionType,
  instanceOf: instanceType,
  literal: literalType,
  map: mapType,
  number: numberType,
  object: objectType,
  or: union,
  promise: promiseType,
  record: recordType,
  ref,
  selection: literalSelection,
  set: setType,
  signal: reactiveValueType,
  strictObject: strictObjectType,
  string: stringType,
  tuple: tuple,
};
