import { observersOf } from "../../owl-core/tests/graph";
import { Atom, atomSymbol, Scope, types, useScope } from "@odoo/owl-core";
import { describe, expect, test } from "vitest";
import {
  App,
  computed,
  effect,
  onCleanup,
  getAbortSignal,
  Loading,
  use,
  provide,
  Resource,
  signal,
  types as t,
  useConfig,
  useListener,
  xml,
} from "../src";
import { makeDeferred, makeTestFixture, nextMicroTick, nextTick, waitScheduler } from "./helpers";
describe("class providers", () => {
  test("class identity ignores names and legacy ids", () => {
    const A = class Service {
      static id = "shared";
    };
    const B = class Service {
      static id = "shared";
    };
    const scope = new Scope({});
    scope.provide([A, B]);
    expect(scope.resolve(A)).toBeInstanceOf(A);
    expect(scope.resolve(B)).toBeInstanceOf(B);
    expect(scope.resolve(A)).not.toBe(scope.resolve(B));
    scope.destroy();
  });

  test("each instance owns its effects and its own abort signal", () => {
    const cleanup = vi.fn();
    class A {
      scope = useScope();
      setup() {
        effect(() => cleanup);
      }
    }
    class B {
      scope = useScope();
    }
    const app = new App({ providers: [A, B] });
    const a = app.scope.resolve(A);
    const b = app.scope.resolve(B);
    expect(a.scope).not.toBe(b.scope);
    expect(a.scope.abortSignal).not.toBe(b.scope.abortSignal);
    app.destroy();
    expect(a.scope.abortSignal.aborted).toBe(true);
    expect(b.scope.abortSignal.aborted).toBe(true);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  test("destroy order is reverse of setup order", () => {
    const steps: string[] = [];

    class A {
      setup() {
        steps.push("setup A");
        onCleanup(() => {
          steps.push("destroy A");
        });
      }
    }
    class B {
      setup() {
        steps.push("setup B");
        onCleanup(() => {
          steps.push("destroy B");
        });
      }
    }

    const outer = new Scope(new App());
    expect(steps.splice(0)).toEqual([]);

    outer.provide([A, B]);
    expect(steps.splice(0)).toEqual(["setup A", "setup B"]);

    outer.destroy();
    expect(steps.splice(0)).toEqual(["destroy B", "destroy A"]);
  });

  test("plugins do not start twice", () => {
    const steps: string[] = [];

    class A {
      setup() {
        steps.push("setup");
      }
    }

    const outer = new Scope(new App());
    expect(steps.splice(0)).toEqual([]);

    outer.provide([A, A]);
    expect(steps.splice(0)).toEqual(["setup"]);
  });

  test("plugin can have dependencies", () => {
    const steps: string[] = [];
    let a = null;
    let b = null;

    class A {
      setup() {
        a = this;
        steps.push("setup A");
      }
    }

    class B {
      a = use(A);
      setup() {
        b = this;
        steps.push("setup B");
      }
    }

    class C {
      a = use(A);
      b = use(B);
      setup() {
        steps.push("setup C");
      }
    }

    const outer = new Scope(new App());
    expect(steps.splice(0)).toEqual([]);

    outer.provide([A, B, C]);
    expect(steps.splice(0)).toEqual(["setup A", "setup B", "setup C"]);
    expect(outer.resolve(B).a).toBe(a);
    expect(outer.resolve(C).a).toBe(a);
    expect(outer.resolve(C).b).toBe(b);
  });

  test("a dependency starts first even when registered last", () => {
    const steps: string[] = [];
    class A {
      setup() {
        steps.push("A");
        onCleanup(() => steps.push("-A"));
      }
    }
    class B {
      a = use(A);
      setup() {
        steps.push("B");
        onCleanup(() => steps.push("-B"));
      }
    }
    const app = new App({ providers: [B, A] });
    expect(app.scope.resolve(B).a).toBe(app.scope.resolve(A));
    app.destroy();
    expect(steps).toEqual(["A", "B", "-B", "-A"]);
  });

  test("a dependency may refer back to a constructed instance during setup", () => {
    class Store {
      feature!: Feature;
      setup() {
        this.feature = use(Feature);
      }
    }
    class Feature {
      store = use(Store);
    }
    const app = new App({ providers: [Store, Feature] });
    const store = app.scope.resolve(Store);
    expect(store.feature.store).toBe(store);
    app.destroy();
  });

  test("cycles in field initializers fail cleanly and release earlier instances", () => {
    const cleanup = vi.fn();
    class Ready {
      setup() {
        onCleanup(cleanup);
      }
    }
    class A {
      b: B = use(B);
    }
    class B {
      a: A = use(A);
    }
    expect(() => new App({ providers: [Ready, A, B] })).toThrow(
      "Circular dependency constructing A"
    );
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(() => useScope()).toThrow("No active scope");
  });

  test("an undeclared dependency fails in setup", () => {
    class Missing {}
    class A {
      service = use(Missing);
    }
    expect(() => new App({ providers: [A] })).toThrow("No provider for Missing");
  });

  test("use requires an active instance scope", () => {
    class A {}
    expect(() => use(A)).toThrow(`No active scope`);
  });

  test("a resource starts each provider once and stops registering after disposal", async () => {
    const steps: string[] = [];

    class PluginA {
      setup(): void {
        steps.push("PluginA.setup");
      }
    }
    class PluginB {
      setup(): void {
        steps.push("PluginB.setup");
      }
    }

    const plugins = new Resource({ validation: t.component() }).add(PluginA);
    const app = new App({ providers: plugins });
    expect(steps.splice(0)).toEqual(["PluginA.setup"]);

    plugins.add(PluginB);
    await nextMicroTick();
    expect(steps.splice(0)).toEqual(["PluginB.setup"]);
    const first = app.scope.resolve(PluginA);
    plugins.delete(PluginA);
    await nextMicroTick();
    expect(app.scope.resolve(PluginA)).toBe(first);
    plugins.add(PluginA);
    await nextMicroTick();
    expect(steps).toEqual([]);

    app.destroy();
    plugins.add(class Later extends PluginA {});
    await nextMicroTick();
    expect(steps).toEqual([]);
  });

  test("config can be given from app", async () => {
    const steps: string[] = [];

    class PluginA {
      input = useConfig("input");
      defaulted = useConfig("defaulted", types.string().optional("default"));

      setup(): void {
        steps.push(`PluginA - ${this.input} - ${this.defaulted}`);
      }
    }

    const plugins = new Resource({ validation: t.component() }).add(PluginA);
    const app = new App({ providers: plugins, config: { input: "hello" } });
    expect(steps.splice(0)).toEqual(["PluginA - hello - default"]);

    app.destroy();
  });

  test("config default can be declared in the type (.optional(value))", async () => {
    const steps: string[] = [];

    class PluginA {
      defaulted = useConfig("defaulted", types.string().optional("default"));
      given = useConfig("given", types.string().optional("unused"));

      setup(): void {
        steps.push(`PluginA - ${this.defaulted} - ${this.given}`);
      }
    }

    const plugins = new Resource({ validation: t.component() }).add(PluginA);
    const app = new App({ providers: plugins, config: { given: "hello" } });
    expect(steps.splice(0)).toEqual(["PluginA - default - hello"]);

    app.destroy();
  });
});

describe("nested scopes", () => {
  test("basic feature", () => {
    const steps: string[] = [];

    class A {
      setup() {
        steps.push("setup A");
        onCleanup(() => {
          steps.push("destroy A");
        });
      }
    }

    class B {
      setup() {
        steps.push("setup B");
        onCleanup(() => {
          steps.push("destroy B");
        });
      }
    }

    const app = new App();
    const outer = new Scope(app);
    outer.provide([A]);
    expect(steps.splice(0)).toEqual(["setup A"]);

    const inner = new Scope(app, outer);
    inner.provide([B]);
    expect(steps.splice(0)).toEqual(["setup B"]);

    inner.destroy();
    expect(steps.splice(0)).toEqual(["destroy B"]);

    outer.destroy();
    expect(steps.splice(0)).toEqual(["destroy A"]);
  });

  test("an explicit outer scope is only a lookup parent", () => {
    const steps: string[] = [];

    class A {
      setup() {
        steps.push("setup A");
        onCleanup(() => {
          steps.push("destroy A");
        });
      }
    }

    class B {
      setup() {
        steps.push("setup B");
        onCleanup(() => {
          steps.push("destroy B");
        });
      }
    }

    const app = new App();
    const outer = new Scope(app);
    outer.provide([A]);
    const inner = new Scope(app, outer);
    inner.provide([B]);
    expect(steps.splice(0)).toEqual(["setup A", "setup B"]);

    outer.destroy();
    expect(steps.splice(0)).toEqual(["destroy A"]);

    inner.destroy();
    expect(steps.splice(0)).toEqual(["destroy B"]);
  });

  test("a local provider is released on each removal of its host", async () => {
    const steps: string[] = [];

    class P {
      setup() {
        steps.push("setup P");
        onCleanup(() => {
          steps.push("destroy P");
        });
      }
    }

    class Child {
      static template = xml`child`;
      setup() {
        provide([P]);
      }
    }

    class Root {
      static components = { Child };
      static template = xml`<Child t-if="this.show()"/>`;
      show = signal(true);
    }

    const fixture = makeTestFixture();
    const app = new App();
    const root = app.createRoot(Root);
    const component = (await root.mount(fixture)) as Root;
    expect(steps.splice(0)).toEqual(["setup P"]);

    for (let i = 0; i < 3; i++) {
      component.show.set(false);
      await nextTick();
      expect(steps.splice(0)).toEqual(["destroy P"]);

      component.show.set(true);
      await nextTick();
      expect(steps.splice(0)).toEqual(["setup P"]);
    }

    expect(app.scope.cleanups).toBeUndefined();
    app.destroy();
    expect(steps.splice(0)).toEqual(["destroy P"]);
  });

  test("can access a provider in an outer scope", () => {
    const steps: string[] = [];

    class A {
      setup() {
        steps.push("setup A");
      }
      someFunction() {
        return 1;
      }
    }

    class B {
      a = use(A);
      setup() {
        steps.push("setup B");
        steps.push("value " + this.a.someFunction());
      }
    }

    const app = new App();
    const outer = new Scope(app);
    outer.provide([A]);
    expect(steps.splice(0)).toEqual(["setup A"]);

    new Scope(app, outer).provide([B]);
    expect(steps).toEqual(["setup B", "value 1"]);
  });

  test("plugin can be shadowed", () => {
    class A {
      someFunction() {
        return 1;
      }
    }

    class ShadowA extends A {
      someFunction() {
        return 123;
      }
    }

    const app = new App();
    const outer = new Scope(app);
    outer.provide([A]);
    expect(outer.resolve(A).someFunction()).toBe(1);

    const inner = new Scope(app, outer);
    inner.provide([ShadowA]);
    expect(inner.resolve(A).someFunction()).toBe(123);
  });
});

describe("plugins and resources", () => {
  test("can define a resource type", () => {
    class A {
      colors = new Resource({ name: "colors", validation: t.string() });
    }
    class B {
      a = use(A);

      setup() {
        this.a.colors.add("red");
      }
    }
    class C {
      setup() {
        use(A).colors.use("green").use("blue");
      }
    }

    const outer = new Scope(new App());
    outer.provide([A, B, C]);
    const a = outer.resolve(A);
    expect(a.colors.items()).toEqual(["red", "green", "blue"]);
  });

  test("resources from child plugins are available in parent plugins", () => {
    class A {
      colors = new Resource({ name: "colors", validation: t.string() });
    }
    class B {
      setup() {
        use(A).colors.use("red");
      }
    }
    class C {
      setup() {
        use(A).colors.use("green").use("blue");
      }
    }

    const app = new App();
    const outer = new Scope(app);
    outer.provide([A, B]);
    const a = outer.resolve(A)!;
    expect(a.colors.items()).toEqual(["red"]);

    const inner = new Scope(app, outer);
    inner.provide([C]);
    expect(a.colors.items()).toEqual(["red", "green", "blue"]);

    inner.destroy();
    expect(a.colors.items()).toEqual(["red"]);
  });

  test("resources are derived values, can be seen from effect", async () => {
    class A {
      colors = new Resource({ name: "colors", validation: t.string() });
    }

    class B {
      setup() {
        use(A).colors.use("red");
      }
    }
    class C {
      setup() {
        use(A).colors.use("green").use("blue");
      }
    }

    const app = new App();
    const outer = new Scope(app);
    outer.provide([A, B]);
    const a = outer.resolve(A)!;

    const steps: string[] = [];
    effect(() => {
      steps.push(a.colors.items().join(","));
    });
    expect(steps.splice(0)).toEqual(["red"]);

    const inner = new Scope(app, outer);
    inner.provide([C]);
    expect(steps.splice(0)).toEqual([]);

    await waitScheduler();
    expect(steps.splice(0)).toEqual(["red,green,blue"]);

    inner.destroy();
    expect(steps.splice(0)).toEqual([]);

    await waitScheduler();
    expect(steps.splice(0)).toEqual(["red"]);
  });
});

test("destroying a plugin with computed cleans up signal observers", () => {
  const selectedId = signal(0);
  const selectedIdAtom: Atom = (selectedId as any)[atomSymbol];

  class A {
    isSelected = computed(() => selectedId() === 42);
  }

  const outer = new Scope(new App());
  outer.provide([A]);
  const a = outer.resolve(A)!;

  // Evaluate the computed to establish subscriptions
  a.isSelected();
  expect(observersOf(selectedIdAtom)).toHaveLength(1);

  outer.destroy();

  // After destruction, the computed should be cleaned up from selectedId's observers
  expect(selectedIdAtom.observers).toBeUndefined();
});

test("independent plugin reads start together and only delay their consumers", async () => {
  const first = makeDeferred<string>();
  const second = makeDeferred<string>();
  const loadFirst = vi.fn(() => first);
  const loadSecond = vi.fn(() => second);
  class A {
    value = computed(loadFirst);
  }
  class B {
    value = computed(loadSecond);
  }
  class Root {
    static components = { Loading };
    static template = xml`app<Loading>
      <t t-set-slot="fallback">...</t>
      <i t-out="this.a.value()"/><i t-out="this.b.value()"/>
    </Loading>`;
    a = use(A);
    b = use(B);
  }
  const fixture = makeTestFixture();
  const app = new App({ providers: [B, A] });
  expect(loadFirst).not.toHaveBeenCalled();
  await app.createRoot(Root).mount(fixture);
  expect(loadFirst).toHaveBeenCalledTimes(1);
  expect(loadSecond).toHaveBeenCalledTimes(1);
  first.resolve("a");
  await nextTick();
  expect(fixture.innerHTML).toBe("app...");
  second.resolve("b");
  await nextTick();
  expect(fixture.innerHTML).toBe("app<i>a</i><i>b</i>");
  app.destroy();
});

test("destroying the app aborts a pending plugin read", async () => {
  let request!: AbortSignal;
  class Data {
    value = computed(() => {
      request = getAbortSignal();
      return makeDeferred<string>();
    });
  }
  class Root {
    static components = { Loading };
    static template = xml`<Loading><i t-out="this.data.value()"/></Loading>`;
    data = use(Data);
  }
  const app = new App({ providers: [Data] });
  await app.createRoot(Root).mount(makeTestFixture());
  expect(request.aborted).toBe(false);
  app.destroy();
  expect(request.aborted).toBe(true);
});

describe("provider initialization", () => {
  test("a promise returned by setup stops startup and releases resources", () => {
    const cleanup = vi.fn();
    const later = vi.fn();
    class Invalid {
      setup() {
        onCleanup(cleanup);
        return Promise.reject(new Error("late rejection"));
      }
    }
    class Later {
      setup = later;
    }
    expect(() => new App({ providers: [Invalid, Later] })).toThrow(
      "Invalid.setup() must be synchronous"
    );
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(later).not.toHaveBeenCalled();
  });
});

test("can use useListener in a plugin", () => {
  let n: number = 0;
  const bus = new EventTarget();

  class A {
    setup() {
      useListener(bus, "blip", () => n++);
      expect(n).toBe(0);
      bus.dispatchEvent(new Event("blip"));
      expect(n).toBe(1);
    }
  }

  const outer = new Scope(new App());
  outer.provide([A]);
  expect(n).toBe(1);

  bus.dispatchEvent(new Event("blip"));
  expect(n).toBe(2);
  outer.destroy();
  expect(n).toBe(2);
  bus.dispatchEvent(new Event("blip"));
  expect(n).toBe(2);
});

test("a failed provider is released and can be registered again", () => {
  const cleanup = vi.fn();
  let fail = true;
  class Retry {
    setup() {
      onCleanup(cleanup);
      if (fail) throw new Error("failed setup");
    }
  }
  const scope = new Scope({});
  expect(() => scope.provide([Retry])).toThrow("failed setup");
  expect(cleanup).toHaveBeenCalledTimes(1);
  expect(() => scope.resolve(Retry)).toThrow("No provider");
  fail = false;
  scope.provide([Retry]);
  expect(scope.resolve(Retry)).toBeInstanceOf(Retry);
  scope.destroy();
  expect(cleanup).toHaveBeenCalledTimes(2);
  expect(() => scope.provide([Retry])).toThrow("destroyed scope");
  expect(() => scope.resolve(Retry)).toThrow("destroyed scope");
});

test("an exact registration wins over a subclass at the same level", () => {
  class Theme {}
  class Local extends Theme {}
  const scope = new Scope({});
  scope.provide([Local, Theme]);
  expect(scope.resolve(Theme)).not.toBe(scope.resolve(Local));
  scope.destroy();
});
