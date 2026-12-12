import { OwlError } from "./owl_error";
import {
  createAtom,
  getCurrentComputation,
  readAtom,
  onWriteAtom,
  type Atom,
} from "./computations";

// Special key to subscribe to, to be notified of key creation/deletion
const KEYCHANGES = Symbol("Key changes");

// The following types only exist to signify places where objects are expected
// to be proxy or not, they provide no type checking benefit over "object"
type Target = object;
type Reactive<T extends Target> = T;

type Collection = Set<any> | Map<any, any> | WeakMap<any, any>;
type CollectionRawType = "Set" | "Map" | "WeakMap";

const objectToString = Object.prototype.toString;
const objectHasOwnProperty = Object.prototype.hasOwnProperty;

/**
 * Checks whether a given value can be made into a proxy object.
 *
 * @param value the value to check
 * @returns whether the value can be made proxy
 */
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
/**
 * Creates a proxy from the given object/callback if possible and returns it,
 * returns the original object otherwise.
 *
 * @param value the value make proxy
 * @returns a proxy for the given object when possible, the original otherwise
 */
function possiblyReactive(val: any, shallow: boolean) {
  return !shallow && canBeMadeReactive(val) ? proxy(val) : val;
}

const skipped = new WeakSet<Target>();
/**
 * Mark an object or array so that it is ignored by the reactivity system
 *
 * @param value the value to mark
 * @returns the object itself
 */
export function markRaw<T extends Target>(value: T): T {
  skipped.add(value);
  return value;
}

/**
 * Given a proxy objet, return the raw (non proxy) underlying object
 *
 * @param value a proxy value
 * @returns the underlying value
 */
export function toRaw<T extends Target, U extends Reactive<T>>(value: U | T): T {
  return targets.has(value) ? (targets.get(value) as T) : value;
}

const targetAtoms = new WeakMap<Target, Map<PropertyKey, Atom>>();

