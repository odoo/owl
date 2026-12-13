// Errors
export { OwlError } from "./owl_error";

// Utilities
export { batched } from "./batched";

// Scope / lifetime
export {
  Scope,
  type ScopeApp,
  initialize,
  getScope,
  useScope,
  isAbortError,
  makeAbortError,
} from "./scope";

export {
  type Owner,
  getOwner,
  readOwner,
  withOwner,
  addCleanup,
  runCleanups,
  onCleanup,
} from "./ownership";

// Reactivity: proxy
export { proxy, markRaw, toRaw, proxifyTarget, snapshotArray } from "./proxy";

// Reactivity: computations (core tracking primitives)
export {
  untrack,
  type Equals,
  type ReactiveValue,
  type Atom,
  type ComputationAtom,
  ComputationFlags,
  atomSymbol,
  createComputation,
  createAtom,
  readAtom,
  readAtom as onReadAtom,
  writeAtom,
  onWriteAtom,
  getCurrentComputation,
  updateComputation,
  disposeComputation,
  invalidateComputation,
  isSuspension,
} from "./computations";

// Reactivity: signal
export { signal, type Signal } from "./signal";

// Reactivity: computed
export { computed, getAbortSignal } from "./computed";

// Reactivity: effect
export { effect, immediateEffect, createOwnedEffect } from "./effect";

// Validation
export {
  assertType,
  validateType,
  type ValidationContext,
  type ValidationIssue,
} from "./validation";

// Type validators (`t` is the documented short alias of `types`)
export {
  types,
  types as t,
  constructorType,
  objectType,
  applyDefaults,
  getDefault,
  type Constructor,
  type GetDefaultedKeys,
  type GetOptionalEntries,
  type KeyedObject,
  type LiteralTypes,
  type Optional,
  type PrettifyShape,
  type ResolveObjectType,
  type ResolveOptionalEntries,
  type ResolveReaderObjectType,
  type ShapeType,
  type StripBrands,
  type Type,
  type UnionToIntersection,
  type WithDefault,
  // Phantom brand symbols carried by the public `Type`/`Optional`/`WithDefault`
  // types. Exported (type-only) so downstream projects can name them when
  // emitting declaration files, mirroring `isProps` (see owl#1958).
  type hasDefault,
  type isOptional,
  type typeBrand,
} from "./types";

// Registry / Resource
export { Registry } from "./registry";
export { Resource, type ResourceAddOptions } from "./resource";

export type { Provider } from "./scope";
export { provide, use, useConfig, type Providers } from "./providers";

export { invokeEvent, setCurrentEvent, useApp, useListener, useOnChange } from "./hooks";

export { EventBus, htmlEscape, Markup, markup, shallowEqual } from "./utils";
