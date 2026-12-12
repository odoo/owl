import { Component, mount, OwlError, proxy, signal, t, useProps, xml } from "../../src";
import { Fiber } from "../../src/rendering/fibers";
import {
  getConsoleOutput,
  makeTestFixture,
  nextMicroTick,
  nextTick,
  render,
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
    class Child extends Component {
      static template = xml`child`;
      setup() {
        useLogLifecycle();
      }
    }

    class Parent extends Component {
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
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Parent:willPatch",
        "Parent:patched",
      ]
    `);
  });

  test("can force a render to update sub tree", async () => {
    let childN = 0;
    let parentN = 0;
    class Child extends Component {
      static template = xml`<t t-set="noop" t-value="this.notify()"/>child`;
      notify() {
        childN++;
      }
    }

    class Parent extends Component {
      static template = xml`
        <t t-out="this.state.value"/>
        <Child/>
        <t t-set="noop" t-value="this.notify()"/>
      `;
      static components = { Child };

      state = { value: "A" };
      notify() {
        parentN++;
      }
    }

    const parent = await mount(Parent, fixture);

    expect(fixture.innerHTML).toBe("Achild");
    expect(parentN).toBe(1);
    expect(childN).toBe(1);

    parent.state.value = "B";
    render(parent, true);
    await nextTick();
    expect(fixture.innerHTML).toBe("Bchild");
    expect(parentN).toBe(2);
    expect(childN).toBe(2);
  });

  test("render with deep=true followed by render with deep=false work as expected", async () => {
    class Child extends Component {
      static template = xml`child<t t-out="this.state.getValue()"/>`;
      state = state;
      setup() {
        useLogLifecycle();
      }
    }

    class Parent extends Component {
      static template = xml`parent<t t-out="this.state.value"/><Child/>`;
      static components = { Child };

      state = proxy({ value: "A" });

      setup() {
        useLogLifecycle();
      }
    }
    let value = 3;
    const state = {
      getValue() {
        return value;
      },
    };

    const parent = await mount(Parent, fixture);

    expect(fixture.innerHTML).toBe("parentAchild3");
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Parent:setup",
        "Child:setup",
        "Child:mounted",
        "Parent:mounted",
      ]
    `);

    value = 4;
    render(parent, true);

    // wait for child to be rendered, but dom not yet patched
    await nextMicroTick();
    await nextMicroTick();
    await nextMicroTick();
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
      ]
    `);

    parent.state.value = "B";

    await nextTick();

    expect(fixture.innerHTML).toBe("parentBchild4");
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Parent:willPatch",
        "Child:willPatch",
        "Child:patched",
        "Parent:patched",
      ]
    `);
  });

  test("props are proxy", async () => {
    class Child extends Component {
      static template = xml`<t t-out="this.props.a.b"/>`;
      props = useProps();
      setup() {
        useLogLifecycle();
      }
    }

    class Parent extends Component {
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
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Child:willPatch",
        "Child:patched",
      ]
    `);
  });

  test("props are proxy (nested prop)", async () => {
    class Child extends Component {
      static template = xml`<t t-out="this.props.a.b.c"/>`;
      props = useProps();

      setup() {
        useLogLifecycle();
      }
    }

    class Parent extends Component {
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
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Child:willPatch",
        "Child:patched",
      ]
    `);

    parent.state.b = { c: 444 }; // triggers a parent and a child render
    await nextTick();
    expect(fixture.innerHTML).toBe("444");
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Child:willPatch",
        "Child:patched",
      ]
    `);
  });

  test("works as expected for dynamic number of props", async () => {
    class Child extends Component {
      static template = xml`<t t-out="Object.keys(this.props).length"/>`;
      props = useProps();
    }

    class Parent extends Component {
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
    expect(fixture.innerHTML).toBe("2");
  });
});

test("children, default props and renderings", async () => {
  class Child extends Component {
    static template = xml`child`;
    props = useProps({
      value: { optional: true, defaultValue: 1 },
    });
    setup() {
      useLogLifecycle();
    }
  }

  class Parent extends Component {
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
  expect(steps.splice(0)).toMatchInlineSnapshot(`
    [
      "Parent:willPatch",
      "Parent:patched",
    ]
  `);
});

describe("render loop detection", () => {
  // a low limit keeps the tests below fast
  const maxRenderIterations = Fiber.maxRenderIterations;
  beforeEach(() => {
    Fiber.maxRenderIterations = 5;
  });
  afterEach(() => {
    Fiber.maxRenderIterations = maxRenderIterations;
  });

  test("throws a clear error instead of freezing on a render loop (#1968)", async () => {
    class Child extends Component {
      static template = xml`<t t-out="this.props.value"/>`;
      props = useProps({ value: t.number(), inc: t.function() });
      setup() {
        // Updating parent state during setup retriggers the parent render, which
        // recreates this child, whose setup runs again: an infinite render loop.
        this.props.inc();
      }
    }
    class Root extends Component {
      static components = { Child };
      static template = xml`<Child value="this.value()" inc="this.inc"/>`;
      value = signal(1);
      // arrow so it stays bound to the Root instance when called from the child
      inc = () => this.value.set(this.value() + 1);
    }

    let error: any;
    // Before the fix this never resolves (the tab freezes); now it rejects.
    await mount(Root, fixture, { test: true }).catch((e) => (error = e));

    expect(error).toBeInstanceOf(OwlError);
    expect(error.message).toMatch(/render loop/);
    expect(error.message).toContain("Root");
    expect(getConsoleOutput()).toEqual([]);
  });

  test("updates from separate tasks while commits are on hold are not a render loop (#2062)", async () => {
    // In a hidden tab, rAF does not run but timers do: each timer update
    // recycles the same uncommitted fiber, possibly more times than the limit
    // before the tab is visible again. Those updates are spread over separate
    // tasks, so this is not a render loop.
    const n = signal(0);
    class Root extends Component {
      static template = xml`<t t-out="this.n()"/>`;
      n = n;
    }
    const comp: any = await mount(Root, fixture, { test: true });
    const scheduler = comp.__owl__.app.scheduler;
    const requestAnimationFrame = scheduler.requestAnimationFrame;
    let frame: any = null;
    scheduler.requestAnimationFrame = (cb: any) => {
      frame = cb;
      return 1;
    };

    const updates = Fiber.maxRenderIterations + 5;
    for (let i = 1; i <= updates; i++) {
      n.set(i);
      await new Promise((resolve) => setTimeout(resolve));
    }
    expect(fixture.innerHTML).toBe("0");

    // tab visible again
    scheduler.requestAnimationFrame = requestAnimationFrame;
    frame();
    expect(fixture.innerHTML).toBe(String(updates));
    expect(getConsoleOutput()).toEqual([]);
  });
});
