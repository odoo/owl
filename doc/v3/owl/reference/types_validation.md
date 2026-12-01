# Types Validation

## Overview

Owl provides a type validation system built around the `types` object, which
contains composable validators for common JavaScript types. It is also
exported as `t`, the short alias used throughout this documentation.

The main use case is **props validation**: when developing components in dev
mode, Owl uses these validators to check that props received by a component
match their declared types. This catches bugs early by reporting mismatches
at render time rather than letting them propagate silently.

```js
import { Component, xml, t, useProps } from "@odoo/owl";

class UserCard extends Component {
  static template = xml`
    <div>
      <span t-out="this.props.name"/>
      <span t-if="this.props.age" t-out="this.props.age"/>
    </div>`;

  props = useProps({
    name: t.string(),
    age: t.number().optional(),
  });
}
```

The validators can also be used standalone via `validateType` and `assertType`
to validate any value at runtime, not just props.

## `validateType`

Checks a value against a validator and returns a list of validation issues.
An empty list means the value is valid.

```js
import { t, validateType } from "@odoo/owl";

validateType(42, t.number()); // [] (valid)
validateType("hello", t.number()); // [{ message: "value is not a number" }]

validateType([1, 2, 3], t.array(t.number())); // [] (valid)
validateType([1, "two"], t.array(t.number())); // [{ message: "value is not a number" }]

const userType = t.object({
  name: t.string(),
  age: t.number().optional(),
});

validateType({ name: "Alice" }, userType); // [] (valid)
validateType({ name: "Alice", age: 30 }, userType); // [] (valid)
validateType({ age: 30 }, userType); // [{ message: "object value has missing keys" }]
```

## `assertType`

Like `validateType`, but throws an `OwlError` if validation fails instead of
returning the issues list. Accepts an optional error message prefix.

```js
import { t, assertType } from "@odoo/owl";

assertType(42, t.number()); // ok, does nothing

assertType("hello", t.number());
// throws: "Value does not match the type\n[...]"

assertType("hello", t.number(), "Invalid config");
// throws: "Invalid config\n[...]"
```

## Validators

Owl exports a `types` object (aliased as `t` below) containing the following
validators. Each validator can be used with `validateType`, `assertType`, or
as a prop type in a component's `props` definition.

```js
import { t } from "@odoo/owl";
```

### `t.any()`

Accepts any value without validation.

```js
t.any();
// validates: 42, "hello", null, undefined, ...
```

### `t.boolean()`

Validates that the value is a boolean.

```js
t.boolean();
// validates: true, false
// rejects:   0, "true", null
```

### `t.number()`

Validates that the value is a number.

```js
t.number();
// validates: 42, 3.14, NaN
// rejects:   "42", null
```

### `t.string()`

Validates that the value is a string.

```js
t.string();
// validates: "hello", ""
// rejects:   42, null
```

### `t.array(elementType?)`

Validates that the value is an array. When `elementType` is provided, each
element is validated against it.

```js
t.array(); // any array
t.array(t.number()); // array of numbers
t.array(t.string()); // array of strings

// validates: [1, 2, 3]     with t.array(t.number())
// rejects:   [1, "two", 3] with t.array(t.number())
```

### `t.object(shape?)`

