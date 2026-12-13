import {
  App,
  Loading,
  computed,
  effect,
  immediateEffect,
  signal,
  t,
  useProps,
  xml,
} from "../../src";
import { makeTestFixture, nextTick } from "../helpers";

let fixture: HTMLElement;
beforeEach(() => {
  fixture = makeTestFixture();
});

test("frozen prop snapshots treat prototype names as ordinary keys", async () => {
  class Child {
    static template = xml``;
    all = useProps();
    selected = useProps(["__proto__", "constructor"]);
  }
  const input = { ["__proto__"]: { value: 1 }, constructor: "label" };
  const app = new App();
  const child = await app.createRoot(Child, { props: input }).mount(fixture);
  for (const props of [child.all, child.selected]) {
    expect(Object.getPrototypeOf(props)).toBeNull();
    expect(Object.isFrozen(props)).toBe(true);
    expect(props.__proto__).toBe(input.__proto__);
    expect(props.constructor).toBe("label");
    expect("toString" in props).toBe(false);
  }
  expect(Object.isFrozen(input)).toBe(false);
  app.destroy();
});

test("a missing prop stays absent when the parent replaces its spread", async () => {
  const values: unknown[] = [];
  class Child {
    static template = xml`<span t-out="this.label()"/>`;
    props = useProps();
    label = computed(() => this.props.name ?? "missing");
    setup() {
      effect(() => values.push(this.props.name));
    }
  }
  class Parent {
    static components = { Child };
    static template = xml`<Child t-props="this.inputs()"/>`;
    inputs = signal<Record<string, unknown>>({});
  }
  const app = new App();
  const parent = await app.createRoot(Parent).mount(fixture);
  for (const name of ["A", undefined, "B"]) {
    parent.inputs.set(name ? { name } : {});
    await nextTick();
    expect(fixture.textContent).toBe("missing");
  }
  expect(values).toEqual([undefined]);
  app.destroy();
});

test("key membership and enumeration distinguish absent from explicit undefined", async () => {
  const keys: string[][] = [];
  const present: boolean[] = [];
  class Child {
    static template = xml``;
    props = useProps();
    setup() {
      effect(() => keys.push(Object.keys(this.props)));
      effect(() => present.push("name" in this.props));
    }
  }
  class Parent {
    static components = { Child };
    static template = xml`<Child t-key="this.inputs()" t-props="this.inputs()"/>`;
    inputs = signal<Record<string, unknown>>({});
  }
  const app = new App();
  const parent = await app.createRoot(Parent).mount(fixture);
  for (const inputs of [{ name: undefined }, { name: 1 }, {}]) {
    parent.inputs.set(inputs);
    await nextTick();
    expect(keys.at(-1)).toEqual(Object.keys(inputs));
  }
  expect(keys).toEqual([[], ["name"], ["name"], []]);
  expect(present).toEqual([false, true, true, false]);
  app.destroy();
});

test("a destructured reader first called during notification follows later updates", async () => {
  const values: string[] = [];
  class Child {
    static template = xml``;
    props = useProps(["show", "label"]);
    setup() {
      const { show, label } = this.props;
      immediateEffect(() => {
        if (show()) values.push(label());
      });
    }
  }
  class Parent {
    static components = { Child };
    static template = xml`<Child show="this.show" label="this.label"/>`;
    show = signal(false);
    label = signal("hidden");
  }
  const app = new App();
  const parent = await app.createRoot(Parent).mount(fixture);
  parent.show.set(true);
  parent.label.set("first");
  await nextTick();
  parent.label.set("second");
  await nextTick();
  expect(values).toEqual(["hidden", "first", "second"]);
  app.destroy();
});

test("passing the same signal twice only triggers one immediate effect", async () => {
  const values: string[] = [];
  class Child {
    static template = xml``;
    props = useProps(["a", "b"]);
    setup() {
      immediateEffect(() => values.push(this.props.a() + this.props.b()));
    }
  }
  class Parent {
    static components = { Child };
    static template = xml`<Child a="this.value" b="this.value"/>`;
    value = signal("a");
  }
  const app = new App();
  const parent = await app.createRoot(Parent).mount(fixture);
  parent.value.set("b");
  await nextTick();
  expect(values).toEqual(["aa", "bb"]);
  app.destroy();
});

