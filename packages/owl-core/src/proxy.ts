import { OwlError } from "./owl_error";
import {
  createAtom,
  getCurrentComputation,
  readAtom,
  onWriteAtom,
  onWriteAtoms,
  type Atom,
} from "./computations";

// Special key to subscribe to, to be notified of key creation/deletion
const KEYCHANGES = Symbol("Key changes");
const ARRAY_VALUES = Symbol("Array values");

type Collection = Set<any> | Map<any, any> | WeakMap<object, any>;

const objectToString = Object.prototype.toString;

function canBeMadeReactive(value: any): boolean {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const raw = toRaw(value);
  if (Array.isArray(raw) || raw instanceof Set || raw instanceof Map || raw instanceof WeakMap) {
    return true;
  }
  return objectToString.call(raw) === "[object Object]";
}

const skipped = new WeakSet<object>();
/**
 * Mark an object or array so that it is ignored by the reactivity system
 *
 * @param value the value to mark
 * @returns the object itself
 */
export function markRaw<T extends object>(value: T): T {
  skipped.add(value);
  return value;
}

/** Return the underlying object, or the input if it is already raw. */
export function toRaw<T extends object, U extends T>(value: U | T): T {
  return (targets.get(value) as T) ?? value;
}

const targetAtoms = new WeakMap<object, Map<PropertyKey, Atom>>();

function onReadTargetKey(target: object, key: PropertyKey) {
  if (!getCurrentComputation()) return;
  let keys = targetAtoms.get(target);
  if (!keys) {
    keys = new Map();
    targetAtoms.set(target, keys);
  }
  let atom = keys.get(key);
  if (!atom) {
    atom = createAtom(undefined);
    keys.set(key, atom);
  }
  readAtom(atom);
}

function onWriteTargetKey(target: object, key: PropertyKey) {
  const atom = targetAtoms.get(target)?.get(key);
  if (atom) onWriteAtom(atom);
}

/**
 * Notify Reactives that are observing the indices an array dropped when its
 * length was written: such a write does not go through the deleteProperty trap.
 *
 * @param target the array whose length was written
 * @param newLength the length after the write
 */
function onWriteDroppedIndices(target: object, newLength: number): void {
  const keyToAtomItem = targetAtoms.get(target);
  if (!keyToAtomItem) {
    return;
  }
  const droppedKeys = [...keyToAtomItem.keys()].filter(
    (key) => isArrayIndex(key) && Number(key) >= newLength
  );
  for (const key of droppedKeys) {
    onWriteTargetKey(target, key);
  }
}

// Maps proxy objects to the underlying target
const targets = new WeakMap<object, object>();
// Both views track keys on the same target. Only deep reads wrap nested values.
const proxyCache = new WeakMap<object, object>();
const shallowCache = new WeakMap<object, object>();

// Keep the low-level core entry point for callers that supply a signal atom.
export function proxifyTarget<T extends object>(target: T, atom: Atom | null): T {
  return atom ? shallowProxy(target) : proxy(target);
}

export function shallowProxy<T extends object>(target: T): T {
  return wrap(target, true);
}

function wrap<T extends object>(target: T, shallow: boolean, nested = false): T {
  if (targets.has(target)) return target;
  const cache = shallow ? shallowCache : proxyCache;
  const reactive = cache.get(target);
  if (reactive) return skipped.has(target) ? target : (reactive as T);
  if (!canBeMadeReactive(target)) {
    if (nested) return target;
    throw new OwlError("Cannot make the given value reactive");
  }

  if (skipped.has(target)) return target;
  const result =
    target instanceof Map || target instanceof Set || target instanceof WeakMap
      ? (wrapCollection(target, shallow) as T)
      : new Proxy<T>(target, shallow ? shallowHandler : deepHandler);

  cache.set(target, result);
  targets.set(result, target);
  return result;
}

/**
 * Wraps an object so it behaves like a signal, but with the familiar
 * property-access API: instead of `count()` / `count.set(n)`, you write
 * `state.count` and `state.count = n`. Reading and writing the proxy
 * transparently looks and feels like reading and writing the original object.
 *
 * Reactivity is nested: reading a property that holds another object/array
 * returns a proxy for that value too, recursively. Arrays, Maps, Sets, and
 * WeakMaps are also wrapped, so `state.items.push(x)` or `state.map.set(k, v)`
 * notify subscribers the same way property writes do.
 *
 * Subscriptions are only created when a read happens *while a computation is
 * active* — i.e. inside a component's render, an `effect`, or a
 * `computed` getter. Reading the proxy from a plain function
 * with no surrounding computation just returns the value without subscribing
 * anything.
 *
 * @param target the object to make reactive
 * @returns a proxy that tracks reads/writes against `target`
 */
