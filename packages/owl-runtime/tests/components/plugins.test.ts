import {
  App,
  Scope,
  computed,
  mount,
  onWillDestroy,
  Loading,
  Provider,
  provide,
  Resource,
  signal,
  types as t,
  useApp,
  useConfig,
  useEffect,
  use,
  xml,
} from "../../src";
import {
  getConsoleOutput,
  makeDeferred,
  makeTestFixture,
  nextMicroTick,
  nextTick,
  snapshotEverything,
} from "../helpers";

let fixture: HTMLElement;

snapshotEverything();
beforeEach(() => {
  fixture = makeTestFixture();
});

test("basic use", async () => {
  class PluginA {
    value = "value from plugin";
  }

  class Test {
    static template = xml`<t t-out="this.a.value"/>`;
    a = use(PluginA);
  }

  await mount(Test, fixture, { providers: [PluginA] });
  expect(fixture.innerHTML).toBe("value from plugin");
});

test("can be started with resource", async () => {
  class PluginA {
    value = "value from plugin";
  }

  class Test {
    static template = xml`<t t-out="this.a.value"/>`;
    a = use(PluginA);
  }

  const plugins = new Resource<Provider>().add(PluginA);
  await mount(Test, fixture, { providers: plugins });
  expect(fixture.innerHTML).toBe("value from plugin");
});

test("plugins added to resource starts automatically", async () => {
  const steps: string[] = [];

  class PluginA {
    setup() {
      steps.push("PluginA started");
    }
  }

  class Test {
    static template = xml``;
  }

  const plugins = new Resource<Provider>();
  await mount(Test, fixture, { providers: plugins });
  expect(steps.splice(0)).toEqual([]);

  plugins.add(PluginA);
  await nextMicroTick();
  expect(steps.splice(0)).toEqual(["PluginA started"]);
});

test("a global plugin can import the current app", async () => {
  let _appFromPlugin: any = null;

  class PluginA {
    setup() {
      _appFromPlugin = useApp();
    }
  }

  class Test {
    static template = xml`coucou`;
  }

  const app = new App({ providers: [PluginA] });
  await app.createRoot(Test).mount(fixture);
  expect(fixture.innerHTML).toBe("coucou");
  expect(_appFromPlugin).toBe(app);
});

test("basic use (setup)", async () => {
  class PluginA {
    value = "value from plugin";
  }

  class Test {
    static template = xml`<t t-out="this.a.value"/>`;
    declare a: PluginA;

    setup() {
      this.a = use(PluginA);
    }
  }

  await mount(Test, fixture, { providers: [PluginA] });
  expect(fixture.innerHTML).toBe("value from plugin");
});

test("get plugin which is not started", async () => {
  const steps: string[] = [];

  class PluginA {
    value = "value from plugin";
  }

  class Test {
    static template = xml``;
    declare a: PluginA;

    setup() {
      try {
        this.a = use(PluginA);
      } catch (e) {
        steps.push((e as Error).message);
      }
    }
  }

  await mount(Test, fixture);
  expect(steps.splice(0)).toEqual([`No provider for PluginA`]);
});

test("components can start plugins", async () => {
  class PluginA {
    value = "value from plugin A";
  }

  class PluginB {
    value = "value from plugin B";
  }

  class Test {
    static template = xml`<t t-out="this.a.value"/> - <t t-out="this.b.value"/>`;
    declare a: PluginA;
    declare b: PluginB;

    setup() {
      this.a = use(PluginA); // PluginA is already started, we can get it
      // PluginB is not started yet so we'll crash if we try to get it (tested in a previous test)

      provide([PluginB]);
      this.b = use(PluginB); // PluginB is now started, we can get it
    }
  }

  await mount(Test, fixture, { providers: [PluginA] });
  expect(fixture.innerHTML).toBe("value from plugin A - value from plugin B");
});

test("components start plugins at their level", async () => {
  class PluginA {
    value = "pA";
  }

  class PluginB {
    value = "pB";
  }

  class Level3 {
    static template = xml`3: <t t-out="this.a.value"/> - <t t-out="this.b.value"/>`;

    a = use(PluginA);
    b = use(PluginB);
  }

  class Level2 {
    static template = xml`2: <t t-out="this.a.value"/> | <Level3/>`;
    static components = { Level3 };

    a = use(PluginA);

    setup() {
      provide([PluginB]);
    }
  }

  class Level1 {
    static template = xml`1 | <Level2/>`;
    static components = { Level2 };

    setup() {
      provide([PluginA]);
    }
  }

  const app = new App();
  await app.createRoot(Level1).mount(fixture);
  expect(() => app.scope.resolve(PluginA)).toThrow("No provider for PluginA");
  expect(() => app.scope.resolve(PluginB)).toThrow("No provider for PluginB");
  expect(fixture.innerHTML).toBe("1 | 2: pA | 3: pA - pB");
});