test("replacing a spread does not rerun effects or change defaults", async () => {
  const raw: unknown[] = [];
  const resolved: unknown[] = [];
  class Child {
    static template = xml``;
    all = useProps();
    props = useProps({ name: t.string().optional("default") });
    setup() {
      effect(() => raw.push(this.all.name));
      effect(() => resolved.push(this.props.name));
    }
  }
  class Parent {
    static components = { Child };
    static template = xml`<Child t-props="this.inputs()"/>`;
    inputs = signal<Record<string, unknown>>({});
  }
  const app = new App({ test: true });
  const parent = await app.createRoot(Parent).mount(fixture);
  for (const inputs of [{ unused: 1 }, { name: "default" }, { name: "new" }, {}]) {
    parent.inputs.set(inputs);
    await nextTick();
  }
  expect(raw).toEqual([undefined]);
  expect(resolved).toEqual(["default"]);
  app.destroy();
});

test("props are shallow and readonly with or without a schema", async () => {
  const model = { count: 1 };
  const shared = signal(0);
  class Form {
    static template = xml``;
    all = useProps();
    fields = useProps(["model", "shared"]);
    typed = useProps({ model: t.object(), shared: t.signal() });
  }
  const app = new App();
  const form = await app.createRoot(Form, { props: { model, shared } }).mount(fixture);
  for (const props of [form.all, form.fields, form.typed]) {
    expect(props.model).toBe(model);
    expect(props.shared).toBe(shared);
    expect(Reflect.set(props, "model", {})).toBe(false);
    expect(Reflect.set(props, "extra", 1)).toBe(false);
    expect(Reflect.deleteProperty(props, "model")).toBe(false);
    expect(Reflect.defineProperty(props, "shared", { value: null })).toBe(false);
    expect(props.model).toBe(model);
  }
  app.destroy();
});

test("useProps has one API and requires a component scope", () => {
  expect(useProps).not.toHaveProperty("static");
  expect(() => useProps(["name"])).toThrow("No active scope");
});

test.each([
  ['<Child count.signal="1"/>', "signal"],
  ['<Child fn.alike="() => 1"/>', "alike"],
  ['<Child fn.bind.alike="this.method"/>', "bind.alike"],
  ['<Child label.translate.alike="hello"/>', "translate.alike"],
  ['<t t-call="other" fn.alike="this.method"/>', "alike"],
  ['<t t-call-slot="default" fn.bind.alike="this.method"/>', "bind.alike"],
  ['<Child><t t-set-slot="foo" fn.alike="this.method">text</t></Child>', "alike"],
])("the compiler rejects %s", async (template, suffix) => {
  class Child {
    static template = xml``;
  }
  class Parent {
    static components = { Child };
    static template = xml`${template}`;
  }
  const app = new App();
  await expect(app.createRoot(Parent).mount(fixture)).rejects.toThrow(
    `Invalid prop suffix: ${suffix}`
  );
  app.destroy();
});

test("a call captures a value while a reader follows later writes", async () => {
  const values: number[] = [];
  class Child {
    static template = xml`<span><t t-out="this.initial"/>/<t t-out="this.props.count() ?? 1"/></span>`;
    props = useProps({
      initial: t.number().optional(1),
      count: t.function<[], number | undefined>(),
    });
    initial!: number;
    setup() {
      this.initial = this.props.initial;
      effect(() => values.push(this.props.count() ?? 1));
    }
  }
  class Parent {
    static components = { Child };
    static template = xml`<Child initial="this.count()" count="this.count"/>`;
    count = signal<number | undefined>(undefined);
  }
  const app = new App({ test: true });
  const parent = await app.createRoot(Parent).mount(fixture);
  expect(fixture.textContent).toBe("1/1");
  parent.count.set(2);
  await nextTick();
  expect(fixture.textContent).toBe("1/2");
  parent.count.set(undefined);
  await nextTick();
  expect(fixture.textContent).toBe("1/1");
  expect(values).toEqual([1, 2, 1]);
  app.destroy();
});

