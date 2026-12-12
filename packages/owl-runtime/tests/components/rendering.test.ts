import {
  App,
  computed,
  mount,
  onError,
  OwlError,
  proxy,
  signal,
  t,
  useProps,
  xml,
} from "../../src";
import {
  makeTestFixture,
  nextMicroTick,
  nextTick,
  snapshotEverything,
  steps,
  useLogLifecycle,
} from "../helpers";

let fixture: HTMLElement;

snapshotEverything();

beforeEach(() => {
  fixture = makeTestFixture();
});

describe("rendering semantics", () => {
  test("can render a parent without rendering child", async () => {
    class Child {
      static template = xml`child`;
      setup() {
        useLogLifecycle();
      }
    }

    class Parent {
      static template = xml`
        <t t-out="this.state.value"/>
        <Child/>
      `;
      static components = { Child };

      state = proxy({ value: "A" });
      setup() {
        useLogLifecycle();
      }
    }

    const parent = await mount(Parent, fixture);

    expect(fixture.innerHTML).toBe("Achild");
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Parent:setup",
        "Child:setup",
        "Child:mounted",
        "Parent:mounted",
      ]
    `);

    parent.state.value = "B";
    await nextTick();
    expect(fixture.innerHTML).toBe("Bchild");
    expect(steps.splice(0)).toEqual([]);
  });

  test("explicit invalidation refreshes a nonreactive source without rebuilding the subtree", async () => {
    let external = 3;
    const source = computed(() => external);
    const setup = vi.fn();
    class Child {
      static template = xml`<b t-out="this.source()"/>`;
      source = source;
      setup() {
        setup();
      }
    }
    class Parent {
      static components = { Child };
      static template = xml`<t t-out="this.label()"/><Child/>`;
      label = signal("A");
    }
    const root = await mount(Parent, fixture);
    const child = fixture.querySelector("b");
    expect(fixture.textContent).toBe("A3");
    external = 4;
    root.label.set("B");
    await nextMicroTick();
    expect(fixture.textContent).toBe("B3");
    signal.trigger(source);
    root.label.set("C");
    await nextMicroTick();
    expect(fixture.textContent).toBe("C4");
    expect(fixture.querySelector("b")).toBe(child);
    expect(setup).toHaveBeenCalledTimes(1);
  });

  test("props preserve a passed proxy", async () => {
    class Child {
      static template = xml`<t t-out="this.props.a.b"/>`;
      props = useProps();
      setup() {
        useLogLifecycle();
      }
    }

    class Parent {
      static template = xml`
        <Child a="this.state"/>
      `;
      static components = { Child };

      state = proxy({ b: 1 });
      setup() {
        useLogLifecycle();
      }
    }

    const parent = await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("1");
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Parent:setup",
        "Child:setup",
        "Child:mounted",
        "Parent:mounted",
      ]
    `);

    parent.state.b = 3;
    await nextTick();
    expect(fixture.innerHTML).toBe("3");
    expect(steps.splice(0)).toEqual([]);
  });

  test("props preserve a passed proxy (nested prop)", async () => {
    class Child {
      static template = xml`<t t-out="this.props.a.b.c"/>`;
      props = useProps();

      setup() {
        useLogLifecycle();
      }
    }

    class Parent {
      static template = xml`
        <Child a="this.state"/>
      `;
      static components = { Child };

      state = proxy({ b: { c: 1 } });

      setup() {
        useLogLifecycle();
      }
    }

    const parent = await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("1");
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Parent:setup",
        "Child:setup",
        "Child:mounted",
        "Parent:mounted",
      ]
    `);

    parent.state.b.c = 3; // parent is now subscribed to 'b' key
    await nextTick();
    expect(fixture.innerHTML).toBe("3");
    expect(steps.splice(0)).toEqual([]);

    parent.state.b = { c: 444 }; // triggers a parent and a child render
    await nextTick();
    expect(fixture.innerHTML).toBe("444");
    expect(steps.splice(0)).toEqual([]);
  });

  test("a spread captures the keys present at construction", async () => {
    class Child {
      static template = xml`<t t-out="Object.keys(this.props).length"/>`;
      props = useProps();
    }

    class Parent {
      static template = xml`
        <Child t-props="this.state"/>
      `;
      static components = { Child };

      state: any = proxy({ b: 1 });
    }

    const parent = await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("1");
    parent.state.newkey = 3;
    await nextTick();
    expect(fixture.innerHTML).toBe("1");
  });
});

test("children, default props and renderings", async () => {
  class Child {
    static template = xml`child<t t-out="this.props.value"/>`;
    props = useProps({
      value: t.number().optional(() => 1),
    });
    setup() {
      useLogLifecycle();
    }
  }

  class Parent {
    static template = xml`
      <t t-out="this.state.value"/>
      <Child />
    `;
    static components = { Child };

    state = proxy({ value: "A" });
    setup() {
      useLogLifecycle();
    }
  }

  const parent = await mount(Parent, fixture);

  expect(fixture.innerHTML).toBe("Achild1");
  expect(steps.splice(0)).toMatchInlineSnapshot(`
    [
      "Parent:setup",
      "Child:setup",
      "Child:mounted",
      "Parent:mounted",
    ]
  `);

  parent.state.value = "B";
  await nextTick();
  expect(fixture.innerHTML).toBe("Bchild1");
  expect(steps.splice(0)).toEqual([]);
});

describe("render loop detection", () => {
  test("a child can change its own input during setup without being recreated", async () => {
    const setup = vi.fn();
    class Child {
      static template = xml`<t t-out="this.props.value()"/>`;
      props = useProps();
      setup() {
        setup();
        this.props.inc();
      }
    }
    class Root {
      static components = { Child };
      static template = xml`<Child value="this.value" inc="this.inc"/>`;
      value = signal(1);
      inc = () => this.value.set(this.value() + 1);
    }
    await mount(Root, fixture);
    expect(fixture.textContent).toBe("2");
    expect(setup).toHaveBeenCalledTimes(1);
  });

  test("an unbounded binding fails mount with a clear component error", async () => {
    class Root {
      static template = xml`<t t-out="this.read()"/>`;
      n = signal(0);
      read() {
        const n = this.n();
        if (n > 200) throw new Error("loop guard did not fire");
        this.n.set(n + 1);
        return n;
      }
    }
    await expect(mount(Root, fixture)).rejects.toThrow(/render loop.*Root/);
    expect(fixture.innerHTML).toBe("");
  });

  test("a boundary can handle a loop and the binding can recover on the next update", async () => {
    const caught = vi.fn();
    class Root {
      static template = xml`<b t-out="this.read()"/><i t-out="this.label()"/>`;
      active = signal(false);
      label = signal("before");
      n = signal(0);
      read() {
        const n = this.n();
        if (this.active() && n < 200) this.n.set(n + 1);
        return n;
      }
      setup() {
        onError((error) => {
          caught(error);
          if (caught.mock.calls.length === 1) this.n.set(-1);
        });
      }
    }
    const app = new App();
    const root = await app.createRoot(Root).mount(fixture);
    root.active.set(true);
    root.label.set("after");
    await nextMicroTick();
    expect(caught).toHaveBeenCalledExactlyOnceWith(expect.any(OwlError));
    expect(fixture.querySelector("i")!.textContent).toBe("after");
    root.active.set(false);
    root.n.set(42);
    await nextMicroTick();
    expect(fixture.querySelector("b")!.textContent).toBe("42");
    app.destroy();
  });

  test("many separate flushes work without an animation frame", async () => {
    class Root {
      static template = xml`<t t-out="this.n()"/>`;
      n = signal(0);
    }
    const root = await mount(Root, fixture);
    for (let i = 1; i <= 150; i++) {
      root.n.set(i);
      await nextMicroTick();
      expect(fixture.textContent).toBe(String(i));
    }
  });
});
