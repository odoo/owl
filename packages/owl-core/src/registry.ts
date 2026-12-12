import { computed } from "./computed";
import { untrack, type ReactiveValue } from "./computations";
import { OwlError } from "./owl_error";
import { signal } from "./signal";
import { ResourceAddOptions } from "./resource";
import { onCleanup } from "./ownership";
import { type StripBrands } from "./types";
import { assertType } from "./validation";

interface RegistryOptions<T> {
  name?: string;
  validation?: T;
}

interface RegistryAddOptions extends ResourceAddOptions {
  force?: boolean;
}

// T is the validation type; entries carry the value type it describes.
type Item<T> = StripBrands<T>;

export class Registry<T> {
  private _map = signal.Object<Record<string, [number, Item<T>]>>(Object.create(null));
  private _name: string;
  private _validation?: T;

  constructor(options: RegistryOptions<T> = {}) {
    this._name = options.name || "registry";
    this._validation = options.validation;
  }

  entries: ReactiveValue<[string, Item<T>][]> = computed(() => {
    const entries: [string, Item<T>][] = Object.entries(this._map())
      .sort((el1, el2) => el1[1][0] - el2[1][0])
      .map(([str, elem]) => [str, elem[1]]);
    return entries;
  });

  items: ReactiveValue<Item<T>[]> = computed(() => this.entries().map((e) => e[1]));

  addById<U extends { id: string } & Item<T>>(
    item: U,
    options: RegistryAddOptions = {}
  ): Registry<T> {
    if (!item.id) {
      throw new OwlError(`Item should have an id key (registry '${this._name}')`);
    }
    return this.add(item.id, item, options);
  }

  add(key: string, value: Item<T>, options: RegistryAddOptions = {}): Registry<T> {
    return this.register(key, value, options, false);
  }

  use(key: string, value: Item<T>, options: RegistryAddOptions = {}): Registry<T> {
    return this.register(key, value, options, true);
  }

  private register(key: string, value: Item<T>, options: RegistryAddOptions, owned: boolean) {
    if (!options.force && untrack(() => key in this._map())) {
      throw new OwlError(
        `Key "${key}" is already registered (registry '${this._name}'). Use { force: true } to overwrite.`
      );
    }
    if (this._validation) {
      const info = this._name ? ` (registry '${this._name}', key: '${key}')` : ` (key: '${key}')`;
      assertType(value, this._validation, `Registry entry does not match the type${info}`);
    }
    const entry: [number, Item<T>] = [options.sequence ?? 50, value];
    if (owned) {
      // A replacement may register the exact same value with a new lifetime.
      onCleanup(() => {
        if (this._map()[key] === entry) this.delete(key);
      });
    }
    untrack(() => {
      this._map()[key] = entry;
    });
    return this;
  }

  get(key: string, defaultValue?: Item<T>): Item<T> {
    const hasKey = key in this._map();
    if (!hasKey && arguments.length < 2) {
      throw new OwlError(`Cannot find key "${key}" (registry '${this._name}')`);
    }
    return hasKey ? this._map()[key][1] : defaultValue!;
  }

  delete(key: string): Registry<T> {
    untrack(() => {
      delete this._map()[key];
    });
    return this;
  }

  clear() {
    this._map.set(Object.create(null));
  }

  has(key: string): boolean {
    return key in this._map();
  }

  useById<U extends { id: string } & Item<T>>(
    item: U,
    options: RegistryAddOptions = {}
  ): Registry<T> {
    if (!item.id) {
      throw new OwlError(`Item should have an id key (registry '${this._name}')`);
    }
    return this.use(item.id, item, options);
  }
}