Validates that the value is an object. When a `shape` is provided (either an
object mapping keys to validators, or an array of key names), the object is
checked for the expected keys. A key whose type is marked with
[`.optional()`](#optionalvalue) may be omitted. Extra keys are allowed.

```js
t.object(); // any object
t.object(["name", "age"]); // must have "name" and "age" keys
t.object({ name: t.string(), age: t.number().optional() }); // "name" required, "age" optional

// validates: { name: "Alice", age: 30, extra: true }
// rejects:   { age: 30 }  (missing required key "name")
```

### `t.strictObject(shape)`

Like `t.object`, but also rejects unknown keys not present in the schema.
Accepts either an array of key names or an object mapping keys to validators.

```js
t.strictObject(["name", "age"]); // must have exactly "name" and "age" keys
t.strictObject({ name: t.string(), age: t.number().optional() }); // "name" required, "age" optional

// validates: { name: "Alice" }
// validates: { name: "Alice", age: 30 }
// rejects:   { name: "Alice", extra: true }  (unknown key "extra")
```

### `t.record(valueType?)`

Validates that the value is an object. When `valueType` is provided, every
value in the object is validated against it.

```js
t.record(); // any object
t.record(t.number()); // all values must be numbers

// validates: { a: 1, b: 2 }     with t.record(t.number())
// rejects:   { a: 1, b: "two" } with t.record(t.number())
```

### `t.set(valueType?)`

Validates that the value is a `Set`. When `valueType` is provided, every
element is validated against it.

```js
t.set(); // any set, same as t.set(t.any())
t.set(t.number()); // set of numbers

// validates: new Set([1, 2])     with t.set(t.number())
// rejects:   new Set([1, "two"]) with t.set(t.number())
```

### `t.map(keyType, valueType)`

Validates that the value is a `Map`. The two types are given together, or not
at all: every key is validated against `keyType`, and every value against
`valueType`. A failing entry is reported by its iteration index (`0 > key`,
`0 > value`), since a map key can be any value.

```js
t.map(); // any map, same as t.map(t.any(), t.any())
t.map(t.string(), t.any()); // string keys, any value
t.map(t.string(), t.number()); // string keys, number values
t.map(t.any(), t.number()); // any key, number values

// validates: new Map([["a", 1]])     with t.map(t.string(), t.number())
// rejects:   new Map([["a", "one"]]) with t.map(t.string(), t.number())
```

### `t.tuple(types)`

Validates that the value is an array with a fixed length, where each element
matches its corresponding type.

```js
t.tuple([t.string(), t.number()]);

// validates: ["hello", 42]
// rejects:   ["hello"]           (wrong length)
// rejects:   ["hello", "world"]  (second element is not a number)
```

### `t.function(params?, returnType?)`

Validates that the value is a function. At runtime, only the `typeof` check is
performed — the `params` and `returnType` arguments are **not validated at
runtime**, they only exist to provide TypeScript type inference.

```js
t.function(); // any function
t.function([t.string(), t.number()]); // typed params (TS inference only)
t.function([t.string()], t.boolean()); // typed params and return (TS inference only)

// validates: () => {}, Math.max, class Foo {}
// rejects:   42, "hello", null
```

### `t.promise(type?)`

Validates that the value is a `Promise`. At runtime, only the `instanceof`
check is performed — the `type` argument is **not validated at runtime**, it
only exists to provide TypeScript type inference.

```js
t.promise(); // any promise
t.promise(t.string()); // Promise<string> (TS inference only)

// validates: Promise.resolve(42), new Promise(() => {})
// rejects:   42, { then() {} }
```

### `t.literal(value)`

Validates that the value is strictly equal (`===`) to the given literal.

```js
t.literal("admin");
t.literal(0);
t.literal(null);

// validates: "admin"   with t.literal("admin")
// rejects:   "user"    with t.literal("admin")
```

### `t.selection(values)`

Validates that the value matches one of several literal values. This is
shorthand for `t.or` with `t.literal` for each value.

```js
t.selection(["small", "medium", "large"]);

// validates: "small", "medium", "large"
// rejects:   "xl", 0, null
```

### `t.instanceOf(constructor)`

Validates that the value is an instance of the given constructor.

```js
t.instanceOf(Date);
t.instanceOf(HTMLInputElement);

// validates: new Date()             with t.instanceOf(Date)
// rejects:   Date.now()             with t.instanceOf(Date)
// rejects:   "2024-01-01"           with t.instanceOf(Date)
```

### `t.component()`

Validates that the value is `Component` or a subclass of it. This is shorthand
for `t.constructor(Component)`.

```js
t.component();

// validates: Component, MyComponent (extends Component)
// rejects:   new Component(), "Component"
```

### `t.constructor(constructor)`

Validates that the value is the given constructor itself or a subclass of it.

```js
t.constructor(Error);

// validates: Error, TypeError, RangeError
// rejects:   new Error(), "Error"
```

### `t.signal(type?)`

Validates that the value is a reactive value (signal). The optional `type`
argument is used for type inference only.

```js
t.signal(); // any signal
t.signal(t.number()); // Signal<number> (for TS inference)
```

### `t.ref(type?)`

Validates that the value is either `null` or an instance of `HTMLElement` (or
a subclass). Useful for component ref props.

```js
t.ref(); // null | HTMLElement
t.ref(HTMLInputElement); // null | HTMLInputElement
```

Since it relies on `HTMLElement`, `t.ref()` throws when called in a non-DOM
environment (e.g. server-side rendering).

### `t.or(types)`

Validates that the value matches **at least one** of the given types (union).

```js
t.or([t.string(), t.number()]);
t.or([t.literal("none"), t.number()]);

// validates: "hello"  with t.or([t.string(), t.number()])
// validates: 42       with t.or([t.string(), t.number()])
// rejects:   true     with t.or([t.string(), t.number()])
```

### `t.and(types)`

Validates that the value matches **all** of the given types (intersection).

```js
t.and([t.object({ name: t.string() }), t.object({ age: t.number() })]);

// validates: { name: "Alice", age: 30 }
// rejects:   { name: "Alice" }  (missing "age")
```

When every member is an object schema, [`.toShape()`](#toshape) returns the
merged shape, so a composed schema can be reused as component props.

### `t.customValidator(type, predicate, errorMessage?)`

Validates the value against a base type, then applies a custom predicate
function. If the predicate returns `false`, validation fails with the given
error message (defaults to `"value does not match custom validation"`).

```js
t.customValidator(t.number(), (v) => v >= 0, "value must be non-negative");
t.customValidator(t.string(), (v) => v.length > 0, "value must not be empty");
t.customValidator(t.array(t.number()), (v) => v.length <= 10, "too many items");

// validates: 42    with the first example
// rejects:   -1    with the first example ("value must be non-negative")
// rejects:   "hi"  with the first example (fails base type: "value is not a number")
```

### `.optional(value?)`

Every type exposes an `.optional()` method that marks the value as optional:
`undefined` passes validation, and an object key with an optional type may be
omitted.

```js
t.object({ name: t.string(), age: t.number().optional() });

// validates: { name: "Alice" }
// validates: { name: "Alice", age: 30 }
// rejects:   { name: "Alice", age: "30" }  ("value is not a number")
```

`.optional(value)` additionally attaches a default value to the type. The
default is metadata on the type: consumers such as
[`useProps()`](props.md#default-values) and [`useConfig()`](plugins.md#configuration)
use it to fill in the value when none is provided, so the reader of the value
always gets one.

The default can be given as a factory (`() => value`), which is called once
per consumer, so mutable defaults (`[]`, `{}`) are not shared between
component instances. A default for a function type must use the factory form
(`() => myCallback`).

```js
t.number().optional(500);
t.array(t.string()).optional(() => []);
t.object({ color: t.string().optional("red") });

// validates: 42         with the first example
// validates: undefined  with the first example (the default fills it)
// rejects:   "42"       with the first example ("value is not a number")
```

### `.extend(shape)`

Every type exposes an `.extend(shape)` method that requires the value to also
carry the keys of `shape`, on top of matching the type itself. The keys are
checked like the keys of [`t.object`](#tobjectshape): a key whose type is
marked with [`.optional()`](#optionalvalue) may be omitted, and extra keys are
allowed.

This is useful for values that are not plain objects but carry extra keys,
such as a function or a signal with attached helpers:

```js
t.function().extend({ toggle: t.function() });

// validates: Object.assign(() => {}, { toggle: () => {} })
// rejects:   () => {}  ("object value has missing keys", missing "toggle")
// rejects:   42        ("value is not a function")
```

The base type is checked first. If the value cannot carry keys at all (a
primitive, `null` or `undefined`), only the base type's issue is reported, not
a list of missing keys.

`.extend()` differs from `t.and([type, t.object(shape)])`, because
`t.object` requires a plain object: `t.and([t.function(), t.object({ ... })])`
rejects every function with "value is not an object". `.extend()` leaves the
kind of the value to the base type, so any type can be extended:

```js
t.signal(t.boolean()).extend({ toggle: t.function() }); // a signal with a toggle helper
t.instanceOf(Date).extend({ label: t.string(), extra: t.number().optional() });
t.object({ a: t.string() }).extend({ b: t.number() }); // same as t.object({ a: ..., b: ... })
```

Extended types compose like any other type: `.extend()` can be chained to
accumulate keys, and the result can be made [`.optional()`](#optionalvalue),
used as a prop type or nested in another schema.

```js
class Toggler extends Component {
  props = useProps({
    onToggle: t.function().extend({ toggle: t.function() }),
    maybe: t.function().extend({ toggle: t.function() }).optional(),
  });
}
```

In TypeScript, the extended type is the base type intersected with the keys,
with optional keys typed as optional properties:

```ts
const toggleable = t.signal(t.boolean()).extend({ toggle: t.function<[], void>() });
type Toggleable = typeof toggleable.type;
// => ReactiveValue<boolean> & { toggle: () => void }
```

A value built by mutation (`sig.toggle = ...`) keeps its original static type,
because TypeScript does not widen a variable's type after its declaration. Use
`Object.assign`, whose return type includes the added keys:

```ts
const sig = signal(false);
const value: Toggleable = Object.assign(sig, { toggle: () => sig.set(!sig()) });
```

### `.toShape()`

Object schemas ([`t.object`](#tobjectshape), [`t.strictObject`](#tstrictobjectshape))
and intersections of them ([`t.and`](#tandtypes)) expose a `.toShape()` method
that returns the `{ key: type }` map the schema was built from, with the
[`.optional()`](#optionalvalue) markers intact. For an intersection, the shapes
of the members are merged (members with no shape, such as a plain
[`t.customValidator`](#tcustomvalidatortype-predicate-errormessage), are skipped).
An [extended type](#extendshape) exposes it too: its shape is the extension
keys, merged with the shape of the base type if it has one.

This lets a reusable schema drive component props without redeclaring it:
[`useProps()`](props.md#schema) expects a shape, so pass `schema.toShape()`.

```js
const NotificationSchema = t.and([
  t.object({ message: t.string() }),
  t.object({ sticky: t.boolean().optional(), autocloseDelay: t.number().optional(4000) }),
]);

NotificationSchema.toShape();
// { message: t.string(), sticky: ..., autocloseDelay: ... }

useProps(NotificationSchema.toShape()); // reuse the schema as props
```

## Deriving a TypeScript type

Every type exposes a `.type` field that carries the TypeScript type of the
values it validates. This lets a schema — which is a runtime value — double as
the single source of truth for a static type, so you don't have to declare the
shape twice and keep them in sync.

```ts
const userType = t.object({
  name: t.string(),
  age: t.number().optional(),
});

type User = typeof userType.type;
// => { name: string; age?: number }
```

Optional keys become optional properties, and a default declared with
`.optional(value)` is reflected too. The field is purely a type-level handle:
nothing exists under `.type` at runtime (reading it returns `undefined`), so it
must only be used in a type position (`typeof ...`).

It also works from plain JavaScript through a JSDoc annotation, which is handy
for typing a function argument against a schema without writing the type by
hand:

```js
const optionsType = t.object({ depth: t.number(), name: t.string() });

/**
 * @param {typeof optionsType.type} options
 */
function run(options) {
  // options is typed as { depth: number, name: string }
}
```

## `applyDefaults`

```js
applyDefaults(value, type);
```

Returns `value` with the defaults declared in `type` filled in, at any depth:
a default fires when the value at its schema position is `undefined`. The
input is never mutated; objects are copied along the changed paths only, so
if nothing is filled in, the value is returned as is. Only objects, tuples,
arrays and `t.and` are walked: defaults inside unions, records, sets, maps or
custom validators are not filled in.

```js
const optionsType = t.object({
  depth: t.number().optional(3),
  name: t.string(),
});

applyDefaults({ name: "abc" }, optionsType);
// => { name: "abc", depth: 3 }
```

Note that `useProps()` and `useConfig()` only apply defaults at the top level of
the value (a deep fill would silently replace the object passed by the
parent). Use `applyDefaults` explicitly when a nested configuration object
should be completed with its defaults.
