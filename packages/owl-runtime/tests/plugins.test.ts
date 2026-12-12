import { Atom, atomSymbol, PluginManager, STATUS, types, usePlugin } from "@odoo/owl-core";
import { describe, expect, test } from "vitest";
import {
  App,
  Component,
  computed,
  effect,
  onWillDestroy,
  getAbortSignal,
  Loading,
  use,
  Plugin,
  PluginInstance,
  providePlugins,
  Resource,
  signal,
  types as t,
  useConfig,
  useListener,
  xml,
} from "../src";
import { makeDeferred, makeTestFixture, nextMicroTick, nextTick, waitScheduler } from "./helpers";

describe("basic features", () => {
  test("can instantiate and destroy a plugin", () => {
    const steps: string[] = [];

    class A extends Plugin {
      setup() {
        steps.push("setup");
        onWillDestroy(() => {
          steps.push("destroy");
        });
      }
    }

    const manager = new PluginManager(new App());
    expect(steps.splice(0)).toEqual([]);

    manager.startPlugins([A]);
    expect(steps.splice(0)).toEqual(["setup"]);

    manager.destroy();
    expect(steps.splice(0)).toEqual(["destroy"]);
  });

  test("can start plugins directly from constructor", () => {
    const steps: string[] = [];

    class A extends Plugin {
      setup() {
        steps.push("setup");
        onWillDestroy(() => {
          steps.push("destroy");
        });
      }
    }

    const manager = new PluginManager(new App());
    expect(steps.splice(0)).toEqual([]);

    manager.startPlugins([A]);
    expect(steps.splice(0)).toEqual(["setup"]);

    manager.destroy();
    expect(steps.splice(0)).toEqual(["destroy"]);
  });

  test("can set a custom id", () => {
    class A extends Plugin {
      static id = "plugin-id";
    }
    const pm = new PluginManager(new App());
    pm.startPlugins([A]);
    expect(pm.getPluginById("A")).toBe(null);
    expect(pm.getPluginById("plugin-id")).toBeInstanceOf(A);
  });

  test("fails if plugins has falsy id", () => {
    class A extends Plugin {
      static id = "";
    }
    expect(() => new PluginManager(new App()).startPlugins([A])).toThrow(`Plugin "A" has no id`);
  });

  test("can get a plugin", () => {
    let a;
    let isDestroyed = false;

    class A extends Plugin {
      static id = "a";

      setup() {
        a = this;
        onWillDestroy(() => (isDestroyed = true));
      }
    }

    const manager = new PluginManager(new App());
    manager.startPlugins([A]);
    const plugin = manager.getPluginById("a");
    expect(plugin).toBe(a);
    expect(isDestroyed).toBe(false);

    manager.destroy();
    expect(isDestroyed).toBe(true);
  });

  test("can get a plugin with no setup and no id", () => {
    class P extends Plugin {
      value = 1;
    }

    class A extends Plugin {
      p = usePlugin(P);
    }

    const manager = new PluginManager(new App());
    manager.startPlugins([A, P]);
    const a = manager.getPlugin(A)!;
    expect(a.p.value).toBe(1);
  });

  test("fails if trying to start two plugin with the same id", () => {
    class A extends Plugin {
      static id = "plugin";
    }
    class B extends Plugin {
      static id = "plugin";
    }
    expect(() => new PluginManager(new App()).startPlugins([A, B])).toThrow(
      `Trying to start a plugin with the same id as an other plugin (id: 'plugin', existing plugin: 'A', starting plugin: 'B')`
    );
  });

  test("plugin depending on another plugin with the same id (start only A)", () => {
    class A extends Plugin {
      static id = "plugin";
      b = usePlugin(B);
    }
    class B extends Plugin {
      static id = "plugin";
    }
    expect(() => new PluginManager(new App()).startPlugins([A])).toThrow(
      `Unknown plugin "plugin" (used by plugin "plugin")`
    );
  });

  test("plugin depending on another plugin with the same id (start A and B)", () => {
    class A extends Plugin {
      static id = "plugin";
      b = usePlugin(B);
    }
    class B extends Plugin {
      static id = "plugin";
    }
    expect(() => new PluginManager(new App()).startPlugins([A, B])).toThrow(
      `Unknown plugin "plugin" (used by plugin "plugin")`
    );
  });

  test("plugin depending on another plugin with the same id (start B then A)", () => {
    class A extends Plugin {
      static id = "plugin";
      b = usePlugin(B);
    }
    class B extends Plugin {
      static id = "plugin";
    }
    expect(() => new PluginManager(new App()).startPlugins([B, A])).toThrow(
      `Trying to start a plugin with the same id as an other plugin (id: 'plugin', existing plugin: 'B', starting plugin: 'A')`
    );
  });

  test("destroy order is reverse of setup order", () => {
    const steps: string[] = [];

    class A extends Plugin {
      setup() {
        steps.push("setup A");
        onWillDestroy(() => {
          steps.push("destroy A");
        });
      }
    }
    class B extends Plugin {
      setup() {
        steps.push("setup B");
        onWillDestroy(() => {
          steps.push("destroy B");
        });
      }
    }

    const manager = new PluginManager(new App());
    expect(steps.splice(0)).toEqual([]);

    manager.startPlugins([A, B]);
    expect(steps.splice(0)).toEqual(["setup A", "setup B"]);

    manager.destroy();
    expect(steps.splice(0)).toEqual(["destroy B", "destroy A"]);
  });

  test("plugins do not start twice", () => {
    const steps: string[] = [];

    class A extends Plugin {
      setup() {
        steps.push("setup");
      }
    }

    const manager = new PluginManager(new App());
    expect(steps.splice(0)).toEqual([]);

    manager.startPlugins([A, A]);
    expect(steps.splice(0)).toEqual(["setup"]);
  });

  test("plugin can have dependencies", () => {
    const steps: string[] = [];
    let a = null;
    let b = null;

    class A extends Plugin {
      static id = "a";
      setup() {
        a = this;
        steps.push("setup A");
      }
    }

    class B extends Plugin {
      static id = "b";

      a = usePlugin(A);
      setup() {
        b = this;
        steps.push("setup B");
      }
    }

    class C extends Plugin {
      static id = "c";

      a = usePlugin(A);
      b = usePlugin(B);
      setup() {
        steps.push("setup C");
      }
    }

    const manager = new PluginManager(new App());
    expect(steps.splice(0)).toEqual([]);

    manager.startPlugins([A, B, C]);
    expect(steps.splice(0)).toEqual(["setup A", "setup B", "setup C"]);
    expect(manager.getPluginById<B>("b")!.a).toBe(a);
    expect(manager.getPluginById<C>("c")!.a).toBe(a);
    expect(manager.getPluginById<C>("c")!.b).toBe(b);
  });

  test("can get plugins from pluginmanager", () => {
    let a = null;

    class A extends Plugin {
      static id = "a";
      setup() {
        a = this;
      }
    }

    const manager = new PluginManager(new App());
    manager.startPlugins([A]);
    expect(manager.getPluginById<A>("a")).toBe(a);
    expect(manager.getPluginById<A>("b")).toBe(null);
    expect(manager.getPlugin(A)).toBe(a);
  });

  test("plugin dependencies are started first", () => {
    const steps: string[] = [];
    let a = null;
    let b = null;

    class A extends Plugin {
      static id = "a";
      setup() {
        a = this;
        steps.push("setup A");
      }
    }

    class B extends Plugin {
      static id = "b";

      a = usePlugin(A);
      setup() {
        b = this;
        steps.push("setup B");
      }
    }

    class C extends Plugin {
      static id = "c";

      b = usePlugin(B);
      a = usePlugin(A);
      setup() {
        steps.push("setup C");
      }
    }

    const manager = new PluginManager(new App());
    expect(steps.splice(0)).toEqual([]);

    manager.startPlugins([C, B, A]);
    expect(steps.splice(0)).toEqual(["setup A", "setup B", "setup C"]);
    expect(manager.getPluginById<B>("b")!.a).toBe(a);
    expect(manager.getPluginById<C>("c")!.a).toBe(a);
    expect(manager.getPluginById<C>("c")!.b).toBe(b);
  });

  test("plugin dependencies must be provided", () => {
    class A extends Plugin {}
    class B extends Plugin {
      a = usePlugin(A);
    }

    const manager = new PluginManager(new App());
    expect(() => manager.startPlugins([B])).toThrow(`Unknown plugin "A" (used by plugin "B")`);
    expect(manager.getPlugin(A)).toBe(null);
  });

  test("dependency can be set in setup", () => {
    let a = null;

    class A extends Plugin {
      setup() {
        a = this;
      }
    }

    class B extends Plugin {
      static id = "b";

      declare a: PluginInstance<typeof A>;
      setup() {
        this.a = usePlugin(A);
      }
    }

    const manager = new PluginManager(new App());
    manager.startPlugins([B, A]);
    expect(manager.getPluginById<B>("b")!.a).toBe(a);
  });

  test("plugin fn cannot be called outside Plugin and Component", () => {
    class A extends Plugin {}
    expect(() => usePlugin(A)).toThrow(`No active scope`);
  });

  test("plugin lifecycle", () => {
    class A extends Plugin {}
    const manager = new PluginManager(new App());
    expect(manager.status).toBe(STATUS.NEW);

    manager.startPlugins([A]);
    expect(manager.status).toBe(STATUS.MOUNTED);

    manager.destroy();
    expect(manager.status).toBe(STATUS.DESTROYED);
  });

  test("resource can be used to start plugins", async () => {
    const steps: string[] = [];

    class PluginA extends Plugin {
      setup(): void {
        steps.push("PluginA.setup");
      }
    }
    class PluginB extends Plugin {
      setup(): void {
        steps.push("PluginB.setup");
      }
    }

    const plugins = new Resource({ validation: t.constructor(Plugin) }).add(PluginA);
    const app = new App({ plugins });
    expect(steps.splice(0)).toEqual(["PluginA.setup"]);

    plugins.add(PluginB);
    await nextMicroTick();
    expect(steps.splice(0)).toEqual(["PluginB.setup"]);

    app.destroy();
  });

  test("config can be given from app", async () => {
    const steps: string[] = [];

    class PluginA extends Plugin {
      input = useConfig("input");
      defaulted = useConfig("defaulted", types.string().optional("default"));

      setup(): void {
        steps.push(`PluginA - ${this.input} - ${this.defaulted}`);
      }
    }

    const plugins = new Resource({ validation: t.constructor(Plugin) }).add(PluginA);
    const app = new App({ plugins, config: { input: "hello" } });
    expect(steps.splice(0)).toEqual(["PluginA - hello - default"]);

    app.destroy();
  });

  test("config default can be declared in the type (.optional(value))", async () => {
    const steps: string[] = [];

    class PluginA extends Plugin {
      defaulted = useConfig("defaulted", types.string().optional("default"));
      given = useConfig("given", types.string().optional("unused"));

      setup(): void {
        steps.push(`PluginA - ${this.defaulted} - ${this.given}`);
      }
    }

    const plugins = new Resource({ validation: t.constructor(Plugin) }).add(PluginA);
    const app = new App({ plugins, config: { given: "hello" } });
    expect(steps.splice(0)).toEqual(["PluginA - default - hello"]);

    app.destroy();
  });
});