test("components can give config to plugins", async () => {
  class PluginA {
    inputA = useConfig("inputAlias", t.string());
  }

  class PluginB {
    inputB = useConfig("otherInput", t.number());
    other = 1;
  }

  class Test {
    static template = xml`<t t-out="this.a.inputA"/>-<t t-out="this.b.inputB"/>`;
    declare a: PluginA;
    declare b: PluginB;

    setup() {
      provide([PluginA, PluginB], { inputAlias: "hamburger", otherInput: 123 });
      this.a = use(PluginA);
      this.b = use(PluginB);
    }
  }
  await mount(Test, fixture);
  expect(fixture.innerHTML).toBe("hamburger-123");
});

test("plugin config are validated", async () => {
  class PluginA {
    inputA = useConfig("input", t.string());
  }

  class Test {
    static template = xml`<t t-out="this.a.inputA"/>`;
    declare a: PluginA;

    setup() {
      provide([PluginA], { input: 123 } as any);
      this.a = use(PluginA);
    }
  }
  await expect(mount(Test, fixture, { dev: true })).rejects.toThrow(
    "Config does not match the type"
  );
  expect(getConsoleOutput()).toEqual([`info:Owl is running in 'dev' mode.`]);
});

test("optional plugin config work as expected (value given)", async () => {
  class PluginA {
    inputA = useConfig("input", t.string().optional()) || "abc";
  }

  class Test {
    static template = xml`<t t-out="this.a.inputA"/>`;
    a = use(PluginA);
  }
  await mount(Test, fixture, { providers: [PluginA], dev: true, config: { input: "def" } });
  expect(fixture.innerHTML).toBe("def");
});

test("optional plugin config work as expected (no value given)", async () => {
  class PluginA {
    inputA = useConfig("input", t.string().optional()) || "abc";
  }

  class Test {
    static template = xml`<t t-out="this.a.inputA"/>`;
    a = use(PluginA);
  }
  await mount(Test, fixture, { providers: [PluginA], dev: true, config: {} });
  expect(fixture.innerHTML).toBe("abc");
});

test("optional plugin config work as expected (no config given)", async () => {
  class PluginA {
    inputA = useConfig("input", t.string().optional()) || "abc";
  }

  class Test {
    static template = xml`<t t-out="this.a.inputA"/>`;
    a = use(PluginA);
  }
  await mount(Test, fixture, { providers: [PluginA], dev: true });
  expect(fixture.innerHTML).toBe("abc");
});

test("shadow plugin", async () => {
  class PluginA {
    value = "a";
  }

  class ShadowPluginA extends PluginA {
    value = "shadow";
  }

  class Level3 {
    static template = xml`<t t-out="this.a.value"/>`;
    a = use(PluginA);
  }

  class Level2 {
    static template = xml`<Level3/>`;
    static components = { Level3 };

    setup() {
      provide([ShadowPluginA]);
    }
  }

  class Level1 {
    static template = xml`<t t-out="this.a.value"/> | <Level2/>`;
    static components = { Level2 };

    a = use(PluginA);
  }

  await mount(Level1, fixture, { providers: [PluginA] });
  expect(fixture.innerHTML).toBe("a | shadow");
});

test("components can register resources", async () => {
  class PluginA {
    colors = new Resource({ name: "colors", validation: t.string() });

    value = computed(() => {
      return this.colors.items().join("|");
    });
  }

  class Level2 {
    static template = xml`2: <t t-out="this.a.value()"/> `;

    a = use(PluginA);
    setup() {
      this.a.colors.use("from lvl 2");
      expect(this.a.colors.items()).toEqual(["from lvl 1", "from lvl 2"]);
    }
  }

  class Level1 {
    static template = xml`1 | <Level2/>`;
    static components = { Level2 };

    setup() {
      const a = use(PluginA);
      a.colors.use("from lvl 1");
      expect(a.colors.items()).toEqual(["from lvl 1"]);
    }
  }

  const app = new App({ providers: [PluginA] });
  const a = app.scope.resolve(PluginA)!;
  expect(a.colors.items()).toEqual([]);

  await app.createRoot(Level1).mount(fixture);
  expect(a.colors.items()).toEqual(["from lvl 1", "from lvl 2"]);
  expect(fixture.innerHTML).toBe("1 | 2: from lvl 1|from lvl 2 ");
});

