import { Atom, atomSymbol, PluginManager, STATUS, types, usePlugin } from "@odoo/owl-core";
import { describe, expect, test } from "vitest";
import {
  App,
  Component,
  computed,
  effect,
  mount,
  onWillDestroy,
  onWillStart,
  Plugin,
  PluginInstance,
  PluginProvider,
  providePlugins,
  Resource,
  Scope,
  signal,
  types as t,
  useConfig,
  useListener,
  useScope,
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

describe("onWillStart in plugins", () => {
  test("plugin onWillStart delays app mount", async () => {
    const rpc = makeDeferred<string>();

    class AsyncPlugin extends Plugin {
      static id = "async";
      data: string | null = null;
      setup() {
        onWillStart(async () => {
          this.data = await rpc;
        });
      }
    }

    class Root extends Component {
      static template = xml`<span>ok</span>`;
      p = usePlugin(AsyncPlugin);
    }

    const fixture = makeTestFixture();
    const app = new App({ plugins: [AsyncPlugin] });
    const mounted = app.createRoot(Root).mount(fixture);
    await nextTick();
    expect(fixture.innerHTML).toBe("");

    rpc.resolve("hello");
    const instance = await mounted;
    expect(instance.p.data).toBe("hello");
    expect(fixture.innerHTML).toBe("<span>ok</span>");
    app.destroy();
  });

  test("mount waits for a plugin that only starts in a later sequence batch", async () => {
    // The root reads state from a plugin (OtherPlugin) that only starts after
    // an async foundational plugin (DataPlugin, lower sequence). mount() must
    // wait for every configured plugin before building the root, otherwise
    // `usePlugin(OtherPlugin)` in the root's field initializer throws.
    const rpc = makeDeferred<void>();

    class DataPlugin extends Plugin {
      static sequence = 10;
      state = signal<string | null>(null);
      setup() {
        onWillStart(() => rpc.then(() => this.state.set("some state")));
      }
    }

    class OtherPlugin extends Plugin {
      data = usePlugin(DataPlugin);
    }

    class Root extends Component {
      static template = xml`<t t-out="this.other.data.state().length"/>`;
      other = usePlugin(OtherPlugin);
    }

    const fixture = makeTestFixture();
    const mounted = mount(Root, fixture, { plugins: [DataPlugin, OtherPlugin] });
    await nextTick();
    expect(fixture.innerHTML).toBe("");

    rpc.resolve();
    const instance = await mounted;
    expect(instance.other.data.state()).toBe("some state");
    expect(fixture.innerHTML).toBe("10");
  });

  test("multiple plugin willStarts run in parallel", async () => {
    const rpc1 = makeDeferred<number>();
    const rpc2 = makeDeferred<number>();
    const started: string[] = [];

    class A extends Plugin {
      static id = "a";
      setup() {
        onWillStart(async () => {
          started.push("a:start");
          await rpc1;
        });
      }
    }
    class B extends Plugin {
      static id = "b";
      setup() {
        onWillStart(async () => {
          started.push("b:start");
          await rpc2;
        });
      }
    }

    const app = new App({ plugins: [A, B] });
    expect(started).toEqual(["a:start", "b:start"]);

    rpc1.resolve(1);
    rpc2.resolve(2);
    await app.pluginManager.ready;
    expect(app.pluginManager.status).toBe(STATUS.MOUNTED);
    app.destroy();
  });

  test("plugin onWillStart rejection rejects mount", async () => {
    class Broken extends Plugin {
      setup() {
        onWillStart(async () => {
          throw new Error("boom");
        });
      }
    }

    class Root extends Component {
      static template = xml``;
    }

    const fixture = makeTestFixture();
    const app = new App({ plugins: [Broken] });
    await expect(app.createRoot(Root).mount(fixture)).rejects.toMatchObject({
      message: "boom",
    });
    app.destroy();
  });

  test("abortSignal passed to plugin willStart aborts on destroy", async () => {
    let captured: AbortSignal | undefined;
    const rpc = makeDeferred<number>();

    class SlowPlugin extends Plugin {
      setup() {
        onWillStart(async ({ abortSignal }) => {
          captured = abortSignal;
          await rpc;
        });
      }
    }

    const app = new App({ plugins: [SlowPlugin] });
    expect(captured!.aborted).toBe(false);

    app.destroy();
    expect(captured!.aborted).toBe(true);
    // Let the pending willStart resolve to avoid leaking its promise.
    rpc.resolve(0);
  });

  test("providePlugins defers owning component render", async () => {
    const rpc = makeDeferred<number>();
    let valueAtChildSetup = -1;

    class AsyncPlugin extends Plugin {
      static id = "async";
      value = 0;
      setup() {
        onWillStart(async () => {
          this.value = await rpc;
        });
      }
    }

    class Child extends Component {
      static template = xml`<span>child</span>`;
      p = usePlugin(AsyncPlugin);
      setup() {
        valueAtChildSetup = this.p.value;
      }
    }

    class Parent extends Component {
      static template = xml`<Child/>`;
      static components = { Child };
      setup() {
        providePlugins([AsyncPlugin]);
      }
    }

    const fixture = makeTestFixture();
    const app = new App();
    const mounted = app.createRoot(Parent).mount(fixture);
    await nextTick();
    expect(valueAtChildSetup).toBe(-1);
    expect(fixture.innerHTML).toBe("");

    rpc.resolve(42);
    await mounted;
    expect(valueAtChildSetup).toBe(42);
    expect(fixture.innerHTML).toBe("<span>child</span>");
    app.destroy();
  });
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

  test("plugins start in ascending sequence order, array order within a batch", () => {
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

  test("all-synchronous batches start synchronously and mount immediately", () => {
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
    // no async init: both batches start synchronously, fast path preserved
    expect(steps).toEqual(["A", "B"]);
    expect(manager.status).toBe(STATUS.MOUNTED);
  });

  test("lower-sequence batch fully resolves before next batch starts", async () => {
    const rpc = makeDeferred<string>();
    const steps: string[] = [];

    class Foundation extends Plugin {
      static id = "foundation";
      static sequence = 10;
      data: string | null = null;
      setup() {
        steps.push("foundation:setup");
        onWillStart(async () => {
          steps.push("foundation:willStart");
          this.data = await rpc;
        });
      }
    }

    class Feature extends Plugin {
      foundation = usePlugin(Foundation);
      setup() {
        steps.push(`feature:setup (data=${this.foundation.data})`);
      }
    }

    const manager = new PluginManager(new App());
    manager.startPlugins([Feature, Foundation]);
    expect(steps.splice(0)).toEqual(["foundation:setup", "foundation:willStart"]);
    expect(manager.getPlugin(Feature)).toBe(null);

    rpc.resolve("hello");
    await manager.ready;
    // Feature's setup only ran once Foundation was fully loaded
    expect(steps.splice(0)).toEqual(["feature:setup (data=hello)"]);
    expect(manager.status).toBe(STATUS.MOUNTED);
    manager.destroy();
  });

  test("plugins started synchronously see the ready promise of all batches", async () => {
    const rpc = makeDeferred<string>();
    const steps: string[] = [];
    let readyInSetup: Promise<void> | null = null;

    class Foundation extends Plugin {
      static sequence = 10;
      setup() {
        readyInSetup = manager.ready;
        readyInSetup.then(() => steps.push("ready"));
        onWillStart(() => rpc);
      }
    }
    class Feature extends Plugin {
      setup() {
        steps.push("feature:setup");
      }
    }

    const manager = new PluginManager(new App());
    manager.startPlugins([Feature, Foundation]);
    expect(readyInSetup).toBe(manager.ready);

    rpc.resolve("hello");
    await manager.ready;
    expect(steps).toEqual(["feature:setup", "ready"]);
    manager.destroy();
  });

  test("ready is resolved when all plugins start synchronously", async () => {
    let readyInSetup: Promise<void> | null = null;

    class A extends Plugin {
      setup() {
        readyInSetup = manager.ready;
      }
    }

    const manager = new PluginManager(new App());
    manager.startPlugins([A]);
    expect(manager.status).toBe(STATUS.MOUNTED);
    expect(readyInSetup).toBe(manager.ready);
    await readyInSetup;
    manager.destroy();
  });

  test("same-sequence plugins run their willStarts in parallel", async () => {
    const rpc1 = makeDeferred<number>();
    const rpc2 = makeDeferred<number>();
    const started: string[] = [];

    class A extends Plugin {
      setup() {
        onWillStart(async () => {
          started.push("a:start");
          await rpc1;
        });
      }
    }
    class B extends Plugin {
      setup() {
        onWillStart(async () => {
          started.push("b:start");
          await rpc2;
        });
      }
    }

    const manager = new PluginManager(new App());
    manager.startPlugins([A, B]);
    expect(started).toEqual(["a:start", "b:start"]);

    rpc1.resolve(1);
    rpc2.resolve(2);
    await manager.ready;
    expect(manager.status).toBe(STATUS.MOUNTED);
    manager.destroy();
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

  test("rejection in an early batch skips later batches", async () => {
    const steps: string[] = [];

    class Broken extends Plugin {
      static sequence = 10;
      setup() {
        onWillStart(async () => {
          throw new Error("boom");
        });
      }
    }
    class Feature extends Plugin {
      setup() {
        steps.push("feature:setup");
      }
    }

    const manager = new PluginManager(new App());
    manager.startPlugins([Broken, Feature]);
    await expect(manager.ready).rejects.toMatchObject({ message: "boom" });
    expect(steps).toEqual([]);
    expect(manager.getPlugin(Feature)).toBe(null);
    expect(manager.status).not.toBe(STATUS.MOUNTED);
    manager.destroy();
  });

  test("status flips to MOUNTED only after the last batch", async () => {
    const rpc = makeDeferred<number>();

    class A extends Plugin {
      static sequence = 10;
      setup() {
        onWillStart(() => rpc);
      }
    }
    class B extends Plugin {}

    const manager = new PluginManager(new App());
    manager.startPlugins([A, B]);
    expect(manager.status).toBe(STATUS.NEW);

    rpc.resolve(1);
    await manager.ready;
    expect(manager.status).toBe(STATUS.MOUNTED);
    manager.destroy();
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

  test("plugin added to resource while startup is pending waits for previous batches", async () => {
    const rpc = makeDeferred<string>();
    const steps: string[] = [];

    class A extends Plugin {
      setup() {
        steps.push("A:setup");
        onWillStart(() => rpc);
      }
    }
    class B extends Plugin {
      setup() {
        steps.push("B:setup");
      }
    }

    const plugins = new Resource({ validation: t.constructor(Plugin) }).add(A);
    const app = new App({ plugins });
    expect(steps.splice(0)).toEqual(["A:setup"]);

    plugins.add(B);
    await nextMicroTick();
    // A's willStart is still pending: B must wait for it
    expect(steps.splice(0)).toEqual([]);

    rpc.resolve("done");
    await app.pluginManager.ready;
    expect(steps.splice(0)).toEqual(["B:setup"]);
    expect(app.pluginManager.status).toBe(STATUS.MOUNTED);
    app.destroy();
  });

  test("sequence works with plugins given to the App", async () => {
    const rpc = makeDeferred<string>();
    const steps: string[] = [];

    class Foundation extends Plugin {
      static sequence = 10;
      setup() {
        onWillStart(() => rpc);
      }
    }
    class Feature extends Plugin {
      setup() {
        steps.push("feature:setup");
      }
    }

    class Root extends Component {
      static template = xml`<span>ok</span>`;
    }

    const fixture = makeTestFixture();
    const app = new App({ plugins: [Feature, Foundation] });
    const mounted = app.createRoot(Root).mount(fixture);
    await nextTick();
    expect(steps.splice(0)).toEqual([]);
    expect(fixture.innerHTML).toBe("");

    rpc.resolve("ok");
    await mounted;
    expect(steps.splice(0)).toEqual(["feature:setup"]);
    expect(fixture.innerHTML).toBe("<span>ok</span>");
    app.destroy();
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

describe("plugin interfaces", () => {
  test("interfaces and the concrete plugin share one lifecycle, regardless of list order", async () => {
    const Reader = Plugin.interface("Storage", { read: t.function() });
    const Writer = Plugin.interface("Storage");
    const steps: string[] = [];
    class Files extends Plugin {
      static sequence = 100;
      read() {}
      setup() {
        steps.push("setup");
        onWillStart(async () => {
          steps.push("start");
        });
        onWillDestroy(() => steps.push("destroy"));
      }
    }
    class Editor extends Plugin {
      reader = usePlugin(Reader);
      writer = usePlugin(Writer);
      files = usePlugin(Files);
    }
    const app = new App({
      plugins: [Editor, Reader.provide(Files), Writer.provide(Files), Files],
    });
    await app.pluginManager.ready;
    const editor = app.pluginManager.getPlugin(Editor)!;
    expect(editor.reader).toBe(editor.files);
    expect(editor.writer).toBe(editor.files);
    app.destroy();
    expect(steps).toEqual(["setup", "start", "destroy"]);
  });

  test("the same name does not satisfy a missing dependency", () => {
    const Reader = Plugin.interface("Files");
    const Other = Plugin.interface("Files");
    class Files extends Plugin {}
    class Editor extends Plugin {
      reader = usePlugin(Reader);
    }
    const manager = new PluginManager(new App());
    expect(() => manager.startPlugins([Other.provide(Files), Editor])).toThrow(
      'No implementation provided for plugin interface "Files" (used by plugin "Editor")'
    );
  });

  test("an interface alone cannot be started", () => {
    const Storage = Plugin.interface("Storage");
    const manager = new PluginManager(new App());
    // @ts-expect-error a JavaScript caller may forget .provide()
    expect(() => manager.startPlugins([Storage])).toThrow(
      'Plugin interface "Storage" needs an implementation'
    );
  });

  test("conflicting implementations fail before setup", () => {
    const Storage = Plugin.interface("Storage");
    class Files extends Plugin {
      setup() {
        throw new Error("should not start");
      }
    }
    class Memory extends Plugin {}
    const manager = new PluginManager(new App());
    expect(() => manager.startPlugins([Storage.provide(Files), Storage.provide(Memory)])).toThrow(
      'Conflicting implementations for plugin interface "Storage": "Files" and "Memory"'
    );
  });

  test("an inherited binding keeps its own instance when the concrete id is shadowed", () => {
    const Storage = Plugin.interface("Storage");
    class Files extends Plugin {}
    class Local extends Plugin {
      static id = Files.id;
      static scoped() {
        return { local: true };
      }
    }
    class Editor extends Plugin {
      storage = usePlugin(Storage);
      files = usePlugin(Files);
    }
    const app = new App({ plugins: [Storage.provide(Files)] });
    const child = new PluginManager(app, { parent: app.pluginManager });
    child.startPlugins([Local, Editor]);
    const editor = child.getPlugin(Editor)!;
    expect(editor.storage).toBe(app.pluginManager.getPlugin(Files));
    expect(editor.files).toEqual({ local: true });
    child.destroy();
    app.destroy();
  });

  test("dev mode validates the scoped view when the interface is used", () => {
    const Reader = Plugin.interface("Reader", { read: t.function() });
    class Files extends Plugin {
      read() {}
      static scoped() {
        return {};
      }
    }
    class Editor extends Plugin {
      reader = usePlugin(Reader);
    }
    const manager = new PluginManager(new App({ test: true }));
    // @ts-expect-error simulate a JavaScript provider with an invalid view
    manager.startPlugins([Reader.provide(Files)]);
    expect(() => manager.startPlugins([Editor])).toThrow(
      /Plugin "Files" does not match interface "Reader"[\s\S]*read/
    );
    const prod = new PluginManager(new App());
    // @ts-expect-error validation is skipped in production
    prod.startPlugins([Editor, Reader.provide(Files)]);
    expect(prod.getPlugin(Editor)!.reader).toEqual({});
  });

  test("a resource can bind an already started plugin and add a consumer", async () => {
    const Storage = Plugin.interface("Storage");
    class Files extends Plugin {}
    class Editor extends Plugin {
      storage = usePlugin(Storage);
    }
    const providers = new Resource<PluginProvider>().add(Files);
    const app = new App({ plugins: providers });
    const files = app.pluginManager.getPlugin(Files);
    providers.add(Storage.provide(Files));
    providers.add(Editor);
    await nextMicroTick();
    expect(app.pluginManager.getPlugin(Editor)!.storage).toBe(files);
    app.destroy();
  });

  test("an inherited implementation creates a fresh view in the consumer's scope", async () => {
    const Reader = Plugin.interface("Reader", { read: t.function() });
    class Files extends Plugin {
      static scoped(self: Files, scope: Scope) {
        return { read: () => scope };
      }
    }
    class Root extends Component {
      static template = xml``;
      setup() {
        providePlugins([]);
        const first = usePlugin(Reader);
        expect(first).not.toBe(usePlugin(Reader));
        expect(first.read()).toBe(useScope());
      }
    }
    const app = new App({ test: true, plugins: [Reader.provide(Files)] });
    await app.createRoot(Root).mount(makeTestFixture());
    app.destroy();
  });

  test("providePlugins can override an interface for a subtree", async () => {
    const fixture = makeTestFixture();
    const Theme = Plugin.interface("Theme", { color: t.string() });
    class Light extends Plugin {
      color = "light";
    }
    class Dark extends Plugin {
      color = "dark";
    }
    class Panel extends Plugin {
      theme = usePlugin(Theme);
    }
    class Child extends Component {
      static template = xml`<t t-out="this.theme.color"/>`;
      theme = usePlugin(Theme);
    }
    class Section extends Component {
      static components = { Child };
      static template = xml`<div><t t-out="this.panel.theme.color"/>:<Child/></div>`;
      setup() {
        providePlugins([Panel, Theme.provide(Dark)]);
        this.panel = usePlugin(Panel);
      }
      declare panel: PluginInstance<typeof Panel>;
    }
    class Root extends Component {
      static components = { Child, Section };
      static template = xml`<Child/><Section/><Child/>`;
    }
    await mount(Root, fixture, { plugins: [Theme.provide(Light)] });
    expect(fixture.innerHTML).toBe("light<div>dark:dark</div>light");
  });
});