describe("sub plugin managers", () => {
  test("basic feature", () => {
    const steps: string[] = [];

    class A extends Plugin {
      setup() {
        steps.push("setup A");
        onWillDestroy(() => {
          steps.push("destroy A");
        });
      }
    }

    class B extends Plugin {
      setup() {
        steps.push("setup B");
        onWillDestroy(() => {
          steps.push("destroy B");
        });
      }
    }

    const app = new App();
    const manager = new PluginManager(app);
    manager.startPlugins([A]);
    expect(steps.splice(0)).toEqual(["setup A"]);

    const subManager = new PluginManager(app, { parent: manager });
    subManager.startPlugins([B]);
    expect(steps.splice(0)).toEqual(["setup B"]);

    subManager.destroy();
    expect(steps.splice(0)).toEqual(["destroy B"]);

    manager.destroy();
    expect(steps.splice(0)).toEqual(["destroy A"]);
  });

  test("destroying parent plugin manager does not destroy sub managers", () => {
    // The parent keeps no reference to its sub managers (it would retain
    // destroyed ones forever): whoever creates a sub manager destroys it.
    const steps: string[] = [];

    class A extends Plugin {
      setup() {
        steps.push("setup A");
        onWillDestroy(() => {
          steps.push("destroy A");
        });
      }
    }

    class B extends Plugin {
      setup() {
        steps.push("setup B");
        onWillDestroy(() => {
          steps.push("destroy B");
        });
      }
    }

    const app = new App();
    const manager = new PluginManager(app);
    manager.startPlugins([A]);
    const subManager = new PluginManager(app, { parent: manager });
    subManager.startPlugins([B]);
    expect(steps.splice(0)).toEqual(["setup A", "setup B"]);

    manager.destroy();
    expect(steps.splice(0)).toEqual(["destroy A"]);

    subManager.destroy();
    expect(steps.splice(0)).toEqual(["destroy B"]);
  });

  test("destroyed sub plugin manager is not retained by its parent", async () => {
    const steps: string[] = [];

    class P extends Plugin {
      setup() {
        steps.push("setup P");
        onWillDestroy(() => {
          steps.push("destroy P");
        });
      }
    }

    class Child extends Component {
      static template = xml`child`;
      setup() {
        providePlugins([P]);
      }
    }

    class Root extends Component {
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

    // The app-level manager must not accumulate references to the destroyed
    // sub managers (and through them, all their plugin instances).
    expect((app.pluginManager as any)._destroyCbs ?? []).toHaveLength(0);
    app.destroy();
    expect(steps.splice(0)).toEqual(["destroy P"]);
  });

  test("can access plugin in parent manager", () => {
    const steps: string[] = [];

    class A extends Plugin {
      setup() {
        steps.push("setup A");
      }
      someFunction() {
        return 1;
      }
    }

    class B extends Plugin {
      a = usePlugin(A);
      setup() {
        steps.push("setup B");
        steps.push("value " + this.a.someFunction());
      }
    }

    const app = new App();
    const manager = new PluginManager(app);
    manager.startPlugins([A]);
    expect(steps.splice(0)).toEqual(["setup A"]);

    new PluginManager(app, { parent: manager }).startPlugins([B]);
    expect(steps).toEqual(["setup B", "value 1"]);
  });

  test("plugin can be shadowed", () => {
    class A extends Plugin {
      someFunction() {
        return 1;
      }
    }

    class ShadowA extends Plugin {
      static id = "A";

      someFunction() {
        return 123;
      }
    }

    const app = new App();
    const manager = new PluginManager(app);
    manager.startPlugins([A]);
    expect(manager.getPluginById<A>("A")!.someFunction()).toBe(1);

    const subManager = new PluginManager(app, { parent: manager });
    subManager.startPlugins([ShadowA]);
    expect(subManager.getPluginById<A>("A")!.someFunction()).toBe(123);
  });

  test("dependency provided again is the local one, whatever the order", () => {
    class A extends Plugin {}
    class B extends Plugin {
      a = usePlugin(A);
    }

    const app = new App();
    const manager = new PluginManager(app);
    manager.startPlugins([A, B]);

    for (const plugins of [
      [A, B],
      [B, A],
    ]) {
      const subManager = new PluginManager(app, { parent: manager });
      subManager.startPlugins(plugins);
      const a = subManager.getPlugin(A);
      expect(a).not.toBe(manager.getPlugin(A));
      expect(subManager.getPlugin(B)!.a).toBe(a);
    }
  });

  test("dependency provided again in a later batch is the local one", () => {
    class A extends Plugin {
      static sequence = 60;
    }
    class B extends Plugin {
      a = usePlugin(A);
    }

    const app = new App();
    const manager = new PluginManager(app);
    manager.startPlugins([A]);

    const subManager = new PluginManager(app, { parent: manager });
    subManager.startPlugins([A, B]);
    expect(subManager.getPlugin(B)!.a).toBe(subManager.getPlugin(A));
    expect(subManager.getPlugin(A)).not.toBe(manager.getPlugin(A));
  });

  test("dependency shadowed by a plugin listed later is the shadowing one", () => {
    class A extends Plugin {
      value = 1;
    }
    class ShadowA extends Plugin {
      static id = "A";
      value = 2;
    }
    class B extends Plugin {
      a = usePlugin(A);
    }

    const app = new App();
    const manager = new PluginManager(app);
    manager.startPlugins([A]);

    const subManager = new PluginManager(app, { parent: manager });
    subManager.startPlugins([B, ShadowA]);
    expect(subManager.getPlugin(B)!.a.value).toBe(2);
  });
});

describe("plugins and resources", () => {
  test("can define a resource type", () => {
    class A extends Plugin {
      colors = new Resource({ name: "colors", validation: t.string() });
    }
    class B extends Plugin {
      a = usePlugin(A);

      setup() {
        this.a.colors.add("red");
      }
    }
    class C extends Plugin {
      setup() {
        usePlugin(A).colors.use("green").use("blue");
      }
    }

    const manager = new PluginManager(new App());
    manager.startPlugins([A, B, C]);
    const a = manager.getPluginById("A") as A;
    expect(a.colors.items()).toEqual(["red", "green", "blue"]);
  });

  test("resources from child plugins are available in parent plugins", () => {
    class A extends Plugin {
      colors = new Resource({ name: "colors", validation: t.string() });
    }
    class B extends Plugin {
      setup() {
        usePlugin(A).colors.use("red");
      }
    }
    class C extends Plugin {
      setup() {
        usePlugin(A).colors.use("green").use("blue");
      }
    }

    const app = new App();
    const manager = new PluginManager(app);
    manager.startPlugins([A, B]);
    const a = manager.getPlugin(A)!;
    expect(a.colors.items()).toEqual(["red"]);

    const subManager = new PluginManager(app, { parent: manager });
    subManager.startPlugins([C]);
    expect(a.colors.items()).toEqual(["red", "green", "blue"]);

    subManager.destroy();
    expect(a.colors.items()).toEqual(["red"]);
  });

  test("resources are derived values, can be seen from effect", async () => {
    class A extends Plugin {
      colors = new Resource({ name: "colors", validation: t.string() });
    }

    class B extends Plugin {
      setup() {
        usePlugin(A).colors.use("red");
      }
    }
    class C extends Plugin {
      setup() {
        usePlugin(A).colors.use("green").use("blue");
      }
    }

    const app = new App();
    const manager = new PluginManager(app);
    manager.startPlugins([A, B]);
    const a = manager.getPlugin(A)!;

    const steps: string[] = [];
    effect(() => {
      steps.push(a.colors.items().join(","));
    });
    expect(steps.splice(0)).toEqual(["red"]);

    const subManager = new PluginManager(app, { parent: manager });
    subManager.startPlugins([C]);
    expect(steps.splice(0)).toEqual([]);

    await waitScheduler();
    expect(steps.splice(0)).toEqual(["red,green,blue"]);

    subManager.destroy();
    expect(steps.splice(0)).toEqual([]);

    await waitScheduler();
    expect(steps.splice(0)).toEqual(["red"]);
  });
});

test("destroying a plugin with computed cleans up signal observers", () => {
  const selectedId = signal(0);
  const selectedIdAtom: Atom = (selectedId as any)[atomSymbol];

  class A extends Plugin {
    isSelected = computed(() => selectedId() === 42);
  }

  const manager = new PluginManager(new App());
  manager.startPlugins([A]);
  const a = manager.getPlugin(A)!;

  // Evaluate the computed to establish subscriptions
  a.isSelected();
  expect(selectedIdAtom.observers.size).toBe(1);

  manager.destroy();

  // After destruction, the computed should be cleaned up from selectedId's observers
  expect(selectedIdAtom.observers.size).toBe(0);
});

test("independent plugin reads start together and only delay their consumers", async () => {
  const first = makeDeferred<string>();
  const second = makeDeferred<string>();
  const loadFirst = vi.fn(() => first);
  const loadSecond = vi.fn(() => second);
  class A {
    static sequence = 10;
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
  const app = new App({ plugins: [B, A] });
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
  const app = new App({ plugins: [Data] });
  await app.createRoot(Root).mount(makeTestFixture());
  expect(request.aborted).toBe(false);
  app.destroy();
  expect(request.aborted).toBe(true);
});

describe("plugin sequence", () => {
  test("default sequence is 50 and can be overridden", () => {
    class P extends Plugin {}
    class Q extends Plugin {
      static sequence = 10;
    }
    expect(P.sequence).toBe(50);
    expect(Q.sequence).toBe(10);
  });

  test("plugins start in ascending sequence order, preserving order for ties", () => {
    const steps: string[] = [];

    class A extends Plugin {
      static sequence = 10;
      setup() {
        steps.push("A");
      }
    }
    class B extends Plugin {
      setup() {
        steps.push("B");
      }
    }
    class C extends Plugin {
      setup() {
        steps.push("C");
      }
    }
    class D extends Plugin {
      static sequence = 100;
      setup() {
        steps.push("D");
      }
    }

    const manager = new PluginManager(new App());
    manager.startPlugins([D, C, B, A]);
    expect(steps).toEqual(["A", "C", "B", "D"]);
  });

  test("all sequences start synchronously", () => {
    const steps: string[] = [];

    class A extends Plugin {
      static sequence = 10;
      setup() {
        steps.push("A");
      }
    }
    class B extends Plugin {
      setup() {
        steps.push("B");
      }
    }

    const manager = new PluginManager(new App());
    manager.startPlugins([B, A]);
    expect(steps).toEqual(["A", "B"]);
    expect(manager.status).toBe(STATUS.MOUNTED);
  });

  test("explicit usePlugin() dependency starts immediately regardless of sequence", () => {
    const steps: string[] = [];

    class Z extends Plugin {
      static sequence = 99;
      setup() {
        steps.push("Z");
      }
    }
    class A extends Plugin {
      static sequence = 10;
      z = usePlugin(Z);
      setup() {
        steps.push("A");
      }
    }

    const manager = new PluginManager(new App());
    manager.startPlugins([A, Z]);
    expect(steps).toEqual(["Z", "A"]);
    expect(manager.status).toBe(STATUS.MOUNTED);
  });

  test("a promise returned by setup stops startup and releases resources", () => {
    const cleanup = vi.fn();
    const later = vi.fn();
    class Invalid {
      setup() {
        onWillDestroy(cleanup);
        return Promise.reject(new Error("late rejection"));
      }
    }
    class Later {
      setup = later;
    }
    expect(() => new App({ plugins: [Invalid, Later] })).toThrow(
      "Invalid.setup() must be synchronous"
    );
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(later).not.toHaveBeenCalled();
  });

  test("destroy order is reverse of sequence order", () => {
    const steps: string[] = [];

    class A extends Plugin {
      static sequence = 10;
      setup() {
        onWillDestroy(() => steps.push("destroy A"));
      }
    }
    class B extends Plugin {
      setup() {
        onWillDestroy(() => steps.push("destroy B"));
      }
    }

    const manager = new PluginManager(new App());
    manager.startPlugins([B, A]);
    manager.destroy();
    expect(steps).toEqual(["destroy B", "destroy A"]);
  });
});

test("can use useListener in a plugin", () => {
  let n: number = 0;
  const bus = new EventTarget();

  class A extends Plugin {
    setup() {
      useListener(bus, "blip", () => n++);
      expect(n).toBe(0);
      bus.dispatchEvent(new Event("blip"));
      expect(n).toBe(1);
    }
  }

  const manager = new PluginManager(new App());
  manager.startPlugins([A]);
  expect(n).toBe(1);

  bus.dispatchEvent(new Event("blip"));
  expect(n).toBe(2);
  manager.destroy();
  expect(n).toBe(2);
  bus.dispatchEvent(new Event("blip"));
  expect(n).toBe(2);
});