function onReadTargetKey(target: Target, key: PropertyKey) {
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

function onWriteTargetKey(target: Target, key: PropertyKey) {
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
function onWriteDroppedIndices(target: Target, newLength: number): void {
  const keyToAtomItem = targetAtoms.get(target);
  if (!keyToAtomItem) {
    return;
  }
  const droppedKeys = [...keyToAtomItem.keys()].filter(
    (key) => typeof key === "string" && Number(key) >= newLength && String(Number(key)) === key
  );
  for (const key of droppedKeys) {
    onWriteTargetKey(target, key);
  }
}

// Maps proxy objects to the underlying target
const targets = new WeakMap<Reactive<Target>, Target>();
// Both views track keys on the same target. Only deep reads wrap nested values.
const proxyCache = new WeakMap<Target, Reactive<Target>>();
const shallowCache = new WeakMap<Target, Reactive<Target>>();

// Keep the low-level core entry point for callers that supply a signal atom.
export function proxifyTarget<T extends Target>(target: T, atom: Atom | null): T {
  return atom ? shallowProxy(target) : proxy(target);
}

export function shallowProxy<T extends Target>(target: T): T {
  return wrap(target, true);
}

function wrap<T extends Target>(target: T, shallow: boolean): T {
  if (!canBeMadeReactive(target)) throw new OwlError("Cannot make the given value reactive");
  if (skipped.has(target) || targets.has(target)) return target;
  const cache = shallow ? shallowCache : proxyCache;
  const reactive = cache.get(target);
  if (reactive) return reactive as T;

  let handler: ProxyHandler<any>;
  if (target instanceof Map) {
    handler = collectionsProxyHandler(target as unknown as Collection, "Map", shallow);
  } else if (target instanceof Set) {
    handler = collectionsProxyHandler(target as unknown as Collection, "Set", shallow);
  } else if (target instanceof WeakMap) {
    handler = collectionsProxyHandler(target as unknown as Collection, "WeakMap", shallow);
  } else {
    handler = basicProxyHandler<T>(shallow);
  }
  const proxy = new Proxy(target, handler as ProxyHandler<T>) as Reactive<T>;

  cache.set(target, proxy);
  targets.set(proxy, target);

  return proxy;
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
export function proxy<T extends Target>(target: T): T {
  return wrap(target, false);
}

/**
 * Creates a basic proxy handler for regular objects and arrays.
 *
 * @returns a proxy handler object
 */
function basicProxyHandler<T extends Target>(shallow: boolean): ProxyHandler<T> {
  return {
    get(target, key, receiver) {
      onReadTargetKey(target, key);
      const value = Reflect.get(target, key, receiver);
      // Fast path: signal-based proxies and primitive values don't need wrapping
      if (shallow || typeof value !== "object" || value === null) {
        return value;
      }
      if (!canBeMadeReactive(value)) {
        return value;
      }
      // non-writable non-configurable properties cannot be made proxy
      const desc = Object.getOwnPropertyDescriptor(target, key);
      if (desc && !desc.writable && !desc.configurable) {
        return value;
      }
      return proxy(value);
    },
    set(target, key, value, receiver) {
      const hadKey = objectHasOwnProperty.call(target, key);
      const originalValue = Reflect.get(target, key, receiver);
      const originalLength = !hadKey && Array.isArray(target) ? target.length : -1;
      const ret = Reflect.set(target, key, toRaw(value), receiver);
      const keyCreated = !hadKey && objectHasOwnProperty.call(target, key);
      const valueChanged = originalValue !== Reflect.get(target, key, receiver);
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
      const ret = Reflect.deleteProperty(target, key);
      // TODO: only notify when something was actually deleted
      onWriteTargetKey(target, KEYCHANGES);
      onWriteTargetKey(target, key);
      return ret;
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
  } as ProxyHandler<T>;
}
/**
 * Creates a function that will observe the key that is passed to it when called
 * and delegates to the underlying method.
 *
 * @param methodName name of the method to delegate to
 * @param target @see proxy
 */
function makeKeyObserver(methodName: "has" | "get", target: any, shallow: boolean) {
  return (key: any) => {
    key = toRaw(key);
    onReadTargetKey(target, key);
    return possiblyReactive(target[methodName](key), shallow);
  };
}
/**
 * Creates an iterable that will delegate to the underlying iteration method and
 * observe keys as necessary.
 *
 * @param methodName name of the method to delegate to
 * @param target @see proxy
 */
function makeIteratorObserver(
  methodName: "keys" | "values" | "entries" | typeof Symbol.iterator,
  target: any,
  shallow: boolean
) {
  return function* () {
    onReadTargetKey(target, KEYCHANGES);
    const keys = target.keys();
    for (const item of target[methodName]()) {
      const key = keys.next().value;
      onReadTargetKey(target, key);
      yield possiblyReactive(item, shallow);
    }
  };
}
/**
 * Creates a forEach function that will delegate to forEach on the underlying
 * collection while observing key changes, and keys as they're iterated over,
 * and making the passed keys/values proxy.
 *
 * @param target @see proxy
 */
function makeForEachObserver(target: any, shallow: boolean) {
  return function forEach(forEachCb: (val: any, key: any, target: any) => void, thisArg: any) {
    onReadTargetKey(target, KEYCHANGES);
    target.forEach(function (val: any, key: any, targetObj: any) {
      onReadTargetKey(target, key);
      forEachCb.call(
        thisArg,
        possiblyReactive(val, shallow),
        possiblyReactive(key, shallow),
        possiblyReactive(targetObj, shallow)
      );
    }, thisArg);
  };
}
/**
 * Creates a function that will delegate to an underlying method, and check if
 * that method has modified the presence or value of a key, and notify the
 * proxys appropriately.
 *
 * @param setterName name of the method to delegate to
 * @param getterName name of the method which should be used to retrieve the
 *  value before calling the delegate method for comparison purposes
 * @param target @see proxy
 */
function delegateAndNotify(
  setterName: "set" | "add" | "delete",
  getterName: "has" | "get",
  target: any
) {
  return (key: any, value: any) => {
    key = toRaw(key);
    const hadKey = target.has(key);
    const originalValue = target[getterName](key);
    const ret = target[setterName](key, value);
    const hasKey = target.has(key);
    if (hadKey !== hasKey) {
      onWriteTargetKey(target, KEYCHANGES);
    }
    if (originalValue !== target[getterName](key)) {
      onWriteTargetKey(target, key);
    }
    return ret;
  };
}
/**
 * Creates a function that will clear the underlying collection and notify that
 * the keys of the collection have changed.
 *
 * @param target @see proxy
 */
function makeClearNotifier(target: Map<any, any> | Set<any>) {
  return () => {
    const allKeys = [...target.keys()];
    target.clear();
    onWriteTargetKey(target, KEYCHANGES);
    for (const key of allKeys) {
      onWriteTargetKey(target, key);
    }
  };
}
/**
 * Maps raw type of an object to an object containing functions that can be used
 * to build an appropritate proxy handler for that raw type. Eg: when making a
 * proxy set, calling the has method should mark the key that is being
 * retrieved as observed, and calling the add or delete method should notify the
 * proxys that the key which is being added or deleted has been modified.
 */
const rawTypeToFuncHandlers = {
  Set: (target: any, shallow: boolean) => ({
    has: makeKeyObserver("has", target, shallow),
    add: delegateAndNotify("add", "has", target),
    delete: delegateAndNotify("delete", "has", target),
    keys: makeIteratorObserver("keys", target, shallow),
    values: makeIteratorObserver("values", target, shallow),
    entries: makeIteratorObserver("entries", target, shallow),
    [Symbol.iterator]: makeIteratorObserver(Symbol.iterator, target, shallow),
    forEach: makeForEachObserver(target, shallow),
    clear: makeClearNotifier(target),
    get size() {
      onReadTargetKey(target, KEYCHANGES);
      return target.size;
    },
  }),
  Map: (target: any, shallow: boolean) => ({
    has: makeKeyObserver("has", target, shallow),
    get: makeKeyObserver("get", target, shallow),
    set: delegateAndNotify("set", "get", target),
    delete: delegateAndNotify("delete", "has", target),
    keys: makeIteratorObserver("keys", target, shallow),
    values: makeIteratorObserver("values", target, shallow),
    entries: makeIteratorObserver("entries", target, shallow),
    [Symbol.iterator]: makeIteratorObserver(Symbol.iterator, target, shallow),
    forEach: makeForEachObserver(target, shallow),
    clear: makeClearNotifier(target),
    get size() {
      onReadTargetKey(target, KEYCHANGES);
      return target.size;
    },
  }),
  WeakMap: (target: any, shallow: boolean) => ({
    has: makeKeyObserver("has", target, shallow),
    get: makeKeyObserver("get", target, shallow),
    set: delegateAndNotify("set", "get", target),
    delete: delegateAndNotify("delete", "has", target),
  }),
};
/**
 * Creates a proxy handler for collections (Set/Map/WeakMap)
 *
 * @param target @see proxy
 * @returns a proxy handler object
 */
function collectionsProxyHandler<T extends Collection>(
  target: T,
  targetRawType: CollectionRawType,
  shallow: boolean
): ProxyHandler<T> {
  // TODO: if performance is an issue we can create the special handlers lazily when each
  // property is read.
  const specialHandlers = rawTypeToFuncHandlers[targetRawType](target, shallow);
  return Object.assign(basicProxyHandler(shallow), {
    // FIXME: probably broken when part of prototype chain since we ignore the receiver
    get(target: any, key: PropertyKey) {
      if (objectHasOwnProperty.call(specialHandlers, key)) {
        return (specialHandlers as any)[key];
      }
      onReadTargetKey(target, key);
      return possiblyReactive(target[key], shallow);
    },
  }) as ProxyHandler<T>;
}
