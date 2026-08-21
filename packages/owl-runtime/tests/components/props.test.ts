import {
  App,
  Component,
  computed,
  effect,
  mount,
  onError,
  onMounted,
  onPatched,
  onWillStart,
  onWillUpdateProps,
  Portal,
  proxy,
  signal,
  Suspense,
  types as t,
  useEffect,
  useImmediateEffect,
  useProps,
  xml,
} from "../../src";
import {
  getConsoleOutput,
  makeTestFixture,
  nextAppError,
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

describe("basics", () => {
  test("explicit object prop", async () => {
    class Child extends Component {
      static template = xml`<span><t t-out="this.state.someval"/></span>`;
      props = useProps();
      state: any;
      setup() {
        this.state = proxy({ someval: this.props.value });
      }
    }

    class Parent extends Component {
      static template = xml`<div><Child value="this.state.val"/></div>`;
      static components = { Child };
      state = proxy({ val: 42 });
    }

    await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div><span>42</span></div>");
  });

  test("prop names can contain -", async () => {
    class Child extends Component {
      static template = xml`<div><t t-out="this.props['prop-name']"/></div>`;
      props = useProps();
    }

    class Parent extends Component {
      static template = xml`<Child prop-name="7"/>`;
      static components = { Child };
    }

    await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div>7</div>");
  });

  test("accept ES6-like syntax for props (with getters)", async () => {
    class Child extends Component {
      static template = xml`<span><t t-out="this.props.greetings"/></span>`;
      props = useProps();
    }

    class Parent extends Component {
      static template = xml`<div><Child greetings="this.greetings"/></div>`;
      static components = { Child };
      get greetings() {
        const name = "aaron";
        return `hello ${name}`;
      }
    }
    await mount(Parent, fixture);

    expect(fixture.innerHTML).toBe("<div><span>hello aaron</span></div>");
  });

  test("t-set works ", async () => {
    class Child extends Component {
      static template = xml`<span><t t-out="this.props.val"/></span>`;
      props = useProps();
    }

    class Parent extends Component {
      static template = xml`
            <div>
                <t t-set="val" t-value="42"/>
                <Child val="val"/>
            </div>`;
      static components = { Child };
    }
    await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div><span>42</span></div>");
  });

  test("t-set with a body expression can be used as textual prop", async () => {
    class Child extends Component {
      static template = xml`<span t-out="this.props.val"/>`;
      props = useProps();
    }
    class Parent extends Component {
      static components = { Child };
      static template = xml`
        <div>
          <t t-set="abc">42</t>
          <Child val="abc"/>
        </div>`;
    }

    await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div><span>42</span></div>");
  });

  test("t-set with a body expression can be passed in props, and then t-out", async () => {
    class Child extends Component {
      static template = xml`
        <span>
          <t t-out="this.props.val"/>
        </span>`;
      props = useProps();
    }
    class Parent extends Component {
      static components = { Child };
      static template = xml`
        <div>
          <t t-set="abc"><p>43</p></t>
          <Child val="abc"/>
        </div>`;
    }

    await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div><span><p>43</p></span></div>");
  });

  test("arrow functions as prop correctly capture their scope", async () => {
    class Child extends Component {
      static template = xml`<button t-on-click="this.props.onClick"/>`;
      props = useProps();
    }

    let onClickArgs: [number, MouseEvent] | null = null;
    class Parent extends Component {
      static template = xml`
        <t t-foreach="this.items" t-as="item" t-key="item.val">
          <Child onClick="(ev) => this.onClick(item.val, ev)"/>
        </t>
      `;
      static components = { Child };
      items = [{ val: 1 }, { val: 2 }, { val: 3 }, { val: 4 }];
      onClick(n: number, ev: MouseEvent) {
        onClickArgs = [n, ev];
      }
    }
    await mount(Parent, fixture);
    expect(onClickArgs).toBeNull();
    (<HTMLElement>fixture.querySelector("button")).click();
    expect(onClickArgs![0]).toBe(1);
    expect(onClickArgs![1]).toBeInstanceOf(MouseEvent);
  });

  test("arrow function props do not leak synthetic keys into useProps()", async () => {
    let childProps: any;
    class Child extends Component {
      static template = xml`<span><t t-out="this.props.onClick"/></span>`;
      props = useProps();
      setup() {
        childProps = this.props;
      }
    }

    class Parent extends Component {
      static template = xml`
        <t t-foreach="this.items" t-as="item" t-key="item.val">
          <Child onClick="(ev) => this.onClick(item.val, ev)"/>
        </t>
      `;
      static components = { Child };
      items = [{ val: 1 }];
      onClick() {}
    }
    await mount(Parent, fixture);
    expect(Object.keys(childProps)).toEqual(["onClick"]);
  });

  test("support prop names that aren't valid bare object property names", async () => {
    expect.assertions(3);
    class Child extends Component {
      static template = xml`<button t-on-click="this.props.onClick"/>`;
      props = useProps();
      setup() {
        expect(this.props["some-dashed-prop"]).toBe(5);
      }
    }

    class Parent extends Component {
      static template = xml`<Child some-dashed-prop="5"/>`;
      static components = { Child };
    }
    await mount(Parent, fixture);
  });

  test("template string in prop", async () => {
    expect.assertions(3);
    class Child extends Component {
      static template = xml``;
      props = useProps();
      setup() {
        expect(this.props.propName).toBe("123");
      }
    }

    class Parent extends Component {
      static template = xml({ raw: ['<Child propName="`1${this.someVal}3`"/>'] });
      static components = { Child };
      someVal = 2;
    }
    await mount(Parent, fixture);
  });
});

test("can bind function prop with bind suffix", async () => {
  class Child extends Component {
    static template = xml`child`;
    props = useProps();
    setup() {
      this.props.doSomething(123);
    }
  }

  let boundedThing: any = null;

  class Parent extends Component {
    static template = xml`<Child doSomething.bind="this.doSomething"/>`;
    static components = { Child };

    doSomething(val: number) {
      expect(val).toBe(123);
      boundedThing = this;
    }
  }

  const parent = await mount(Parent, fixture);
  expect(boundedThing).toBe(parent);
  expect(fixture.innerHTML).toBe("child");
});

test("do not crash when binding anonymous function prop with bind suffix", async () => {
  class Child extends Component {
    static template = xml`child`;
    props = useProps();
    setup() {
      this.props.doSomething(123);
    }
  }

  let boundedThing: any = null;

  class Parent extends Component {
    static template = xml`<Child doSomething.bind="(val) => this.doSomething(val)"/>`;
    static components = { Child };

    doSomething(val: number) {
      expect(val).toBe(123);
      boundedThing = this;
    }
  }

  const parent = await mount(Parent, fixture);
  expect(boundedThing).toBe(parent);
  expect(fixture.innerHTML).toBe("child");
});

test("bound functions is not referentially equal after update", async () => {
  let isEqual = false;
  class Child extends Component {
    static template = xml`<t t-out="this.props.val"/>`;
    props = useProps();
    setup() {
      onWillUpdateProps((nextProps: any) => {
        isEqual = nextProps.fn === this.props.fn;
      });
    }
  }

  class Parent extends Component {
    static template = xml`<Child val="this.state.val" fn.bind="this.someFunction"/>`;
    static components = { Child };
    state = proxy({ val: 1 });
    someFunction() {}
  }

  const parent = await mount(Parent, fixture);
  parent.state.val = 3;
  await nextTick();
  expect(fixture.innerHTML).toBe("3");
  expect(isEqual).toBe(false);
});

test("bound functions are considered 'alike'", async () => {
  class Child extends Component {
    static template = xml`child`;
    setup() {
      useLogLifecycle();
    }
  }

  class Parent extends Component {
    static template = xml`
      <t t-out="this.state.val"/>
      <Child fn.bind="this.someFunction"/>`;
    static components = { Child };
    state = proxy({ val: 1 });
    setup() {
      useLogLifecycle();
    }
    someFunction() {}
  }

  const parent = await mount(Parent, fixture);
  expect(fixture.innerHTML).toBe("1child");
  expect(steps.splice(0)).toMatchInlineSnapshot(`
    [
      "Parent:setup",
      "Parent:willStart",
      "Child:setup",
      "Child:willStart",
      "Child:mounted",
      "Parent:mounted",
    ]
  `);
  parent.state.val = 3;
  await nextTick();
  expect(steps.splice(0)).toMatchInlineSnapshot(`
    [
      "Parent:willPatch",
      "Parent:patched",
    ]
  `);
  expect(fixture.innerHTML).toBe("3child");
});

test("can use .translate suffix", async () => {
  class Child extends Component {
    static template = xml`<t t-out="this.props.message"/>`;
    props = useProps();
  }

  class Parent extends Component {
    static template = xml`<Child message.translate="some message"/>`;
    static components = { Child };
  }

  await mount(Parent, fixture);
  expect(fixture.innerHTML).toBe("some message");
});

test(".translate props are translated", async () => {
  class Child extends Component {
    static template = xml`<t t-out="this.props.message"/>`;
    props = useProps();
  }

  class Parent extends Component {
    static template = xml`<Child message.translate="some message"/>`;
    static components = { Child };
  }

  await mount(Parent, fixture, { translateFn: () => "translated message" });
  expect(fixture.innerHTML).toBe("translated message");
});

test("throw if prop uses an unknown suffix", async () => {
  class Child extends Component {
    static template = xml`<t t-out="this.props.val"/>`;
    props = useProps();
  }

  class Parent extends Component {
    static template = xml`<Child val.somesuffix="this.state.val"/>`;
    static components = { Child };
  }

  await expect(async () => {
    await mount(Parent, fixture);
  }).rejects.toThrow("Invalid prop suffix: somesuffix");
});

test(".alike suffix in a simple case", async () => {
  class Child extends Component {
    static template = xml`<t t-out="this.props.fn()"/>`;
    props = useProps();
    setup() {
      useLogLifecycle();
    }
  }

  class Parent extends Component {
    static template = xml`
      <t t-out="this.state.counter"/>
      <Child fn.alike="() => 1"/>`;
    static components = { Child };
    state = proxy({ counter: 0 });
    setup() {
      useLogLifecycle();
    }
  }

  const parent = await mount(Parent, fixture);
  expect(steps.splice(0)).toMatchInlineSnapshot(`
    [
      "Parent:setup",
      "Parent:willStart",
      "Child:setup",
      "Child:willStart",
      "Child:mounted",
      "Parent:mounted",
    ]
  `);

  expect(fixture.innerHTML).toBe("01");
  parent.state.counter++;
  await nextTick();
  expect(fixture.innerHTML).toBe("11");
  expect(steps.splice(0)).toMatchInlineSnapshot(`
    [
      "Parent:willPatch",
      "Parent:patched",
    ]
  `);
});

test(".alike suffix in a list", async () => {
  class Todo extends Component {
    static template = xml`
      <button t-on-click="this.props.toggle">
        <t t-out="this.props.todo.id"/><t t-if="this.props.todo.isChecked">V</t>
      </button>`;
    props = useProps();
    setup() {
      useLogLifecycle();
    }
  }

  class Parent extends Component {
    static template = xml`
      <t t-foreach="this.state.elems" t-as="elem" t-key="elem.id">
        <Todo todo="elem" toggle.alike="() => this.toggle(elem.id)"/>
      </t>`;
    static components = { Todo };
    state = proxy({
      elems: [
        { id: 1, isChecked: false },
        { id: 2, isChecked: true },
      ],
    });
    setup() {
      useLogLifecycle();
    }
    toggle(id: number) {
      const todo = this.state.elems.find((el) => el.id === id)!;
      todo.isChecked = !todo.isChecked;
    }
  }

  await mount(Parent, fixture);
  expect(steps.splice(0)).toMatchInlineSnapshot(`
    [
      "Parent:setup",
      "Parent:willStart",
      "Todo:setup",
      "Todo:willStart",
      "Todo:setup",
      "Todo:willStart",
      "Todo:mounted",
      "Todo:mounted",
      "Parent:mounted",
    ]
  `);

  expect(fixture.innerHTML).toBe("<button>1</button><button>2V</button>");
  fixture.querySelector("button")?.click();
  await nextTick();
  expect(fixture.innerHTML).toBe("<button>1V</button><button>2V</button>");
  expect(steps.splice(0)).toMatchInlineSnapshot(`
    [
      "Todo:willPatch",
      "Todo:patched",
    ]
  `);
});

test("arrow function props auto-skip re-render when captured variables don't change", async () => {
  class Child extends Component {
    static template = xml`<t t-out="this.props.fn()"/>`;
    props = useProps();
    setup() {
      useLogLifecycle();
    }
  }

  class Parent extends Component {
    static template = xml`
      <t t-out="this.state.counter"/>
      <Child fn="() => 1"/>`;
    static components = { Child };
    state = proxy({ counter: 0 });
    setup() {
      useLogLifecycle();
    }
  }

  const parent = await mount(Parent, fixture);
  expect(steps.splice(0)).toMatchInlineSnapshot(`
    [
      "Parent:setup",
      "Parent:willStart",
      "Child:setup",
      "Child:willStart",
      "Child:mounted",
      "Parent:mounted",
    ]
  `);

  expect(fixture.innerHTML).toBe("01");
  parent.state.counter++;
  await nextTick();
  expect(fixture.innerHTML).toBe("11");
  expect(steps.splice(0)).toMatchInlineSnapshot(`
    [
      "Parent:willPatch",
      "Parent:patched",
    ]
  `);
});

test("arrow function props re-render when captured variable changes", async () => {
  class Todo extends Component {
    static template = xml`
      <button t-on-click="this.props.toggle">
        <t t-out="this.props.todo.id"/><t t-if="this.props.todo.isChecked">V</t>
      </button>`;
    props = useProps();
    setup() {
      useLogLifecycle();
    }
  }

  class Parent extends Component {
    static template = xml`
      <t t-foreach="this.state.elems" t-as="elem" t-key="elem.id">
        <Todo todo="elem" toggle="() => this.toggle(elem.id)"/>
      </t>`;
    static components = { Todo };
    state = proxy({
      elems: [
        { id: 1, isChecked: false },
        { id: 2, isChecked: true },
      ],
    });
    setup() {
      useLogLifecycle();
    }
    toggle(id: number) {
      const index = this.state.elems.findIndex((el) => el.id === id)!;
      const todo = this.state.elems[index];
      this.state.elems[index] = { ...todo, isChecked: !todo.isChecked };
    }
  }

  await mount(Parent, fixture);
  expect(steps.splice(0)).toMatchInlineSnapshot(`
    [
      "Parent:setup",
      "Parent:willStart",
      "Todo:setup",
      "Todo:willStart",
      "Todo:setup",
      "Todo:willStart",
      "Todo:mounted",
      "Todo:mounted",
      "Parent:mounted",
    ]
  `);

  expect(fixture.innerHTML).toBe("<button>1</button><button>2V</button>");
  fixture.querySelector("button")?.click();
  await nextTick();
  expect(fixture.innerHTML).toBe("<button>1V</button><button>2V</button>");
  // elem changed (replaced object), so the child with that elem re-renders
  expect(steps.splice(0)).toMatchInlineSnapshot(`
   [
     "Todo:willUpdateProps",
     "Parent:willPatch",
     "Todo:willPatch",
     "Todo:patched",
     "Parent:patched",
   ]
  `);
});

test("schema defaults and signal-driven props", async () => {
  class Child extends Component {
    static template = xml`<t t-out="this.props.width"/> / <t t-out="this.props.height"/>`;
    props = useProps({
      width: t.number().optional(1),
      height: t.number().optional(1),
    });
  }

  const height = signal<number | undefined>(undefined);
  const width = signal<number | undefined>(123);

  class Parent extends Component {
    static template = xml`<Child height="this.height()" width="this.width()"/>`;
    static components = { Child };

    height = height;
    width = width;
  }

  await mount(Parent, fixture);
  expect(fixture.innerHTML).toBe("123 / 1");

  height.set(123);
  await nextTick();
  expect(fixture.innerHTML).toBe("123 / 123");

  width.set(undefined);
  await nextTick();
  expect(fixture.innerHTML).toBe("1 / 123");
});

test("default props don't cause spurious updates with t-props", async () => {
  // Regression test: when a parent re-renders with `t-props`, the child's
  // arePropsDifferent walks every key in node.props. If defaults were stored
  // there at the previous update, subsequent renders saw a ghost diff on the
  // default keys and re-ran the child every time.
  const updates: number[] = [];
  class Child extends Component {
    static template = xml`<t t-out="this.props.b"/>`;
    props = useProps({ a: t.string().optional("default value"), b: t.number() });
    setup() {
      onWillUpdateProps(() => {
        updates.push(this.props.b);
      });
    }
  }

  class Parent extends Component {
    static template = xml`
      <div t-on-click="this.increment">tick: <t t-out="this.v()"/></div>
      <Child t-props="this.makeProps()"/>
    `;
    static components = { Child };
    v = signal(0);
    b = signal(1);
    makeProps() {
      return { b: this.b() };
    }
    increment() {
      if (this.v() === 0) {
        this.b.set(2);
      }
      this.v.set(this.v() + 1);
    }
  }

  await mount(Parent, fixture);

  // First click: b changes 1 -> 2 → child should update once.
  fixture.querySelector("div")!.click();
  await nextTick();
  expect(updates).toEqual([1]);

  // Subsequent clicks: only v changes; b is stable, child must NOT update.
  fixture.querySelector("div")!.click();
  await nextTick();
  expect(updates).toEqual([1]);

  fixture.querySelector("div")!.click();
  await nextTick();
  expect(updates).toEqual([1]);
});

test(".signal suffix promotes a plain value to a signal", async () => {
  class Child extends Component {
    static template = xml`<t t-out="this.props.count()"/>`;
    props = useProps({ count: t.signal(t.number()) });
  }

  class Parent extends Component {
    static template = xml`<Child count.signal="this.state.val"/>`;
    static components = { Child };
    state = proxy({ val: 7 });
  }

  await mount(Parent, fixture, { test: true });
  expect(fixture.innerHTML).toBe("7");
});

test(".signal suffix: child re-reads updated value when parent state changes", async () => {
  class Child extends Component {
    static template = xml`<t t-out="this.props.count()"/>`;
    props = useProps({ count: t.signal(t.number()) });
  }

  class Parent extends Component {
    static template = xml`<Child count.signal="this.state.val"/>`;
    static components = { Child };
    state = proxy({ val: 1 });
  }

  const parent = await mount(Parent, fixture);
  expect(fixture.innerHTML).toBe("1");

  parent.state.val = 42;
  await nextTick();
  expect(fixture.innerHTML).toBe("42");
});

test(".signal suffix: signal reference is stable across updates", async () => {
  let sameRef: boolean | null = null;
  class Child extends Component {
    static template = xml`<t t-out="this.props.count()"/><t t-out="this.props.tick"/>`;
    props = useProps();
    setup() {
      onWillUpdateProps((nextProps: any) => {
        sameRef = nextProps.count === this.props.count;
      });
    }
  }

  class Parent extends Component {
    static template = xml`<Child count.signal="this.state.val" tick="this.state.tick"/>`;
    static components = { Child };
    state = proxy({ val: 1, tick: 0 });
  }

  const parent = await mount(Parent, fixture);
  parent.state.val = 2;
  parent.state.tick = 1;
  await nextTick();
  expect(sameRef).toBe(true);
  expect(fixture.innerHTML).toBe("21");
});

test(".signal suffix: effects in child react to parent value changes", async () => {
  const observed: number[] = [];
  class Child extends Component {
    static template = xml`<t t-out="this.props.count()"/>`;
    props = useProps({ count: t.signal(t.number()) });
    setup() {
      effect(() => {
        observed.push(this.props.count());
      });
    }
  }

  class Parent extends Component {
    static template = xml`<Child count.signal="this.state.val"/>`;
    static components = { Child };
    state = proxy({ val: 10 });
  }

  const parent = await mount(Parent, fixture);
  expect(observed).toEqual([10]);

  parent.state.val = 20;
  await nextTick();
  expect(observed).toEqual([10, 20]);

  parent.state.val = 20;
  await nextTick();
  expect(observed).toEqual([10, 20]);
});

test(".signal suffix works in a t-foreach loop", async () => {
  class Item extends Component {
    static template = xml`<span><t t-out="this.props.value()"/></span>`;
    props = useProps({ value: t.signal(t.number()) });
  }

  class Parent extends Component {
    static template = xml`
      <t t-foreach="this.state.items" t-as="item" t-key="item.id">
        <Item value.signal="item.n"/>
      </t>`;
    static components = { Item };
    state = proxy({
      items: [
        { id: "a", n: 1 },
        { id: "b", n: 2 },
      ],
    });
  }

  const parent = await mount(Parent, fixture);
  expect(fixture.innerHTML).toBe("<span>1</span><span>2</span>");

  parent.state.items[0].n = 11;
  await nextTick();
  expect(fixture.innerHTML).toBe("<span>11</span><span>2</span>");
});

test(".signal suffix accepts a signal-typed prop without validation error", async () => {
  class Child extends Component {
    static template = xml`<t t-out="this.props.count()"/>`;
    props = useProps({ count: t.signal(t.number()) });
  }

  class Parent extends Component {
    static template = xml`<Child count.signal="this.state.val"/>`;
    static components = { Child };
    state = proxy({ val: 3 });
  }

  let error: any;
  try {
    await mount(Parent, fixture, { test: true });
  } catch (e) {
    error = e;
  }
  expect(error).toBeUndefined();
  expect(fixture.innerHTML).toBe("3");
});

test(".signal suffix: child receives a read-only reactive value", async () => {
  let childSet: any = null;
  class Child extends Component {
    static template = xml`<t t-out="this.props.count()"/>`;
    props = useProps({ count: t.signal(t.number()) });
    setup() {
      childSet = (this.props.count as any).set;
    }
  }

  class Parent extends Component {
    static template = xml`<Child count.signal="this.state.val"/>`;
    static components = { Child };
    state = proxy({ val: 3 });
  }

  await mount(Parent, fixture);
  expect(childSet).toBeUndefined();
  expect(fixture.innerHTML).toBe("3");
});

test(".signal suffix: a site in a t-call sub-template keeps its own value", async () => {
  class Child extends Component {
    static template = xml`<i><t t-out="this.props.v()"/></i>`;
    props = useProps({ v: t.signal(t.string()) });
  }
  const sub = xml`<Child v.signal="this.state.b"/>`;
  class Parent extends Component {
    static template = xml`<div><Child v.signal="this.state.a"/><t t-call="${sub}"/></div>`;
    static components = { Child };
    state = proxy({ a: "A", b: "B" });
  }

  await mount(Parent, fixture);
  expect(fixture.innerHTML).toBe("<div><i>A</i><i>B</i></div>");
});

test(".signal suffix: a slot called per item keeps one value per item", async () => {
  class Item extends Component {
    static template = xml`<i><t t-out="this.props.v()"/></i>`;
    props = useProps({ v: t.signal(t.string()) });
  }
  class List extends Component {
    static template = xml`
      <t t-foreach="this.props.items" t-as="item" t-key="item">
        <t t-call-slot="default" item="item"/>
      </t>`;
    props = useProps();
  }
  class Parent extends Component {
    static template = xml`
      <List items="this.state.items">
        <t t-set-slot="default" t-slot-scope="scope"><Item v.signal="scope.item"/></t>
      </List>`;
    static components = { List, Item };
    state = proxy({ items: ["x", "y", "z"] });
  }

  await mount(Parent, fixture);
  expect(fixture.innerHTML).toBe("<i>x</i><i>y</i><i>z</i>");
});

test(".signal suffix: the default content of a slot keeps its own value", async () => {
  class Item extends Component {
    static template = xml`<i><t t-out="this.props.v()"/></i>`;
    props = useProps({ v: t.signal(t.string()) });
  }
  class Box extends Component {
    static template = xml`<t t-call-slot="default"><Item v.signal="this.props.fallback"/></t>`;
    static components = { Item };
    props = useProps();
  }
  class Middle extends Component {
    static template = xml`<Box fallback="this.props.b" slots="this.props.show ? this.props.slots : {}"/>`;
    static components = { Box };
    props = useProps();
  }
  class Parent extends Component {
    static template = xml`<Middle b="this.state.b" show="this.state.show"><Item v.signal="this.state.a"/></Middle>`;
    static components = { Middle, Item };
    state = proxy({ a: "A", b: "B", show: true });
  }

  const parent = await mount(Parent, fixture);
  expect(fixture.innerHTML).toBe("<i>A</i>");
  parent.state.show = false;
  await nextTick();
  expect(fixture.innerHTML).toBe("<i>B</i>");
});

async function withoutUnhandledRejection(run: () => Promise<void>) {
  const errors: any[] = [];
  const onRejection = (error: any) => errors.push(error);
  process.on("unhandledRejection", onRejection);
  try {
    await run();
  } finally {
    process.off("unhandledRejection", onRejection);
  }
  expect(errors).toEqual([]);
}

test(".signal suffix: no error in a child effect once a t-if guard of the parent turns false", async () => {
  class Child extends Component {
    static template = xml`<t t-out="this.props.n()"/>`;
    props = useProps({ n: t.signal(t.number()) });
    setup() {
      useEffect(() => {
        this.props.n();
      });
    }
  }

  class Parent extends Component {
    static template = xml`
      <t t-out="this.state.tick"/>|<t t-if="this.state.record"><Child n.signal="this.state.record.n"/></t>`;
    static components = { Child };
    state = proxy({ tick: 0, record: { n: 1 } as any });
  }

  await withoutUnhandledRejection(async () => {
    const parent = await mount(Parent, fixture);
    parent.state.record = null;
    await nextTick();
    expect(fixture.innerHTML).toBe("0|");

    parent.state.record = { n: 5 };
    await nextTick();
    expect(fixture.innerHTML).toBe("0|5");

    parent.state.tick = 1;
    parent.state.record = { n: 7 };
    await nextTick();
    expect(fixture.innerHTML).toBe("1|7");
  });
});

test(".signal suffix: no error on a first read in a child effect once a t-if guard turns false", async () => {
  const state = proxy({ open: false, record: { n: 1 } as any });
  const reads: any[] = [];
  class Child extends Component {
    static template = xml`<span/>`;
    props = useProps({ n: t.signal(t.number()) });
    setup() {
      useEffect(() => {
        if (state.open) {
          reads.push(this.props.n());
        }
      });
    }
  }

  class Parent extends Component {
    static template = xml`<div><t t-if="this.state.record"><Child n.signal="this.state.record.n"/></t></div>`;
    static components = { Child };
    state = state;
  }

  await withoutUnhandledRejection(async () => {
    await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div><span></span></div>");

    state.open = true;
    state.record = null;
    await nextTick();
    expect(fixture.innerHTML).toBe("<div></div>");
    expect(reads).toEqual([undefined]);
  });
});

test(".signal suffix: no error on a first read in a child effect while the child loads", async () => {
  const state = proxy({ open: false, record: null as any });
  const reads: any[] = [];
  class Child extends Component {
    static template = xml`<span/>`;
    props = useProps({ n: t.signal(t.number()) });
    setup() {
      onWillStart(() => new Promise(() => {}));
      useEffect(() => {
        if (state.open) {
          reads.push(this.props.n());
        }
      });
    }
  }

  class Parent extends Component {
    static template = xml`<div><t t-if="this.state.record"><Child n.signal="this.state.record.n"/></t></div>`;
    static components = { Child };
    state = state;
  }

  await withoutUnhandledRejection(async () => {
    await mount(Parent, fixture);
    state.record = { n: 1 };
    await nextTick();
    expect(fixture.innerHTML).toBe("<div></div>");

    state.open = true;
    state.record = null;
    await nextTick();
    await nextTick();
    expect(fixture.innerHTML).toBe("<div></div>");
    expect(reads).toEqual([undefined]);
  });
});

test(".signal suffix: no error on a first read in a child effect while the child loads under a t-if guard of an ancestor", async () => {
  const state = proxy({ open: false, record: null as any });
  const reads: any[] = [];
  class Child extends Component {
    static template = xml`<span/>`;
    props = useProps({ n: t.signal(t.number()) });
    setup() {
      onWillStart(() => new Promise(() => {}));
      useEffect(() => {
        if (state.open) {
          reads.push(this.props.n());
        }
      });
    }
  }

  class Parent extends Component {
    static template = xml`<Child n.signal="this.state.record.n"/>`;
    static components = { Child };
    state = state;
  }

  class GrandParent extends Component {
    static template = xml`<div><t t-if="this.state.record"><Parent/></t></div>`;
    static components = { Parent };
    state = state;
  }

  await withoutUnhandledRejection(async () => {
    await mount(GrandParent, fixture);
    state.record = { n: 1 };
    await nextTick();
    expect(fixture.innerHTML).toBe("<div></div>");

    state.open = true;
    state.record = null;
    await nextTick();
    await nextTick();
    expect(fixture.innerHTML).toBe("<div></div>");
    expect(reads).toEqual([undefined]);
  });
});

test(".signal suffix: no error in a child effect once a t-if guard above a Portal turns false", async () => {
  const target = document.createElement("div");
  document.body.appendChild(target);
  const state = proxy({ open: false, record: { n: 1 } as any });
  const reads: any[] = [];
  class Child extends Component {
    static template = xml`<span/>`;
    props = useProps({ n: t.signal(t.number()) });
    setup() {
      useEffect(() => {
        if (state.open) {
          reads.push(this.props.n());
        }
      });
    }
  }

  class Parent extends Component {
    static template = xml`
      <div><t t-if="this.state.record"><Portal target="this.target"><Child n.signal="this.state.record.n"/></Portal></t></div>`;
    static components = { Child, Portal };
    state = state;
    target = target;
  }

  await withoutUnhandledRejection(async () => {
    await mount(Parent, fixture);
    await nextTick();
    expect(target.innerHTML).toBe("<span></span>");

    state.open = true;
    state.record = null;
    await nextTick();
    await nextTick();
    expect(target.innerHTML).toBe("");
    expect(reads).toEqual([undefined]);
  });
  target.remove();
});

test(".signal suffix: no error on a first read in a child effect while the child loads under a t-if guard above a Portal", async () => {
  const target = document.createElement("div");
  document.body.appendChild(target);
  const state = proxy({ open: false, record: null as any });
  const reads: any[] = [];
  class Child extends Component {
    static template = xml`<span/>`;
    props = useProps({ n: t.signal(t.number()) });
    setup() {
      onWillStart(() => new Promise(() => {}));
      useEffect(() => {
        if (state.open) {
          reads.push(this.props.n());
        }
      });
    }
  }

  class Parent extends Component {
    static template = xml`
      <div><t t-if="this.state.record"><Portal target="this.target"><Child n.signal="this.state.record.n"/></Portal></t></div>`;
    static components = { Child, Portal };
    state = state;
    target = target;
  }

  await withoutUnhandledRejection(async () => {
    await mount(Parent, fixture);
    state.record = { n: 1 };
    await nextTick();
    await nextTick();
    expect(target.innerHTML).toBe("");

    state.open = true;
    state.record = null;
    await nextTick();
    await nextTick();
    expect(fixture.innerHTML).toBe("<div></div>");
    expect(reads).toEqual([undefined]);
  });
  target.remove();
});

test(".signal suffix: an error on the first render of the child is not hidden", async () => {
  class Child extends Component {
    static template = xml`<t t-out="this.props.n()"/>`;
    props = useProps({ n: t.signal(t.number()) });
  }

  class Parent extends Component {
    static template = xml`<Child n.signal="this.state.record.n"/>`;
    static components = { Child };
    state = proxy({ record: null as any });
  }

  await expect(mount(Parent, fixture)).rejects.toThrow(
    "Cannot read properties of null (reading 'n')"
  );
});

test(".signal suffix: an error on the first render of a child inside a Suspense is not hidden", async () => {
  let caught: any = null;
  class Child extends Component {
    static template = xml`<span t-out="this.props.n()"/>`;
    props = useProps({ n: t.signal(t.number()) });
  }

  class Parent extends Component {
    static template = xml`
      <div><Suspense><t t-set-slot="fallback">loading...</t><Child n.signal="this.state.record.missing.x"/></Suspense></div>`;
    static components = { Child, Suspense };
    state = proxy({ record: {} as any });
    setup() {
      onError((error) => {
        caught = error;
      });
    }
  }

  const app = new App();
  await app.createRoot(Parent).mount(fixture);
  await nextTick();
  await nextTick();
  expect(caught?.message).toBe("Cannot read properties of undefined (reading 'x')");
  app.destroy();
});

test(".signal suffix: an error on a first read in a child effect after prepare() is not hidden", async () => {
  const state = proxy({ open: false, record: {} as any });
  const reads: string[] = [];
  class Child extends Component {
    static template = xml`<span/>`;
    props = useProps({ n: t.signal(t.number()) });
    setup() {
      useEffect(() => {
        if (state.open) {
          try {
            reads.push(`read ${this.props.n()}`);
          } catch (error: any) {
            reads.push(error.message);
          }
        }
      });
    }
  }

  class Parent extends Component {
    static template = xml`<Child n.signal="this.state.record.missing.x"/>`;
    static components = { Child };
    state = state;
  }

  const app = new App();
  await app.createRoot(Parent).prepare();
  state.open = true;
  await nextTick();
  expect(reads).toEqual(["Cannot read properties of undefined (reading 'x')"]);
  app.destroy();
});

test(".signal suffix: no error in a child effect once a t-if guard of an ancestor turns false", async () => {
  const state = proxy({ record: { n: 1 } as any });
  class Child extends Component {
    static template = xml`<t t-out="this.props.n()"/>`;
    props = useProps({ n: t.signal(t.number()) });
    setup() {
      useEffect(() => {
        this.props.n();
      });
    }
  }

  class Parent extends Component {
    static template = xml`<Child n.signal="this.state.record.n"/>`;
    static components = { Child };
    state = state;
  }

  class GrandParent extends Component {
    static template = xml`<div><t t-if="this.state.record"><Parent/></t></div>`;
    static components = { Parent };
    state = state;
  }

  await withoutUnhandledRejection(async () => {
    await mount(GrandParent, fixture);
    expect(fixture.innerHTML).toBe("<div>1</div>");

    state.record = null;
    await nextTick();
    expect(fixture.innerHTML).toBe("<div></div>");

    state.record = { n: 3 };
    await nextTick();
    expect(fixture.innerHTML).toBe("<div>3</div>");
  });
});

test(".signal suffix: no error in a child effect for an item removed from a t-foreach", async () => {
  class Item extends Component {
    static template = xml`<t t-out="this.props.n()"/>`;
    props = useProps({ n: t.signal(t.number()) });
    setup() {
      useEffect(() => {
        this.props.n();
      });
    }
  }

  class Parent extends Component {
    static template = xml`
      <t t-foreach="this.state.ids" t-as="id" t-key="id"><Item n.signal="this.state.records[id].n"/></t>`;
    static components = { Item };
    state = proxy({ ids: [1, 2], records: { 1: { n: 10 }, 2: { n: 20 } } as any });
  }

  await withoutUnhandledRejection(async () => {
    const parent = await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("1020");

    parent.state.ids = [1];
    delete parent.state.records[2];
    await nextTick();
    expect(fixture.innerHTML).toBe("10");
  });
});

describe("reactive props (issue #1908)", () => {
  test("effect observing a prop reacts to both in-place mutation and value swap", async () => {
    const observed: number[] = [];
    class Test extends Component {
      static template = xml`<span t-out="this.props.o.val"/>`;
      props = useProps(["o"]);
      setup() {
        effect(() => observed.push(this.props.o.val));
      }
    }
    class Root extends Component {
      static template = xml`<div><Test o="this.obj()"/></div>`;
      static components = { Test };
      obj = signal(proxy({ val: 1 }));
    }

    const root = await mount(Root, fixture);
    expect(observed).toEqual([1]);
    expect(fixture.innerHTML).toBe("<div><span>1</span></div>");

    // mutate the captured proxy in place
    root.obj().val = 2;
    await nextTick();
    expect(observed).toEqual([1, 2]);
    expect(fixture.innerHTML).toBe("<div><span>2</span></div>");

    // swap the whole value (the case that used to update the template but not the effect)
    root.obj.set(proxy({ val: 3 }));
    await nextTick();
    expect(observed).toEqual([1, 2, 3]);
    expect(fixture.innerHTML).toBe("<div><span>3</span></div>");
  });

  test("a prop read only in an effect (not the template) still reacts to a value swap", async () => {
    const observed: number[] = [];
    class Test extends Component {
      static template = xml`<span>hi</span>`;
      props = useProps(["o"]);
      setup() {
        effect(() => observed.push(this.props.o.val));
      }
    }
    class Root extends Component {
      static template = xml`<div><Test o="this.obj()"/></div>`;
      static components = { Test };
      obj = signal(proxy({ val: 1 }));
    }

    const root = await mount(Root, fixture);
    expect(observed).toEqual([1]);

    root.obj().val = 2;
    await nextTick();
    expect(observed).toEqual([1, 2]);

    root.obj.set(proxy({ val: 3 }));
    await nextTick();
    expect(observed).toEqual([1, 2, 3]);
  });

  test("making props reactive does not introduce extra renders", async () => {
    let renderCount = 0;
    const observed: number[] = [];
    class Test extends Component {
      static template = xml`<span t-out="this.tick()"/>`;
      props = useProps(["o"]);
      setup() {
        effect(() => observed.push(this.props.o.val));
      }
      tick() {
        renderCount++;
        return this.props.o.val;
      }
    }
    class Root extends Component {
      static template = xml`<div><Test o="this.obj()"/></div>`;
      static components = { Test };
      obj = signal(proxy({ val: 1 }));
    }

    const root = await mount(Root, fixture);
    expect(renderCount).toBe(1);

    root.obj.set(proxy({ val: 2 }));
    await nextTick();
    expect(observed).toEqual([1, 2]);
    expect(renderCount).toBe(2);

    root.obj.set(proxy({ val: 3 }));
    await nextTick();
    expect(observed).toEqual([1, 2, 3]);
    expect(renderCount).toBe(3);
  });

  test("useProps() tracks new and deleted keys from t-props", async () => {
    class Child extends Component {
      static template = xml`<span><t t-out="this.label()"/></span>`;
      props = useProps();
      label() {
        return `${Object.keys(this.props).join(",")}:${this.props.a || ""}${this.props.b || ""}`;
      }
    }
    class Parent extends Component {
      static template = xml`<Child t-props="this.childProps()"/>`;
      static components = { Child };
      childProps = signal<Record<string, string>>({ a: "a" });
    }

    const parent = await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<span>a:a</span>");

    parent.childProps.set({ b: "b" });
    await nextTick();
    expect(fixture.innerHTML).toBe("<span>b:b</span>");
  });

  test("this.props still reflects the old value inside onWillUpdateProps", async () => {
    const seen: { next: number; current: number }[] = [];
    class Child extends Component {
      static template = xml`<span t-out="this.props.value"/>`;
      props = useProps(["value"]);
      setup() {
        onWillUpdateProps((nextProps) => {
          seen.push({ next: nextProps.value, current: this.props.value });
        });
      }
    }
    class Parent extends Component {
      static template = xml`<Child value="this.state.value"/>`;
      static components = { Child };
      state = proxy({ value: 1 });
    }

    const parent = await mount(Parent, fixture);
    parent.state.value = 2;
    await nextTick();
    expect(seen).toEqual([{ next: 2, current: 1 }]);
    expect(fixture.innerHTML).toBe("<span>2</span>");
  });
});

describe("signal props declared in the schema", () => {
  test("a received signal reads through and its content updates the child", async () => {
    const count = signal(1);
    class Child extends Component {
      static template = xml`<t t-out="this.props.count()"/>`;
      props = useProps({ count: t.signal(t.number()) });
    }
    class Parent extends Component {
      static template = xml`<Child count="this.count"/>`;
      static components = { Child };
      count = count;
    }

    await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("1");

    count.set(2);
    await nextTick();
    expect(fixture.innerHTML).toBe("2");
  });

  test("a read-only view follows signal.trigger on the same object", async () => {
    const record = { n: 1 };
    const current = signal(record);
    class Child extends Component {
      static template = xml`<t t-out="this.props.record().n"/>`;
      props = useProps({ record: t.signal(t.object({ n: t.number() })) });
    }
    class Parent extends Component {
      static template = xml`<Child record="this.current"/>`;
      static components = { Child };
      current = current;
    }

    await mount(Parent, fixture);
    record.n = 2;
    signal.trigger(current);
    await nextTick();
    expect(fixture.innerHTML).toBe("2");
  });

  test("read-only by default: set is hidden on a received writable signal", async () => {
    const count = signal(1);
    let exposed: any;
    class Child extends Component {
      static template = xml`<t t-out="this.props.count()"/>`;
      props = useProps({ count: t.signal(t.number()) });
      setup() {
        exposed = this.props.count;
      }
    }
    class Parent extends Component {
      static template = xml`<Child count="this.count"/>`;
      static components = { Child };
      count = count;
    }

    await mount(Parent, fixture);
    expect(typeof exposed).toBe("function");
    expect(exposed.set).toBeUndefined();
    expect(exposed()).toBe(1);
  });

  test("a received read-only computed is exposed as is", async () => {
    const count = signal(1);
    const view = computed(count);
    let exposed: any;
    class Child extends Component {
      static template = xml`<t t-out="this.props.count()"/>`;
      props = useProps({ count: t.signal(t.number()) });
      setup() {
        exposed = this.props.count;
      }
    }
    class Parent extends Component {
      static template = xml`<Child count="this.view"/>`;
      static components = { Child };
      view = view;
    }

    await mount(Parent, fixture);
    expect(exposed).toBe(view);
  });

  test("settable exposes the original signal and the child writes it", async () => {
    const count = signal(1);
    let exposed: any;
    class Child extends Component {
      static template = xml`<t t-out="this.props.count()"/>`;
      props = useProps({ count: t.signal(t.number(), { settable: true }) });
      setup() {
        exposed = this.props.count;
      }
    }
    class Parent extends Component {
      static template = xml`<Child count="this.count"/>`;
      static components = { Child };
      count = count;
    }

    await mount(Parent, fixture);
    expect(exposed).toBe(count);

    exposed.set(5);
    await nextTick();
    expect(count()).toBe(5);
    expect(fixture.innerHTML).toBe("5");
  });

  test("a plain value is promoted: the child reads a reactive value", async () => {
    const observed: number[] = [];
    class Child extends Component {
      static template = xml`<t t-out="this.props.count()"/>`;
      props = useProps({ count: t.signal(t.number()) });
      setup() {
        effect(() => observed.push(this.props.count()));
      }
    }
    class Parent extends Component {
      static template = xml`<Child count="this.state.val"/>`;
      static components = { Child };
      state = proxy({ val: 1 });
    }

    const parent = await mount(Parent, fixture, { test: true });
    expect(fixture.innerHTML).toBe("1");
    expect(observed).toEqual([1]);

    parent.state.val = 2;
    await nextTick();
    expect(fixture.innerHTML).toBe("2");
    expect(observed).toEqual([1, 2]);
  });

  test("a plain value of the wrong type is reported against the inner type", async () => {
    class Child extends Component {
      static template = xml`<t t-out="this.props.count()"/>`;
      props = useProps({ count: t.signal(t.number()) });
    }
    class Parent extends Component {
      static template = xml`<Child count="'a'"/>`;
      static components = { Child };
    }

    let error: any;
    try {
      await mount(Parent, fixture, { test: true });
    } catch (e) {
      error = e;
    }
    expect(error.message).toMatch("Invalid component props (Child)");
    expect(error.message).toMatch("value is not a number");
  });

  test("a plain default on a signal key passes the dev check", async () => {
    class Child extends Component {
      static template = xml`<t t-out="this.props.label()"/>`;
      props = useProps({ label: t.signal(t.string()).optional("x") });
    }
    class Parent extends Component {
      static template = xml`<Child/>`;
      static components = { Child };
    }

    await mount(Parent, fixture, { test: true });
    expect(fixture.innerHTML).toBe("x");
  });

  test("a promoted prop keeps the same reactive value across updates", async () => {
    let sameRef: boolean | null = null;
    class Child extends Component {
      static template = xml`<t t-out="this.props.count()"/>`;
      props = useProps({ count: t.signal(t.number()) });
      setup() {
        const initial = this.props.count;
        onWillUpdateProps(() => {
          sameRef = this.props.count === initial;
        });
      }
    }
    class Parent extends Component {
      static template = xml`<Child count="this.state.val"/>`;
      static components = { Child };
      state = proxy({ val: 1 });
    }

    const parent = await mount(Parent, fixture);
    parent.state.val = 2;
    await nextTick();
    expect(sameRef).toBe(true);
    expect(fixture.innerHTML).toBe("2");
  });

  test("an absent optional signal prop reads undefined", async () => {
    let read: any = "unset";
    class Child extends Component {
      static template = xml`<div/>`;
      props = useProps({ count: t.signal(t.number()).optional() });
      setup() {
        read = this.props.count?.();
      }
    }
    class Parent extends Component {
      static template = xml`<Child/>`;
      static components = { Child };
    }

    await mount(Parent, fixture, { test: true });
    expect(read).toBeUndefined();
  });

  test("swapping the signal for another one throws in dev", async () => {
    class Child extends Component {
      static template = xml`<t t-out="this.props.count()"/>`;
      props = useProps({ count: t.signal(t.number()) });
    }
    class Parent extends Component {
      static template = xml`<Child count="this.state.count"/>`;
      static components = { Child };
      state = proxy({ count: signal(1) });
    }

    const parent = await mount(Parent, fixture, { dev: true });
    expect(getConsoleOutput()).toEqual([`info:Owl is running in 'dev' mode.`]);
    parent.state.count = signal(2);
    render(parent);
    const error = await nextAppError(parent.__owl__.app);
    expect(error.message).toMatch("Prop 'count' in component 'Child' changed");
  });

  test("switching a promoted prop to a signal throws in dev", async () => {
    class Child extends Component {
      static template = xml`<t t-out="this.props.count()"/>`;
      props = useProps({ count: t.signal(t.number()) });
    }
    class Parent extends Component {
      static template = xml`<Child count="this.state.count"/>`;
      static components = { Child };
      state = proxy({ count: 1 as any });
    }

    const parent = await mount(Parent, fixture, { dev: true });
    parent.state.count = signal(2);
    render(parent);
    const error = await nextAppError(parent.__owl__.app);
    expect(error.message).toMatch("changed from a plain value to a signal");
  });

  test("passing a signal to an omitted settable prop throws in dev", async () => {
    class Child extends Component {
      static template = xml`<div/>`;
      props = useProps({ count: t.signal(t.number(), { settable: true }).optional() });
    }
    class Parent extends Component {
      static template = xml`<Child count="this.state.count"/>`;
      static components = { Child };
      state = proxy({ count: undefined as any });
    }

    const parent = await mount(Parent, fixture, { dev: true });
    parent.state.count = signal(2);
    render(parent);
    const error = await nextAppError(parent.__owl__.app);
    expect(error.message).toMatch("Prop 'count' in component 'Child' changed");
  });
});

describe("static props declared in the schema", () => {
  test("the value is pinned and exposed unwrapped", async () => {
    const onClick = () => {};
    let exposed: any;
    class Child extends Component {
      static template = xml`<div/>`;
      props = useProps({ onClick: t.function([]).static() });
      setup() {
        exposed = this.props.onClick;
      }
    }
    class Parent extends Component {
      static template = xml`<Child onClick="this.onClick"/>`;
      static components = { Child };
      onClick = onClick;
    }

    await mount(Parent, fixture, { test: true });
    expect(exposed).toBe(onClick);
  });

  test("composes with optional and a default", async () => {
    let exposed: any = "unset";
    class Child extends Component {
      static template = xml`<div/>`;
      props = useProps({ label: t.string().optional("hello").static() });
      setup() {
        exposed = this.props.label;
      }
    }
    class Parent extends Component {
      static template = xml`<Child/>`;
      static components = { Child };
    }

    await mount(Parent, fixture, { test: true });
    expect(exposed).toBe("hello");
  });

  test("changing the value throws in dev", async () => {
    class Child extends Component {
      static template = xml`<div/>`;
      props = useProps({ label: t.string().static() });
    }
    class Parent extends Component {
      static template = xml`<Child label="this.state.label"/>`;
      static components = { Child };
      state = proxy({ label: "a" });
    }

    const parent = await mount(Parent, fixture, { dev: true });
    parent.state.label = "b";
    render(parent);
    const error = await nextAppError(parent.__owl__.app);
    expect(error.message).toMatch("Prop 'label' in component 'Child' changed");
  });
});

describe(".signal suffix lazy evaluation", () => {
  test("the parent does not re-render when the read value changes", async () => {
    let parentPatches = 0;
    class Child extends Component {
      static template = xml`<t t-out="this.props.count()"/>`;
      props = useProps({ count: t.signal(t.number()) });
    }
    class Parent extends Component {
      static template = xml`<div><Child count.signal="this.state.val"/></div>`;
      static components = { Child };
      state = proxy({ val: 1 });
      setup() {
        onPatched(() => parentPatches++);
      }
    }

    const parent = await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div>1</div>");

    parent.state.val = 2;
    await nextTick();
    expect(fixture.innerHTML).toBe("<div>2</div>");
    expect(parentPatches).toBe(0);
  });

  test("a replaced t-foreach item reaches the child through the captures", async () => {
    class Item extends Component {
      static template = xml`<span><t t-out="this.props.value()"/></span>`;
      props = useProps({ value: t.signal(t.number()) });
    }
    class Parent extends Component {
      static template = xml`
        <t t-foreach="this.state.items" t-as="item" t-key="item.id">
          <Item value.signal="item.n"/>
        </t>`;
      static components = { Item };
      state = proxy({ items: [{ id: "a", n: 1 }] });
    }

    const parent = await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<span>1</span>");

    parent.state.items = [{ id: "a", n: 5 }];
    await nextTick();
    expect(fixture.innerHTML).toBe("<span>5</span>");
  });

  test("the wrapper follows the t-key across a reorder", async () => {
    const wrappers: Record<string, any[]> = { a: [], b: [] };
    class Item extends Component {
      static template = xml`<span><t t-out="this.props.value()"/></span>`;
      props = useProps({ value: t.signal(t.number()), id: t.string() });
      setup() {
        wrappers[this.props.id].push(this.props.value);
        onWillUpdateProps(() => wrappers[this.props.id].push(this.props.value));
      }
    }
    class Parent extends Component {
      static template = xml`
        <t t-foreach="this.state.items" t-as="item" t-key="item.id">
          <Item value.signal="item.n" id="item.id"/>
        </t>`;
      static components = { Item };
      state = proxy({
        items: [
          { id: "a", n: 1 },
          { id: "b", n: 2 },
        ],
      });
    }

    const parent = await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<span>1</span><span>2</span>");

    parent.state.items = [
      { id: "b", n: 2 },
      { id: "a", n: 1 },
    ];
    await nextTick();
    expect(fixture.innerHTML).toBe("<span>2</span><span>1</span>");
    expect(new Set(wrappers.a).size).toBe(1);
    expect(new Set(wrappers.b).size).toBe(1);
  });

  test("a template string interpolation reaches the captures", async () => {
    class Child extends Component {
      static template = xml`<span><t t-out="this.props.label()"/></span>`;
      props = useProps({ label: t.signal(t.string()) });
    }
    class Parent extends Component {
      static template = xml({
        raw: [
          '<t t-foreach="this.state.items" t-as="item" t-key="item.id">' +
            '<Child label.signal="`item ${item.n}`"/>' +
            "</t>",
        ],
      });
      static components = { Child };
      state = proxy({ items: [{ id: "a", n: 1 }] });
    }

    const parent = await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<span>item 1</span>");

    parent.state.items = [{ id: "a", n: 5 }];
    await nextTick();
    expect(fixture.innerHTML).toBe("<span>item 5</span>");
  });

  test("a constant satisfies a signal-typed prop", async () => {
    class Child extends Component {
      static template = xml`<t t-out="this.props.count()"/>`;
      props = useProps({ count: t.signal(t.number()) });
    }
    class Parent extends Component {
      static template = xml`<Child count.signal="7"/>`;
      static components = { Child };
    }

    await mount(Parent, fixture, { test: true });
    expect(fixture.innerHTML).toBe("7");
  });

  test("an object literal reaches the child", async () => {
    class Child extends Component {
      static template = xml`<t t-out="this.props.cfg().mode"/>`;
      props = useProps({ cfg: t.signal(t.object({ mode: t.string() })) });
    }
    class Parent extends Component {
      static template = xml`<Child cfg.signal="{ mode: this.state.mode }"/>`;
      static components = { Child };
      state = proxy({ mode: "edit" });
    }

    const parent = await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("edit");

    parent.state.mode = "view";
    await nextTick();
    expect(fixture.innerHTML).toBe("view");
  });

  test("a t-call-context sub-template follows the new context", async () => {
    class Child extends Component {
      static template = xml`<i><t t-out="this.props.name()"/></i>`;
      props = useProps({ name: t.signal(t.string()) });
    }
    const sub = xml`<b t-out="name"/><Child name.signal="name"/>`;
    class Parent extends Component {
      static template = xml`<div><t t-call="${sub}" t-call-context="this.state.records[this.state.index]"/></div>`;
      static components = { Child };
      state = proxy({ records: [{ name: "first" }, { name: "second" }], index: 0 });
    }

    const parent = await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div><b>first</b><i>first</i></div>");

    parent.state.index = 1;
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><b>second</b><i>second</i></div>");
  });
});

describe(".signal suffix: a hidden error reruns when the pending render is applied", () => {
  function makeParts(state: any, onCaught: (e: any) => void) {
    let resolveLoad!: () => void;
    const loaded = new Promise<void>((r) => (resolveLoad = r));
    class Child extends Component {
      static template = xml`<span t-out="this.props.n()"/>`;
      props = useProps({ n: t.signal(t.number()) });
    }
    class Loader extends Component {
      static template = xml`<i/>`;
      setup() {
        onWillStart(() => loaded);
      }
    }
    class Parent extends Component {
      static template = xml`<div><Child n.signal="this.read()"/><Loader/><t t-out="this.state.tick"/></div>`;
      static components = { Child, Loader };
      state = state;
      read() {
        return state.x === 2 ? state.missing.y : state.x;
      }
      setup() {
        onError(onCaught);
      }
    }
    return { Parent, resolveLoad: () => resolveLoad() };
  }

  test("at the mount of the root", async () => {
    const state = proxy({ x: 1, tick: 0 } as any);
    let caught: any = null;
    const { Parent, resolveLoad } = makeParts(state, (e) => (caught = e));
    const app = new App();
    app.createRoot(Parent).mount(fixture);
    await nextTick();
    state.x = 2;
    await nextTick();
    expect(caught).toBe(null);
    resolveLoad();
    await nextTick();
    await nextTick();
    expect(caught?.message).toBe("Cannot read properties of undefined (reading 'y')");
    app.destroy();
  });

  test("at the mount of a component added under a mounted parent", async () => {
    const state = proxy({ x: 1, tick: 0, show: false } as any);
    let caught: any = null;
    const { Parent, resolveLoad } = makeParts(state, (e) => (caught = e));
    class GrandParent extends Component {
      static template = xml`<p><t t-if="this.state.show"><Parent/></t></p>`;
      static components = { Parent };
      state = state;
    }
    const app = new App();
    await app.createRoot(GrandParent).mount(fixture);
    state.show = true;
    await nextTick();
    state.x = 2;
    await nextTick();
    expect(caught).toBe(null);
    resolveLoad();
    await nextTick();
    await nextTick();
    expect(caught?.message).toBe("Cannot read properties of undefined (reading 'y')");
    app.destroy();
  });

  test("at the commit of a Suspense", async () => {
    const state = proxy({ x: 1, tick: 0 } as any);
    let caught: any = null;
    const { Parent, resolveLoad } = makeParts(state, (e) => (caught = e));
    class Host extends Component {
      static template = xml`<p><Suspense><t t-set-slot="fallback">loading</t><Parent/></Suspense></p>`;
      static components = { Parent, Suspense };
    }
    const app = new App();
    await app.createRoot(Host).mount(fixture);
    expect(fixture.innerHTML).toBe("<p>loading</p>");
    state.x = 2;
    await nextTick();
    expect(caught).toBe(null);
    resolveLoad();
    await nextTick();
    await nextTick();
    await nextTick();
    expect(caught?.message).toBe("Cannot read properties of undefined (reading 'y')");
    app.destroy();
  });

  test("after the pending render was cancelled by a new one", async () => {
    const state = proxy({ x: 1, tick: 0 } as any);
    let caught: any = null;
    const { Parent, resolveLoad } = makeParts(state, (e) => (caught = e));
    const app = new App();
    app.createRoot(Parent).mount(fixture);
    await nextTick();
    state.x = 2;
    await nextTick();
    expect(caught).toBe(null);
    state.tick = 1;
    await nextTick();
    expect(caught).toBe(null);
    resolveLoad();
    await nextTick();
    await nextTick();
    expect(caught?.message).toBe("Cannot read properties of undefined (reading 'y')");
    app.destroy();
  });

  test("under an owner whose patched hook crashed", async () => {
    const state = proxy({ x: 1, tick: 0 } as any);
    const caught: string[] = [];
    class Child extends Component {
      static template = xml`<span t-out="this.props.n()"/>`;
      props = useProps({ n: t.signal(t.number()) });
    }
    class Owner extends Component {
      static template = xml`<div><Child n.signal="this.read()"/><t t-out="this.state.tick"/></div>`;
      static components = { Child };
      state = state;
      read() {
        return state.x === 2 ? state.missing.y : state.x;
      }
      setup() {
        onPatched(() => {
          throw new Error("patched crash");
        });
      }
    }
    class Root extends Component {
      static template = xml`<Owner/>`;
      static components = { Owner };
      setup() {
        onError((e) => caught.push(e.message));
      }
    }
    const app = new App();
    await app.createRoot(Root).mount(fixture);
    state.tick = 1;
    await nextTick();
    expect(caught).toEqual(["patched crash"]);
    state.x = 2;
    await nextTick();
    await nextTick();
    expect(caught).toEqual(["patched crash", "Cannot read properties of undefined (reading 'y')"]);
    app.destroy();
  });

  test("no error under a t-if guard of a root between prepare() and mount()", async () => {
    const state = proxy({ open: false, record: { n: 1 } as any });
    const reads: any[] = [];
    class Child extends Component {
      static template = xml`<span/>`;
      props = useProps({ n: t.signal(t.number()) });
      setup() {
        useEffect(() => {
          if (state.open) {
            reads.push(this.props.n());
          }
        });
      }
    }
    class Parent extends Component {
      static template = xml`<div><t t-if="this.state.record"><Child n.signal="this.state.record.n"/></t></div>`;
      static components = { Child };
      state = state;
    }
    await withoutUnhandledRejection(async () => {
      const app = new App();
      const root = app.createRoot(Parent);
      await root.prepare();
      state.open = true;
      state.record = null;
      await nextTick();
      await root.mount(fixture);
      expect(fixture.innerHTML).toBe("<div></div>");
      expect(reads).toEqual([undefined]);
      app.destroy();
    });
  });

  test("an immediate effect of the child gives the error to the owner without breaking the mount", async () => {
    const state = proxy({ x: 1, tick: 0 } as any);
    const caught: string[] = [];
    const reads: any[] = [];
    let resolveLoad!: () => void;
    const loaded = new Promise<void>((r) => (resolveLoad = r));
    class Child extends Component {
      static template = xml`<span/>`;
      props = useProps({ n: t.signal(t.number()) });
      setup() {
        useImmediateEffect(() => {
          reads.push(this.props.n());
        });
        onMounted(() => reads.push("child mounted"));
      }
    }
    class Loader extends Component {
      static template = xml`<i/>`;
      setup() {
        onWillStart(() => loaded);
      }
    }
    class Parent extends Component {
      static template = xml`<div><Child n.signal="this.read()"/><Loader/></div>`;
      static components = { Child, Loader };
      read() {
        return state.x === 2 ? state.missing.y : state.x;
      }
      setup() {
        onError((e) => caught.push(e.message));
        onMounted(() => reads.push("parent mounted"));
      }
    }
    class GrandParent extends Component {
      static template = xml`<Parent/>`;
      static components = { Parent };
    }
    const app = new App();
    const mounted = app.createRoot(GrandParent).mount(fixture);
    await nextTick();
    state.x = 2;
    await nextTick();
    expect(caught).toEqual([]);
    resolveLoad();
    await mounted;
    expect(reads).toEqual([1, "child mounted", "parent mounted"]);
    expect(caught).toEqual(["Cannot read properties of undefined (reading 'y')"]);
    app.destroy();
  });

  test("an immediate effect of the child gives the error to the owner at a patch", async () => {
    const state = proxy({ x: 1, show: false } as any);
    const caught: string[] = [];
    let resolveLoad!: () => void;
    const loaded = new Promise<void>((r) => (resolveLoad = r));
    class Child extends Component {
      static template = xml`<span/>`;
      props = useProps({ n: t.signal(t.number()) });
      setup() {
        useImmediateEffect(() => {
          this.props.n();
        });
      }
    }
    class Loader extends Component {
      static template = xml`<i/>`;
      setup() {
        onWillStart(() => loaded);
      }
    }
    class Parent extends Component {
      static template = xml`<div><Child n.signal="this.read()"/><t t-if="this.state.show"><Loader/></t></div>`;
      static components = { Child, Loader };
      state = state;
      read() {
        return state.x === 2 ? state.missing.y : state.x;
      }
      setup() {
        onError((e) => caught.push(e.message));
      }
    }
    const app = new App();
    await app.createRoot(Parent).mount(fixture);
    state.show = true;
    await nextTick();
    state.x = 2;
    await nextTick();
    expect(caught).toEqual([]);
    resolveLoad();
    await nextTick();
    await nextTick();
    await nextTick();
    expect(caught).toEqual(["Cannot read properties of undefined (reading 'y')"]);
    app.destroy();
  });
});

describe(".signal suffix: an error outside a render", () => {
  test.each([
    ["useEffect", useEffect],
    ["useImmediateEffect", useImmediateEffect],
  ])("an error read in %s goes to the owner's onError", async (_name, useHook) => {
    const state = proxy({ x: 1 } as any);
    const reads: number[] = [];
    const caught: string[] = [];
    class Child extends Component {
      static template = xml`<span/>`;
      props = useProps({ n: t.signal(t.number()) });
      setup() {
        useHook(() => {
          reads.push(this.props.n());
        });
      }
    }
    class Parent extends Component {
      static template = xml`<div><Child n.signal="this.read()"/></div>`;
      static components = { Child };
      read() {
        return state.x === 2 ? state.missing.y : state.x;
      }
      setup() {
        onError((error) => caught.push(error.message));
      }
    }
    await mount(Parent, fixture);
    state.x = 2;
    await nextTick();
    expect(caught).toEqual(["Cannot read properties of undefined (reading 'y')"]);
    expect(reads).toEqual([1]);
  });

  test("a read after the site is removed keeps the last value", async () => {
    const state = proxy({ rec: { n: 1 } } as any);
    const caught: string[] = [];
    let read!: () => number;
    class Child extends Component {
      static template = xml`<span t-out="this.props.n()"/>`;
      props = useProps({ n: t.signal(t.number()) });
      setup() {
        read = () => this.props.n();
      }
    }
    class Parent extends Component {
      static template = xml`<div><t t-if="this.state.rec"><Child n.signal="this.state.rec.n"/></t></div>`;
      static components = { Child };
      state = state;
      setup() {
        onError((error) => caught.push(error.message));
      }
    }
    await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div><span>1</span></div>");
    state.rec = null;
    await nextTick();
    expect(fixture.innerHTML).toBe("<div></div>");
    expect(read()).toBe(1);
    expect(caught).toEqual([]);
  });

  test("a read after the owner is destroyed keeps the last value", async () => {
    const state = proxy({ rec: { n: 1 }, show: true } as any);
    const caught: string[] = [];
    let read!: () => number;
    class Child extends Component {
      static template = xml`<span t-out="this.props.n()"/>`;
      props = useProps({ n: t.signal(t.number()) });
      setup() {
        read = () => this.props.n();
      }
    }
    class Parent extends Component {
      static template = xml`<div><Child n.signal="this.state.rec.n"/></div>`;
      static components = { Child };
      state = state;
    }
    class GrandParent extends Component {
      static template = xml`<p><t t-if="this.state.show"><Parent/></t></p>`;
      static components = { Parent };
      state = state;
      setup() {
        onError((error) => caught.push(error.message));
      }
    }
    await mount(GrandParent, fixture);
    expect(fixture.innerHTML).toBe("<p><div><span>1</span></div></p>");
    state.show = false;
    await nextTick();
    expect(fixture.innerHTML).toBe("<p></p>");
    state.rec = null;
    expect(read()).toBe(1);
    expect(caught).toEqual([]);
  });

  test("what the owner's onError reads does not run the expression again", async () => {
    const state = proxy({ x: 1, theme: "light" } as any);
    const caught: string[] = [];
    class Child extends Component {
      static template = xml`<span t-out="this.props.v()"/>`;
      props = useProps({ v: t.signal(t.number()) });
    }
    class Parent extends Component {
      static template = xml`<div><Child v.signal="this.read()"/></div>`;
      static components = { Child };
      read() {
        return state.x === 1 ? 1 : state.missing.y;
      }
      setup() {
        onError((error) => caught.push(`${error.message} (${state.theme})`));
      }
    }
    await mount(Parent, fixture);
    state.x = 2;
    await nextTick();
    state.theme = "dark";
    await nextTick();
    expect(caught).toEqual(["Cannot read properties of undefined (reading 'y') (light)"]);
  });
});

describe(".signal suffix: cache", () => {
  test("the computed of a removed t-foreach item is released", async () => {
    class Child extends Component {
      static template = xml`<span t-out="this.props.v()"/>`;
      props = useProps({ v: t.signal(t.number()) });
    }
    const state = proxy({ items: [] as any[], shown: false });
    class Parent extends Component {
      static template = xml`<div><t t-foreach="this.state.items" t-as="item" t-key="item.id"><Child v.signal="item.v"/></t></div>`;
      static components = { Child };
      state = state;
    }
    // mounted after the root, whose mount fiber keeps the first tree it rendered
    class Root extends Component {
      static template = xml`<t t-if="this.state.shown"><Parent/></t>`;
      static components = { Parent };
      state = state;
    }
    await mount(Root, fixture);
    const refs: WeakRef<object>[] = [];
    (() => {
      for (let id = 1; id <= 3; id++) {
        const item = { id, v: id };
        state.items.push(item);
        refs.push(new WeakRef(item));
      }
    })();
    // the items are rendered at the mount of the parent, and removed by its first patch
    state.shown = true;
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><span>1</span><span>2</span><span>3</span></div>");
    state.items.splice(0, 2);
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><span>3</span></div>");
    for (let i = 0; i < 3; i++) {
      await new Promise((resolve) => setTimeout(resolve));
      (globalThis as any).gc();
    }
    expect(refs.map((ref) => !!ref.deref())).toEqual([false, false, true]);
  });

  test("a patch after a handled onMounted error keeps the computeds", async () => {
    class Child extends Component {
      static template = xml`<span t-out="this.props.name()"/>`;
      props = useProps({ name: t.signal(t.string()) });
    }
    class Crasher extends Component {
      static template = xml`<b/>`;
      setup() {
        onMounted(() => {
          throw new Error("boom");
        });
      }
    }
    class Handler extends Component {
      static template = xml`<i><Crasher t-if="!this.state.error"/></i>`;
      static components = { Crasher };
      state = proxy({ error: false });
      setup() {
        onError(() => {
          this.state.error = true;
        });
      }
    }
    const state = proxy({ records: [{ id: 1, name: "a" }], crash: false });
    class Parent extends Component {
      static template = xml`<div><t t-foreach="this.state.records" t-as="record" t-key="record.id"><Child name.signal="record.name"/></t><Handler t-if="this.state.crash"/></div>`;
      static components = { Child, Handler };
      state = state;
    }
    await mount(Parent, fixture);
    state.crash = true;
    await nextTick();
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><span>a</span><i></i></div>");
    state.records = [{ id: 1, name: "b" }];
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><span>b</span><i></i></div>");
  });
});
