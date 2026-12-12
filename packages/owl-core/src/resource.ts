import { computed } from "./computed";
import { untrack, type ReactiveValue } from "./computations";
import { signal } from "./signal";
import { onCleanup } from "./ownership";
import { type StripBrands } from "./types";
import { assertType } from "./validation";

interface ResourceOptions<T> {
  name?: string;
  validation?: T;
}

export interface ResourceAddOptions {
  sequence?: number;
}

// T is the validation type; items carry the value type it describes.
type Item<T> = StripBrands<T>;

export class Resource<T> {
  // Consumers observe the collection as a whole. Individual indices are private.
  private _items = signal<[number, Item<T>][]>([]);
  private _name?: string;
  private _validation?: T;

  constructor(options: ResourceOptions<T> = {}) {
    this._name = options.name;
    this._validation = options.validation;
  }

  items: ReactiveValue<Item<T>[]> = computed(() => {
    return this._items()
      .slice()
      .sort((el1, el2) => el1[0] - el2[0])
      .map((elem) => elem[1]);
  });

  add(item: Item<T>, options: ResourceAddOptions = {}): Resource<T> {
    return this.register(item, options, false);
  }

  use(item: Item<T>, options: ResourceAddOptions = {}): Resource<T> {
    return this.register(item, options, true);
  }

  private register(item: Item<T>, options: ResourceAddOptions, owned: boolean) {
    if (this._validation) {
      const info = this._name ? ` (resource '${this._name}')` : "";
      assertType(item, this._validation, `Resource item does not match the type${info}`);
    }
    const entry: [number, Item<T>] = [options.sequence ?? 50, item];
    if (owned) {
      onCleanup(() => this._items.set(this._items().filter((current) => current !== entry)));
    }
    untrack(this._items).push(entry);
    signal.trigger(this._items);
    return this;
  }

  delete(item: Item<T>): Resource<T> {
    const items = untrack(this._items).filter(([seq, val]) => val !== item);
    this._items.set(items);
    return this;
  }

  clear() {
    this._items.set([]);
  }

  has(item: Item<T>): boolean {
    return this._items().some(([s, value]) => value === item);
  }
}
