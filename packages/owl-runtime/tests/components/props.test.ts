import {
  Component,
  effect,
  mount,
  onWillDestroy,
  onWillUpdateProps,
  proxy,
  signal,
  types as t,
  useProps,
  xml,
} from "../../src";
import { makeTestFixture, nextTick, snapshotEverything, steps, useLogLifecycle } from "../helpers";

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
  sameRef = null;
  parent.state.val = 3;
  parent.state.tick = 2;
  await nextTick();
  expect(sameRef).toBe(true);
  expect(fixture.innerHTML).toBe("32");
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
  let childError: any;
  class Child extends Component {
    static template = xml`<t t-out="this.props.count()"/>`;
    props = useProps({ count: t.signal(t.number()) });
    setup() {
      try {
        (this.props.count as any).set(99);
      } catch (e) {
        childError = e;
      }
    }
  }

  class Parent extends Component {
    static template = xml`<Child count.signal="this.state.val"/>`;
    static components = { Child };
    state = proxy({ val: 3 });
  }

  await mount(Parent, fixture);
  expect(childError).toBeDefined();
  expect(childError.message).toMatch(/read-only/);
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

  const parent = await mount(Parent, fixture);
  expect(fixture.innerHTML).toBe("<div><i>A</i><i>B</i></div>");
  parent.state.a = "A2";
  await nextTick();
  expect(fixture.innerHTML).toBe("<div><i>A2</i><i>B</i></div>");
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

test(".signal suffix: a new t-key does not change the value of the outgoing child", async () => {
  const seen: string[] = [];
  const observed: string[] = [];
  class Child extends Component {
    static template = xml`<i><t t-out="this.props.v()"/></i>`;
    props = useProps({ v: t.signal(t.string()) });
    setup() {
      effect(() => observed.push(this.props.v()));
      onWillDestroy(() => seen.push(this.props.v()));
    }
  }
  class Parent extends Component {
    static template = xml`<div><Child t-key="this.state.k" v.signal="this.state.v"/></div>`;
    static components = { Child };
    state = proxy({ k: 1, v: "A" });
  }

  const parent = await mount(Parent, fixture);
  parent.state.k = 2;
  parent.state.v = "B";
  await nextTick();
  expect(fixture.innerHTML).toBe("<div><i>B</i></div>");
  expect(seen).toEqual(["A"]);
  parent.state.v = "C";
  await nextTick();
  expect(fixture.innerHTML).toBe("<div><i>C</i></div>");
  expect(observed).toEqual(["A", "B", "C"]);
});

test(".signal suffix: a new t-component class does not change the outgoing value", async () => {
  const seen: string[] = [];
  class A extends Component {
    static template = xml`<i><t t-out="this.props.v()"/></i>`;
    props = useProps({ v: t.signal(t.string()) });
    setup() {
      onWillDestroy(() => seen.push(this.props.v()));
    }
  }
  class B extends Component {
    static template = xml`<b><t t-out="this.props.v()"/></b>`;
    props = useProps({ v: t.signal(t.string()) });
  }
  class Parent extends Component {
    static template = xml`<div><t t-component="this.C" v.signal="this.state.v"/></div>`;
    state = proxy({ child: "a", v: "A" });
    get C() {
      return this.state.child === "a" ? A : B;
    }
  }

  const parent = await mount(Parent, fixture);
  parent.state.child = "b";
  parent.state.v = "B";
  await nextTick();
  expect(fixture.innerHTML).toBe("<div><b>B</b></div>");
  expect(seen).toEqual(["A"]);
});

test(".signal suffix: a site in a child component keeps its signal", async () => {
  const observed: string[] = [];
  class Child extends Component {
    static template = xml`<i><t t-out="this.props.v()"/></i>`;
    props = useProps({ v: t.signal(t.string()) });
    setup() {
      effect(() => observed.push(this.props.v()));
    }
  }
  class Parent extends Component {
    static template = xml`<Child v.signal="this.state.v"/>`;
    static components = { Child };
    state = proxy({ v: "A" });
  }
  class Root extends Component {
    static template = xml`<div><Parent/></div>`;
    static components = { Parent };
  }

  const root = await mount(Root, fixture);
  const parent = Object.values(root.__owl__.children)[0].component as Parent;
  parent.state.v = "B";
  await nextTick();
  expect(fixture.innerHTML).toBe("<div><i>B</i></div>");
  expect(observed).toEqual(["A", "B"]);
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