export function proxy<T extends object>(target: T): T {
  return wrap(target, false);
}

function readNested(target: object, key: PropertyKey, value: any) {
  if (typeof value !== "object" || value === null) return value;
  // A frozen data property must return its actual value.
  const desc = Object.getOwnPropertyDescriptor(target, key);
  if (desc && !desc.writable && !desc.configurable) return value;
  return wrap(value, false, true);
}

/** A list reads every position together. Track that read once, keeping the
 * proxy as the receiver for accessors and preserving shallow array entries. */
export function snapshotArray(array: any[]): any[] | undefined {
  const target = targets.get(array) as any[] | undefined;
  if (target) onReadTargetKey(target, ARRAY_VALUES);
  const n = (target ?? array).length;
  if (!n) return;
  const copy = new Array(n);
  if (!target) {
    for (let i = 0; i < n; i++) copy[i] = array[i];
  } else {
    const shallow = shallowCache.get(target) === array;
    for (let i = 0; i < n; i++) {
      const value = Reflect.get(target, i, array);
      copy[i] = shallow ? value : readNested(target, i, value);
    }
  }
  return copy;
}

// Array indices are canonical unsigned integers below 2^32 - 1.
function isArrayIndex(key: PropertyKey) {
  return typeof key === "string" && String(Number(key) >>> 0) === key && key !== "4294967295";
}

function notifyArray(target: object, key: PropertyKey) {
  if (Array.isArray(target) && (key === "length" || isArrayIndex(key))) {
    onWriteTargetKey(target, ARRAY_VALUES);
  }
}

// Ordinary objects and arrays need no per-instance handler state.
const deepHandler = /* @__PURE__ */ basicProxyHandler(false);
const shallowHandler = /* @__PURE__ */ basicProxyHandler(true);

function basicProxyHandler(shallow: boolean): ProxyHandler<object> {
  return {
    get(target, key, receiver) {
      onReadTargetKey(target, key);
      const value = Reflect.get(target, key, receiver);
      return shallow ? value : readNested(target, key, value);
    },
    set(target, key, value, receiver) {
      const hadKey = Object.hasOwn(target, key);
      const originalValue = Reflect.get(target, key, receiver);
      const originalLength = !hadKey && Array.isArray(target) ? target.length : -1;
      const ret = Reflect.set(target, key, toRaw(value), receiver);
      const keyCreated = !hadKey && Object.hasOwn(target, key);
      const valueChanged = originalValue !== Reflect.get(target, key, receiver);
      if (keyCreated || valueChanged) notifyArray(target, key);
      if (keyCreated) {
        onWriteTargetKey(target, KEYCHANGES);
        // notify length on growth, as an index write past the end calls no trap for length
        if (originalLength !== -1 && (target as any[]).length !== originalLength) {
          onWriteTargetKey(target, "length");
        }
      }
      if (valueChanged) {
        onWriteTargetKey(target, key);
        if (
          key === "length" &&
          Array.isArray(target) &&
          target.length < (originalValue as number)
        ) {
          onWriteTargetKey(target, KEYCHANGES);
          onWriteDroppedIndices(target, target.length);
        }
      }
      return ret;
    },
    deleteProperty(target, key) {
      const hadKey = Object.hasOwn(target, key);
      const deleted = Reflect.deleteProperty(target, key);
      if (hadKey && deleted) {
        notifyArray(target, key);
        onWriteTargetKey(target, KEYCHANGES);
        onWriteTargetKey(target, key);
      }
      return deleted;
    },
    ownKeys(target) {
      onReadTargetKey(target, KEYCHANGES);
      return Reflect.ownKeys(target);
    },
    has(target, key) {
      // TODO: this observes all key changes instead of only the presence of the argument key
      // observing the key itself would observe value changes instead of presence changes
      // so we may need a finer grained system to distinguish observing value vs presence.
      onReadTargetKey(target, KEYCHANGES);
      return Reflect.has(target, key);
    },
  };
}

// A key can be present with an undefined value. Only subscribe to what
// was read. Both views of a collection share the same subscriptions.
type Entry = { has?: Atom; get?: Atom };
class CollectionReads {
  keys?: Atom;
  values?: Atom;
  objects?: WeakMap<object, Entry>;
  primitives?: Map<any, Entry>;

  entry(key: any) {
    return this.primitives?.get(key) ?? this.objects?.get(key);
  }

