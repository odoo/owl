import {
  Component,
  ComponentConstructor,
  mount,
  onMounted,
  onWillDestroy,
  proxy,
  useProps,
  xml,
} from "../../src";
import {
  makeDeferred,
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

test("a child can change its own input during setup without being recreated", async () => {
  let flag = false;

  class Child extends Component {
    static template = xml`child`;
    setup() {
      if (!flag) {
        flag = true;
        // update the parent while this child is being created
        parent.state.n++;
      }
      useLogLifecycle();
    }
  }

  class Parent extends Component {
    static template = xml`parent<Child t-if="this.state.hasChild" n="this.state.n"/>`;
    static components = { Child };
    state = proxy({ hasChild: false, n: 0 });
    setup() {
      useLogLifecycle();
    }
  }

  const parent = await mount(Parent, fixture);

  expect(steps.splice(0)).toMatchInlineSnapshot(`
    [
      "Parent:setup",
      "Parent:mounted",
    ]
  `);
  expect(fixture.innerHTML).toBe("parent");

  parent.state.hasChild = true;

  await nextTick();
  expect(steps.splice(0)).toMatchInlineSnapshot(`
    [
      "Child:setup",
      "Child:mounted",
    ]
  `);

  expect(fixture.innerHTML).toBe("parentchild");
});

test("child props change at each microtask", async () => {
  class ChildA extends Component {
    static template = xml`<span><t t-out="this.val()"/></span>`;
    props = useProps();

    setup() {
      useLogLifecycle();
    }

    val() {
      return this.props.val;
    }
  }

  class Parent extends Component {
    static template = xml`<div><ChildA val="this.state.valA"/></div>`;
    static components = { ChildA };
    state = proxy({ valA: 1 });
    setup() {
      useLogLifecycle();
    }
  }
  const parent = await mount(Parent, fixture);
  expect(steps.splice(0)).toMatchInlineSnapshot(`
    [
      "Parent:setup",
      "ChildA:setup",
      "ChildA:mounted",
      "Parent:mounted",
    ]
  `);
  expect(fixture.innerHTML).toBe("<div><span>1</span></div>");

  parent.state.valA = 2;
  await nextMicroTick();
  expect(fixture.innerHTML).toBe("<div><span>2</span></div>");
  parent.state.valA = 3;
  await nextMicroTick();
  expect(fixture.innerHTML).toBe("<div><span>3</span></div>");
  expect(steps).toEqual([]);
});

test("mounted children can update a sibling", async () => {
  let lastChild: any = null;

  class Child extends Component {
    static template = xml`<span><t t-out="this.state.val"/></span>`;
    state = proxy({ val: 0 });
    setup() {
      useLogLifecycle();
      onMounted(() => {
        if (lastChild) {
          lastChild.state.val = 0;
        }
        lastChild = this;
        this.state.val = 1;
      });
    }
  }

  class Parent extends Component {
    static template = xml`
          <div>
            <Child/>
            <Child t-if="this.state.bool"/>
          </div>`;
    static components = { Child };
    state = proxy({ bool: false });
    setup() {
      useLogLifecycle();
    }
  }

  const parent = await mount(Parent, fixture);
  expect(fixture.innerHTML).toBe("<div><span>1</span></div>");
  expect(steps.splice(0)).toMatchInlineSnapshot(`
    [
      "Parent:setup",
      "Child:setup",
      "Child:mounted",
      "Parent:mounted",
    ]
  `);

  await nextTick(); // wait for changes triggered in mounted to be applied
  expect(fixture.innerHTML).toBe("<div><span>1</span></div>");
  expect(steps.splice(0)).toMatchInlineSnapshot(`[]`);

  parent.state.bool = true;
  await nextTick(); // wait for this change to be applied
  expect(steps.splice(0)).toMatchInlineSnapshot(`
    [
      "Child:setup",
      "Child:mounted",
    ]
  `);

  await nextTick(); // wait for changes triggered in mounted to be applied
  expect(fixture.innerHTML).toBe("<div><span>0</span><span>1</span></div>");
  expect(steps.splice(0)).toMatchInlineSnapshot(`[]`);
});

test("parent and child changes reach the grandchild in one flush", async () => {
  let b: B | undefined = undefined;
  let c: C | undefined = undefined;
  class C extends Component {
    static template = xml`
       <p>
        <span t-out="this.props.fromA"/>
        <span t-out="this.props.fromB"/>
        <span t-out="this.state.fromC"/>
       </p>`;

    props = useProps();
    state = proxy({ fromC: 3 });
    setup() {
      useLogLifecycle();
      c = this;
    }
  }
  class B extends Component {
    static template = xml`<p><C fromB="this.state.fromB" fromA="this.props.fromA"/></p>`;
    static components = { C };
    setup() {
      useLogLifecycle();
      b = this;
    }
    props = useProps();
    state = proxy({ fromB: 2 });
  }

  class A extends Component {
    static template = xml`<p><B fromA="this.state.fromA"/></p>`;
    static components = { B };
    state = proxy({ fromA: 1 });

    setup() {
      useLogLifecycle();
    }
  }
  const a = await mount(A, fixture);
  expect(fixture.innerHTML).toBe("<p><p><p><span>1</span><span>2</span><span>3</span></p></p></p>");
  expect(steps.splice(0)).toMatchInlineSnapshot(`
    [
      "A:setup",
      "B:setup",
      "C:setup",
      "C:mounted",
      "B:mounted",
      "A:mounted",
    ]
  `);

  a.state.fromA += 10;
  c!.state.fromC += 10;
  b!.state.fromB += 10;
  await nextMicroTick();
  expect(fixture.innerHTML).toBe(
    "<p><p><p><span>11</span><span>12</span><span>13</span></p></p></p>"
  );
  expect(steps).toEqual([]);
});

test("two writes in one turn update child props once", async () => {
  class Child extends Component {
    static template = xml`<t t-out="this.props.value"/>`;
    props = useProps();
    setup() {
      useLogLifecycle();
    }
  }

  class Parent extends Component {
    static template = xml`<Child value="this.state.value"/>`;
    static components = { Child };
    state = proxy({ value: 0 });
    setup() {
      useLogLifecycle();
    }
  }
  const parent = await mount(Parent, fixture);
  expect(fixture.innerHTML).toBe("0");
  expect(steps.splice(0)).toMatchInlineSnapshot(`
    [
      "Parent:setup",
      "Child:setup",
      "Child:mounted",
      "Parent:mounted",
    ]
  `);

  parent.state.value = 1;
  parent.state.value = 2;
  expect(fixture.textContent).toBe("0");
  await nextMicroTick();
  expect(fixture.textContent).toBe("2");
  expect(steps).toEqual([]);
});

test("Cascading renders after microtaskTick", async () => {
  const state = proxy([{ id: 0 }, { id: 1 }]);

  class Element extends Component {
    static template = xml`<t t-out="this.props.id" />`;
    props = useProps();
  }

  class Child extends Component {
    static components = { Element };
    static template = xml`
      <t t-foreach="this.state" t-as="elem" t-key="elem.id">
        <Element id="elem.id"/>
      </t>`;
    state = state;
  }

  class Parent extends Component {
    static components = { Child };
    static template = xml`<Child /> _ <t t-foreach="this.state" t-as="elem" t-key="elem.id" t-out="elem.id"/>`;
    state = state;
  }

  await mount(Parent, fixture);
  expect(fixture.innerHTML).toBe("01 _ 01");

  state.push({ id: 2 });

  await Promise.resolve();
  expect(fixture.innerHTML).toBe("012 _ 012");
  state.push({ id: 3 });

  await nextTick();
  expect(fixture.innerHTML).toBe("0123 _ 0123");
});

test("destroying a child can invalidate a sibling in the same removed branch", async () => {
  let def = makeDeferred();
  let c: any = null;

  class B extends Component {
    static template = xml`<t t-out="this.notify()"/><t t-out="this.props.value"/>`;
    props = useProps();
    setup() {
      useLogLifecycle();
      onWillDestroy(() => {
        c.state.val++;
      });
    }
    notify() {
      def.resolve();
    }
  }
  class C extends Component {
    static template = xml`<t t-out="this.state.val + this.props.value"/>`;
    props = useProps();
    state = proxy({ val: 0 });
    setup() {
      c = c || this;
      useLogLifecycle();
    }
  }

  class A extends Component {
    static template = xml`
      A
      <t t-if="this.state.flag">
        <B value="this.state.valueB"/>
        <C value="this.state.valueC"/>
      </t>`;
    static components = { B, C };
    state = proxy({ flag: false, valueB: 1, valueC: 2 });
    setup() {
      useLogLifecycle();
    }
  }

  const parent = await mount(A, fixture);
  expect(fixture.innerHTML).toBe(" A ");
  expect(steps.splice(0)).toMatchInlineSnapshot(`
    [
      "A:setup",
      "A:mounted",
    ]
  `);

  parent.state.flag = true;
  await def;
  expect(steps.splice(0)).toEqual(["B:setup", "C:setup", "C:mounted", "B:mounted"]);
  parent.state.valueB = 2;
  await nextTick();
  expect(fixture.innerHTML).toBe(" A 22");
  expect(steps).toEqual([]);
  parent.state.flag = false;
  await nextTick();
  expect(steps.splice(0)).toEqual([
    "B:willUnmount",
    "C:willUnmount",
    "B:willDestroy",
    "C:willDestroy",
  ]);
  expect(fixture.innerHTML).toBe(" A ");
});

test("delayed render does not go through when t-component value changed", async () => {
  class C extends Component {
    static template = xml`C`;
    setup() {
      useLogLifecycle();
    }
  }

  class B extends Component {
    static template = xml`B<t t-out="this.state.val"/>`;
    state = proxy({ val: 1 });
    setup() {
      useLogLifecycle();
      b = this;
    }
  }
  let b: B;

  class A extends Component {
    static template = xml`A<t t-component="this.state.component"/>`;
    state: { component: ComponentConstructor } = proxy({ component: B });
    setup() {
      useLogLifecycle();
    }
  }

  const a = await mount(A, fixture);
  expect(fixture.innerHTML).toBe("AB1");
  expect(steps.splice(0)).toMatchInlineSnapshot(`
    [
      "A:setup",
      "B:setup",
      "B:mounted",
      "A:mounted",
    ]
  `);
  // start a render in B
  b!.state.val = 2;
  // start a render in A, invalidating the scheduled render of B, which could crash if executed.
  a.state.component = C;
  await nextTick();
  expect(fixture.innerHTML).toBe("AC");
  expect(steps.splice(0)).toMatchInlineSnapshot(`
    [
      "C:setup",
      "B:willUnmount",
      "B:willDestroy",
      "C:mounted",
    ]
  `);
});

test("updates to a nested proxy and its parent prop survive the same flush", async () => {
  let b: any;

  class B extends Component {
    static template = xml`
        <t t-out="this.props.state.groups.length"/>
        <t t-out="this.props.state.config.test"/>`;

    props = useProps();
    setup() {
      useLogLifecycle();
      b = this;
    }
  }

  class A extends Component {
    static components = { B };
    static template = xml`<B state="this.state" isEmpty="this.state.groups.length === 0"/>`;

    state = proxy({ groups: [], config: { test: "initial" } });
    setup() {
      useLogLifecycle();
    }
  }

  await mount(A, fixture);
  expect(fixture.innerHTML).toBe("0initial");
  steps.length = 0;
  b.props.state.config.test = "red";
  b.props.state.groups.push(1);
  await nextMicroTick();
  expect(fixture.innerHTML).toBe("1red");
  b.props.state.config.test = "black";
  b.props.state.groups.push(1);
  await nextMicroTick();
  expect(fixture.innerHTML).toBe("2black");
  expect(steps).toEqual([]);
});

test("component destroyed just after render", async () => {
  let stateB: any;

  class B extends Component {
    static template = xml`B<t t-out="this.state.value"/>`;
    state = proxy({ value: 1 });
    setup() {
      stateB = this.state;
      useLogLifecycle();
    }
  }
  class A extends Component {
    static template = xml`<B/>`;
    static components = { B };
    setup() {
      useLogLifecycle();
    }
  }
  const a = await mount(A, fixture);
  expect(fixture.innerHTML).toBe("B1");
  expect(steps.splice(0)).toMatchInlineSnapshot(`
    [
      "A:setup",
      "B:setup",
      "B:mounted",
      "A:mounted",
    ]
  `);

  stateB!.value++; // force a render of B
  await nextMicroTick(); // wait for B render to actually start
  a.__owl__.app.destroy();
  expect(steps.splice(0)).toMatchInlineSnapshot(`
    [
      "A:willUnmount",
      "B:willUnmount",
      "B:willDestroy",
      "A:willDestroy",
    ]
  `);
  await nextTick();
  // check that B was not rendered after being destroyed
  expect(steps.splice(0)).toMatchInlineSnapshot(`[]`);
});

test("slot content renders synchronously", async () => {
  class Child extends Component {
    static template = xml`<div><t t-call-slot="default"/></div>`;
  }
  class Sibling extends Component {
    static template = xml`<span t-out="this.log()"/>`;
    log() {
      steps.push("sibling:template");
      return "sibling";
    }
  }
  class Parent extends Component {
    static template = xml`<div><Child><p t-out="this.log()"/></Child><Sibling/></div>`;
    static components = { Child, Sibling };
    log() {
      steps.push("slot:template");
      return "content";
    }
  }

  await mount(Parent, fixture);
  // Child renders synchronously (fast path), so its slot content renders
  // before the sibling's template.
  expect(steps.splice(0)).toMatchInlineSnapshot(`
    [
      "slot:template",
      "sibling:template",
    ]
  `);
  expect(fixture.innerHTML).toBe("<div><div><p>content</p></div><span>sibling</span></div>");
});