test("a parent can still share a writable signal explicitly", async () => {
  class Counter {
    static template = xml`<button t-on-click="this.increment" t-out="this.props.count()"/>`;
    props = useProps({ count: t.signal(t.number()) });
    increment() {
      this.props.count.set(this.props.count() + 1);
    }
  }
  class Parent {
    static components = { Counter };
    static template = xml`<Counter count="this.count"/>`;
    count = signal(0);
  }
  const app = new App({ test: true });
  const parent = await app.createRoot(Parent).mount(fixture);
  fixture.querySelector("button")!.click();
  await nextTick();
  expect(parent.count()).toBe(1);
  expect(fixture.textContent).toBe("1");
  parent.count.set(42);
  await nextTick();
  expect(fixture.textContent).toBe("42");
  app.destroy();
});

test("each keyed item tracks its own reader across moves", async () => {
  class Item {
    static template = xml`<span t-out="this.props.value()"/>`;
    props = useProps({ value: t.function<[], number>() });
  }
  class Parent {
    static components = { Item };
    static template = xml`<Item t-foreach="this.rows()" t-as="row" t-key="row.id" value="() => row.n"/>`;
    rows = signal([
      { id: "a", n: 1 },
      { id: "b", n: 2 },
    ]);
  }
  const app = new App({ test: true });
  const parent = await app.createRoot(Parent).mount(fixture);
  const first = fixture.firstElementChild;
  expect(fixture.innerHTML).toBe("<span>1</span><span>2</span>");
  parent.rows.set([
    { id: "b", n: 2 },
    { id: "a", n: 11 },
  ]);
  await nextTick();
  expect(fixture.innerHTML).toBe("<span>2</span><span>11</span>");
  expect(fixture.lastElementChild).toBe(first);
  app.destroy();
});

test("dynamic classes capture spreads and slot attributes only when creating an instance", async () => {
  const snapshot = vi.fn((n: number) => ({ initial: n }));
  class First {
    static template = xml`<i><t t-out="this.props.initial"/>/<t t-out="this.props.slots.default.initial"/>/<t t-call-slot="default"/></i>`;
    props = useProps();
  }
  class Second extends First {}
  class Parent {
    static template = xml`
      <t t-component="this.current()" t-props="this.snapshot(this.n())">
        <t t-set-slot="default" initial="this.n()"><t t-out="this.n()"/></t>
      </t>`;
    snapshot = snapshot;
    current = signal<typeof First | null>(null);
    n = signal(1);
  }
  const app = new App();
  const parent = await app.createRoot(Parent).mount(fixture);
  expect(snapshot).not.toHaveBeenCalled();
  parent.current.set(First);
  await nextTick();
  const first = fixture.firstElementChild;
  expect(fixture.textContent).toBe("1/1/1");
  parent.n.set(2);
  await nextTick();
  expect(fixture.firstElementChild).toBe(first);
  expect(fixture.textContent).toBe("1/1/2");
  expect(snapshot).toHaveBeenCalledTimes(1);
  parent.current.set(Second);
  await nextTick();
  expect(fixture.firstElementChild).not.toBe(first);
  expect(fixture.textContent).toBe("2/2/2");
  expect(snapshot).toHaveBeenCalledTimes(2);
  app.destroy();
});

test("t-call captures arguments, including readers that close over reactive t-set locals", async () => {
  const body = xml`<t t-out="n"/>/<t t-out="read()"/>`;
  class Root {
    static template = xml`
      <t t-set="n" t-value="this.count() * 2"/>
      <t t-call="${body}" n="n" read="() => n"/>`;
    count = signal(1);
  }
  const app = new App();
  const root = await app.createRoot(Root).mount(fixture);
  expect(fixture.textContent).toBe("2/2");
  root.count.set(2);
  await nextTick();
  expect(fixture.textContent).toBe("2/4");
  app.destroy();
});

test("an eager pending argument fails before setup, even inside Loading", async () => {
  const setup = vi.fn();
  class Child {
    static template = xml``;
    setup = setup;
  }
  class Root {
    static components = { Child, Loading };
    static template = xml`<Loading><Child value="this.data()"/></Loading>`;
    data = computed(() => new Promise<string>(() => {}));
  }
  const app = new App();
  await expect(app.createRoot(Root).mount(fixture)).rejects.toThrow(
    "Cannot read a pending computed outside a tracked computation"
  );
  expect(setup).not.toHaveBeenCalled();
  app.destroy();
});