test("components, plugins, useEffect", async () => {
  const value = signal("a");
  const derived = signal("a");

  class P {
    setup() {
      useEffect(() => {
        derived.set(value());
      });
      // this triggers the bug
      value();
    }
  }

  class R {
    static template = xml`
      <t t-out="this.value()"/>
      <t t-out="this.derived()"/>`;

    value = value;
    derived = derived;
  }

  await mount(R, fixture, { providers: [P] });
  expect(fixture.innerHTML).toBe("aa");

  value.set("b");
  await nextTick();
  expect(fixture.innerHTML).toBe("bb");
  value.set("c");
  await nextTick();
  expect(fixture.innerHTML).toBe("cc");
});

test("components mounted by plugin", async () => {
  class R2 {
    static template = xml`<t t-out="this.p.value"/>`;
    p = use(P);
  }

  class P {
    value = "def";
    setup() {
      const app = useApp();
      const root = app.createRoot(R2);
      root.mount(fixture);
      onWillDestroy(() => {
        root.destroy();
      });
    }
  }

  class R {
    static template = xml`abc`;
  }

  await mount(R, fixture, { providers: [P] });
  expect(fixture.innerHTML).toBe("defabc");
});

test("use returns the scoped view when the provider defines one", async () => {
  class ORM {
    static scoped(self: ORM, scope: Scope): ORM {
      return Object.assign(Object.create(self), {
        read: scope.run.bind(scope, self.read),
      });
    }
    unscoped = this;
    read = async (id: number) => `record ${id}`;
  }

  let comp: Test;
  class Test {
    static template = xml``;
    orm = use(ORM);
    orm2 = use(ORM);
    setup() {
      comp = this;
    }
  }

  const app = new App({ providers: [ORM] });
  await app.createRoot(Test).mount(fixture);

  const rawOrm = app.scope.resolve(ORM)!;
  expect(comp!.orm).not.toBe(rawOrm);
  expect(comp!.orm.unscoped).toBe(rawOrm);
  expect(Object.getPrototypeOf(comp!.orm)).toBe(rawOrm);
  // one view per use call
  expect(comp!.orm2).not.toBe(comp!.orm);
  expect(await comp!.orm.read(3)).toBe("record 3");
  app.destroy();
});

test("scoped plugin methods are guarded by the consumer's lifetime", async () => {
  const request = makeDeferred<string>();

  class ORM {
    static scoped(self: ORM, scope: Scope): ORM {
      return Object.assign(Object.create(self), {
        read: scope.run.bind(scope, self.read),
      });
    }
    unscoped = this;
    read = () => request;
  }

  let comp: Test;
  class Test {
    static template = xml``;
    orm = use(ORM);
    setup() {
      comp = this;
    }
  }

  const app = new App({ providers: [ORM] });
  await app.createRoot(Test).mount(fixture);

  const guarded = comp!.orm.read();
  const unguarded = comp!.orm.unscoped.read();
  app.destroy();
  request.resolve("data");

  await expect(guarded).rejects.toThrow("The operation was aborted");
  await expect(unguarded).resolves.toBe("data");
});

test("provided plugin data can suspend a child while setup stays synchronous", async () => {
  const rpc = makeDeferred<string>();
  const steps: string[] = [];
  class Foundation {
    data = computed(() => rpc);
    setup() {
      steps.push("foundation");
    }
  }
  class Feature {
    foundation = use(Foundation);
    text = computed(() => this.foundation.data().toUpperCase());
    setup() {
      steps.push("feature");
    }
  }
  class Child {
    static template = xml`<span t-out="this.feature.text()"/>`;
    feature = use(Feature);
  }
  class Parent {
    static template = xml`<Loading><t t-set-slot="fallback">wait</t><Child/></Loading>`;
    static components = { Child, Loading };
    setup() {
      provide([Feature, Foundation]);
    }
  }
  const app = new App();
  await app.createRoot(Parent).mount(fixture);
  expect(steps).toEqual(["foundation", "feature"]);
  expect(fixture.innerHTML).toBe("wait");
  rpc.resolve("hello");
  await nextTick();
  expect(fixture.innerHTML).toBe("<span>HELLO</span>");
  app.destroy();
});