  track(key: any, kind: keyof Entry, weakMap: boolean) {
    if (!getCurrentComputation()) return;
    // Object keys must be collectible even after reading a missing key.
    const weak =
      (typeof key === "object" && key !== null) ||
      typeof key === "function" ||
      (weakMap && typeof key === "symbol" && Symbol.keyFor(key) === undefined);
    // Invalid WeakMap keys are permanent misses.
    if (!weak && weakMap) return;
    const index = weak ? (this.objects ??= new WeakMap()) : (this.primitives ??= new Map());
    let item = index.get(key);
    if (!item) index.set(key, (item = {}));
    readAtom((item[kind] ??= createAtom(undefined)));
  }

  iterate(field: "keys" | "values") {
    if (!getCurrentComputation()) return;
    readAtom((this[field] ??= createAtom(undefined)));
  }

  changed(key: any, presence: boolean, value: boolean) {
    const item = this.entry(key);
    if (!presence && !this.values) {
      if (item?.get) onWriteAtom(item.get);
      return;
    }
    onWriteAtoms([
      presence ? item?.has : undefined,
      value ? item?.get : undefined,
      presence ? this.keys : undefined,
      this.values,
    ]);
  }
}

const collectionReads = new WeakMap<Collection, CollectionReads>();

function wrapCollection(target: Collection, shallow: boolean) {
  const reads = collectionReads.get(target) ?? new CollectionReads();
  collectionReads.set(target, reads);
  const map = target instanceof Set ? null : target;
  const iterable = target instanceof WeakMap ? null : target;
  const wrap = (value: any) => (!shallow && canBeMadeReactive(value) ? proxy(value) : value);

  // Iterating a collection needs one subscription, regardless of its size.
  function* iterate(method: "keys" | "values" | "entries") {
    reads.iterate(method === "keys" || !map ? "keys" : "values");
    if (shallow) yield* iterable![method]();
    else if (method === "entries") {
      for (const [k, v] of iterable!.entries()) yield [wrap(k), wrap(v)];
    } else {
      for (const item of iterable![method]()) yield wrap(item);
    }
  }

  const methods = {
    __proto__: null,
    has(key: any) {
      key = toRaw(key);
      reads.track(key, "has", !iterable);
      return target.has(key);
    },
    delete(key: any) {
      key = toRaw(key);
      const value = map?.get(key);
      const removed = target.delete(key);
      if (removed) reads.changed(key, true, value !== undefined);
      return removed;
    },
    ...(map
      ? {
          get(key: any) {
            key = toRaw(key);
            reads.track(key, "get", !iterable);
            return wrap(map.get(key));
          },
          set(key: any, value: any): Collection {
            key = toRaw(key);
            const old = map.get(key);
            const added = old === undefined && !target.has(key);
            const differs = !Object.is(old, value);
            map.set(key, value);
            if (added || differs) reads.changed(key, added, differs);
            return result;
          },
        }
      : {
          add(key: any): Collection {
            key = toRaw(key);
            const set = target as Set<any>;
            const size = set.size;
            set.add(key);
            if (size !== set.size) reads.changed(key, true, false);
            return result;
          },
        }),
    ...(iterable && {
      clear() {
        if (!iterable.size) return;
        // Snapshot just the observed entries before clearing. A synchronous
        // effect must see the cleared collection when it runs.
        const pending = [reads.keys, reads.values];
        if (reads.objects || reads.primitives) {
          iterable.forEach((value, key) => {
            const item = reads.entry(key);
            if (item?.has) pending.push(item.has);
            if (item?.get && value !== undefined) pending.push(item.get);
          });
        }
        iterable.clear();
        onWriteAtoms(pending);
      },
      keys: () => iterate("keys"),
      values: () => iterate("values"),
      entries: () => iterate("entries"),
      [Symbol.iterator]: () => iterate(map ? "entries" : "values"),
      forEach(callback: (value: any, key: any, collection: Collection) => void, thisArg?: any) {
        reads.iterate(map ? "values" : "keys");
        iterable.forEach((value, key) => callback.call(thisArg, wrap(value), wrap(key), result));
      },
    }),
  };
  const result = new Proxy<Collection>(target, {
    ...(shallow ? shallowHandler : deepHandler),
    get(target, key) {
      if (key === "size" && iterable) {
        reads.iterate("keys");
        return iterable.size;
      }
      // The method table has no prototype, so custom properties fall through.
      const method = methods[key as keyof typeof methods];
      if (method) return method;
      onReadTargetKey(target, key);
      return wrap(Reflect.get(target, key));
    },
  });
  return result;
}
