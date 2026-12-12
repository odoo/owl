// Compile-time checks for hook signatures. This file is only typechecked
// (npm run test:types); it is not executed.
import {
  computed,
  mount,
  provide,
  Resource,
  type Provider,
  signal,
  use,
  useOnChange,
  xml,
} from "../src";

type Eq<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
declare function assertEq<A, B>(...args: Eq<A, B> extends true ? [] : [never]): void;

declare const count: ReturnType<typeof signal<number>>;
declare const label: ReturnType<typeof signal<string>>;

// each dependency keeps its own type, without needing `as const`
useOnChange(
  () => [count(), label()],
  (c, l) => {
    assertEq<typeof c, number>();
    assertEq<typeof l, string>();
  }
);

// the callback may declare fewer parameters than there are dependencies...
useOnChange(
  () => [count(), label()],
  (c) => {
    assertEq<typeof c, number>();
  }
);

// ... or none at all
useOnChange(
  () => [count()],
  () => {}
);

// the callback may return a cleanup function
useOnChange(
  () => [count()],
  (c) => () => {
    assertEq<typeof c, number>();
  }
);

useOnChange(
  () => [count()],
  () => {},
  { initialRun: false }
);

useOnChange(
  () => [count()],
  // @ts-expect-error the callback cannot declare more parameters than there are
  // dependencies
  (_c: number, _extra: string) => {}
);

useOnChange(
  () => [count()],
  // @ts-expect-error wrong dependency type
  (_c: string) => {}
);

useOnChange(
  // @ts-expect-error dependencies must return an array
  () => count(),
  () => {}
);

useOnChange(
  () => [count()],
  () => {},
  // @ts-expect-error unknown option
  { initial: false }
);

// A computed exposes the value, including when a branch returns a promise.
const asyncCount = computed(async () => count());
assertEq<ReturnType<typeof asyncCount>, number>();
const maybeAsyncCount = computed(() => (count() ? count() : Promise.resolve(0)));
assertEq<ReturnType<typeof maybeAsyncCount>, number>();

class Selection {
  count = signal(0);
}
class Screen {
  static components = { Selection };
  static template = xml`<Selection/>`;
  selection = use(Selection);
}
declare const target: HTMLElement;
const screen = mount(Screen, target, { providers: [Selection] });
assertEq<typeof screen, Promise<Screen>>();
assertEq<Screen["selection"], Selection>();
void [asyncCount, maybeAsyncCount, screen];

class Store {
  static scoped(store: Store) {
    return { read: () => store.value };
  }
  value = 42;
}
provide(new Resource<Provider>().add(Store), { debug: true });
const store = use(Store);
assertEq<typeof store, { read: () => number }>();
// @ts-expect-error use exposes the consumer API
store.value;
