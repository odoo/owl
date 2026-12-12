import { Scope } from "@odoo/owl-core";
import { describe, expect, test } from "vitest";
import {
  signal,
  App,
  mount,
  provide,
  proxy,
  types as t,
  toRaw,
  use,
  useProps,
  useScope,
  xml,
} from "../../src";
import { markup } from "../../src/utils";
import {
  children,
  elem,
  getConsoleOutput,
  makeTestFixture,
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

describe("basics", () => {
  test("can mount a simple component", async () => {
    class Test {
      static template = xml`<span>simple vnode</span>`;
    }

    const component = await mount(Test, fixture);

    expect(fixture.innerHTML).toBe("<span>simple vnode</span>");
    expect(elem(component)).toEqual(fixture.querySelector("span"));
  });

  test("cannot mount on a documentFragment", async () => {
    class SomeWidget {
      static template = xml`<div>content</div>`;
    }
    let error: Error;
    try {
      await mount(SomeWidget, document.createDocumentFragment() as any);
    } catch (e) {
      error = e as Error;
    }
    expect(error!).toBeDefined();
    expect(error!.message).toBe("Cannot mount component: the target is not a valid DOM element");
  });

  test("can mount a simple component with props", async () => {
    class Test {
      static template = xml`<span><t t-out="this.props.value"/></span>`;
      props = useProps();
    }

    const component = await mount(Test, fixture, { props: { value: 3 } });

    expect(fixture.innerHTML).toBe("<span>3</span>");
    expect(elem(component)).toEqual(fixture.querySelector("span"));
  });

  test("can mount a component with just some text", async () => {
    class Test {
      static template = xml`just text`;
    }

    const component = await mount(Test, fixture);

    expect(fixture.innerHTML).toBe("just text");
    expect(elem(component)).toBeInstanceOf(Text);
  });

  test("can mount a component with no text", async () => {
    class Test {
      static template = xml`<t></t>`;
    }

    const component = await mount(Test, fixture);

    expect(fixture.innerHTML).toBe("");
    expect(elem(component)).toBeInstanceOf(Text);
  });

  test("can mount a simple component with multiple roots", async () => {
    class Test {
      static template = xml`<span></span><div></div>`;
    }

    const component = await mount(Test, fixture);

    expect(fixture.innerHTML).toBe("<span></span><div></div>");
    expect(elem(component).tagName).toBe("SPAN");
  });

  test("component with dynamic content can be updated", async () => {
    class Test {
      static template = xml`<span><t t-out="this.value()"/></span>`;
      value = signal(1);
    }

    const component = await mount(Test, fixture);

    expect(fixture.innerHTML).toBe("<span>1</span>");

    component.value.set(2);
    await nextTick();
    expect(fixture.innerHTML).toBe("<span>2</span>");
  });

  test("updating a component with t-foreach as root", async () => {
    class Test {
      static template = xml`
        <t t-foreach="this.items()" t-as="item" t-key="item">
          <t t-out="item"/>
        </t>`;
      items = signal(["one", "two", "three"]);
    }

    const component = await mount(Test, fixture);

    expect(fixture.innerHTML).toBe("onetwothree");
    component.items.set(["two", "three", "one"]);
    await nextTick();
    expect(fixture.innerHTML).toBe("twothreeone");
  });

  test("props is set on root component", async () => {
    expect.assertions(2);
    const p = {};
    class Test {
      static template = xml`<span>simple vnode</span>`;
      props = useProps();
      setup() {
        expect(toRaw(this.props)).not.toBe(p);
      }
    }

    const app = new App();
    await app.createRoot(Test, { props: p }).mount(fixture);
  });

  test("props value are own property of props object", async () => {
    expect.assertions(2);
    const p = { a: 1 };
    class Test {
      static template = xml`<span>simple vnode</span>`;
      props = useProps();
      setup() {
        expect(Object.prototype.hasOwnProperty.call(this.props, "a")).toBe(true);
      }
    }

    await mount(Test, fixture, { props: p });
  });

  test("props value are own property of props object, even with default values", async () => {
    expect.assertions(3);
    const p = { a: 1 };
    class Test {
      static template = xml`<span>simple vnode</span>`;
      props = useProps({
        a: t.any(),
        b: t.number().optional(1),
      });
      setup() {
        expect(Object.prototype.hasOwnProperty.call(this.props, "a")).toBe(true);
        expect(Object.prototype.hasOwnProperty.call(this.props, "b")).toBe(true);
      }
    }

    await mount(Test, fixture, { props: p });
  });

  test("simple scope stays live during setup and after insertion", async () => {
    expect.assertions(3);
    class Test {
      static template = xml`<span>simple vnode</span>`;
      scope = useScope();
      setup() {
        expect(this.scope.isDestroyed()).toBe(false);
      }
    }

    const test = await mount(Test, fixture);
    expect(test.scope.isDestroyed()).toBe(false);
  });

  test("throws if mounting on target=null", async () => {
    class Test {
      static template = xml`<span>simple vnode</span>`;
    }

    let error: Error;
    try {
      await mount(Test, null as any);
    } catch (e) {
      error = e as Error;
    }
    expect(error!).toBeDefined();
    expect(error!.message).toBe("Cannot mount component: the target is not a valid DOM element");
  });

  test("a component cannot be mounted in a detached node", async () => {
    class Test {
      static template = xml`<div/>`;
    }
    let error: Error;
    try {
      await mount(Test, document.createElement("div"));
    } catch (e) {
      error = e as Error;
    }
    expect(error!).toBeDefined();
    expect(error!.message).toBe("Cannot mount a component on a detached dom node");
  });

  test("a component cannot be mounted in a detached node (even if node is detached later)", async () => {
    class Test {
      static template = xml`<div/>`;
    }
    let error: any;
    const app = new App();
    const prom = app.createRoot(Test).mount(fixture);
    fixture.remove();
    try {
      await prom;
    } catch (e) {
      error = e;
    }
    expect(error!).toBeDefined();
    expect(error!.message).toBe("Cannot mount a component on a detached dom node");
    expect(getConsoleOutput()).toEqual([]);
  });

  test("crashes if it cannot find a template", async () => {
    class Test {
      static template = "wrongtemplate";
    }

    let error: Error;
    try {
      await mount(Test, fixture);
    } catch (e) {
      error = e as Error;
    }
    expect(error!).toBeDefined();
    expect(error!.message).toBe('Missing template: "wrongtemplate" (for component "Test")');
  });

  test("class component with dynamic text", async () => {
    class Test {
      static template = xml`<span>My value: <t t-out="this.value"/></span>`;

      value = 42;
    }

    await mount(Test, fixture);
    expect(fixture.innerHTML).toBe("<span>My value: 42</span>");
  });

  test("Multi root component", async () => {
    class Test {
      static template = xml`<span>1</span>text<span>2</span>`;

      value = 42;
    }

    await mount(Test, fixture);
    expect(fixture.innerHTML).toBe(`<span>1</span>text<span>2</span>`);
  });

  test("a component inside a component", async () => {
    class Child {
      static template = xml`<div>simple vnode</div>`;
    }

    class Parent {
      static template = xml`<span><Child/></span>`;
      static components = { Child };
    }

    await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<span><div>simple vnode</div></span>");
  });

  test("a class component inside a class component, no external dom", async () => {
    class Child {
      static template = xml`<div>simple vnode</div>`;
    }

    class Parent {
      static template = xml`<Child/>`;
      static components = { Child };
    }

    await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div>simple vnode</div>");
  });

  test("simple component with a dynamic text", async () => {
    class Test {
      static template = xml`<div><t t-out="this.value()" /></div>`;
      value = signal(3);
    }

    const test = await mount(Test, fixture);
    expect(fixture.innerHTML).toBe("<div>3</div>");
    test.value.set(5);
    await nextTick();
    expect(fixture.innerHTML).toBe("<div>5</div>");
  });

  test("simple component, proxy", async () => {
    class Test {
      static template = xml`<div><t t-out="this.state.value" /></div>`;
      state = proxy({ value: 3 });
    }

    const test = await mount(Test, fixture);
    expect(fixture.innerHTML).toBe("<div>3</div>");
    test.state.value = 5;
    await nextTick();
    expect(fixture.innerHTML).toBe("<div>5</div>");
  });

  test("two child components", async () => {
    class Child {
      static template = xml`<div>simple vnode</div>`;
    }

    class Parent {
      static template = xml`<Child/><Child/>`;
      static components = { Child };
    }

    await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div>simple vnode</div><div>simple vnode</div>");
  });

  test("class parent, class child component with props", async () => {
    class Child {
      static template = xml`<div><t t-out="this.props.value" /></div>`;
      props = useProps();
    }

    class Parent {
      static template = xml`<Child value="42" />`;
      static components = { Child };
    }

    await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div>42</div>");
  });

  test("parent, child and grandchild", async () => {
    class GrandChild {
      static template = xml`<div>hey</div>`;
    }

    class Child {
      static template = xml`<GrandChild />`;
      static components = { GrandChild };
    }

    class Parent {
      static template = xml`<Child/>`;
      static components = { Child };
    }

    await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div>hey</div>");
  });

  test("zero or one child components", async () => {
    class Child {
      static template = xml`<div>simple vnode</div>`;
    }

    class Parent {
      static template = xml`<Child t-if="this.state.hasChild"/>`;
      static components = { Child };
      state = proxy({ hasChild: false });
    }

    const parent = await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("");
    parent.state.hasChild = true;
    await nextTick();
    expect(fixture.innerHTML).toBe("<div>simple vnode</div>");
  });
  test("text after a conditional component", async () => {
    class Child {
      static template = xml`<p>simple vnode</p>`;
    }

    class Parent {
      static template = xml`
        <div>
          <Child t-if="this.state.hasChild"/>
          <span t-out="this.state.text"/>
        </div>`;
      static components = { Child };
      state = proxy({ hasChild: false, text: "1" });
    }

    const parent = await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div><span>1</span></div>");

    parent.state.hasChild = true;
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><p>simple vnode</p><span>1</span></div>");

    parent.state.hasChild = false;
    parent.state.text = "2";
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><span>2</span></div>");
  });

  test("can be clicked on and updated", async () => {
    class Counter {
      static template = xml`
      <div><t t-out="this.state.counter"/><button t-on-click="() => this.state.counter++">Inc</button></div>`;
      state = proxy({
        counter: 0,
      });
    }

    await mount(Counter, fixture);
    expect(fixture.innerHTML).toBe("<div>0<button>Inc</button></div>");
    const button = fixture.getElementsByTagName("button")[0];
    button.click();
    await nextTick();
    expect(fixture.innerHTML).toBe("<div>1<button>Inc</button></div>");
  });

  test("a parent prop update preserves child state and DOM", async () => {
    class Counter {
      static template = xml`
      <div><t t-out="this.state.counter"/><button t-on-click="() => this.state.counter++">Inc</button></div>`;
      state = proxy({
        counter: 0,
      });
    }
    class Parent {
      static template = xml`<Counter label="this.label()"/>`;
      label = signal("a");
      static components = { Counter };
    }
    const parent = await mount(Parent, fixture);
    const button = fixture.getElementsByTagName("button")[0];
    button.click();
    await nextTick();
    expect(fixture.innerHTML).toBe("<div>1<button>Inc</button></div>");
    parent.label.set("b");
    await nextTick();
    expect(fixture.querySelector("button")).toBe(button);
    expect(fixture.innerHTML).toBe("<div>1<button>Inc</button></div>");
  });

  test("can handle empty props", async () => {
    class Child {
      static template = xml`<span><t t-out="this.props.val"/></span>`;
      props = useProps();
    }
    class Parent {
      static template = xml`<div><Child val=""/></div>`;
      static components = { Child };
    }

    await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div><span></span></div>");
  });

  test("child can be updated", async () => {
    class Child {
      static template = xml`<t t-out="this.props.value()"/>`;
      props = useProps();
    }

    class Parent {
      static template = xml`<Child value="() => this.state.counter"/>`;
      static components = { Child };
      state = proxy({
        counter: 0,
      });
    }

    const parent = await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("0");

    parent.state.counter = 1;
    await nextTick();
    expect(fixture.innerHTML).toBe("1");
  });

  test("higher order components parent and child", async () => {
    class ChildA {
      static template = xml`<div>a</div>`;
    }
    class ChildB {
      static template = xml`<span>b</span>`;
    }
    class Child {
      static template = xml`<ChildA t-if="this.props.child()==='a'"/><ChildB t-else=""/>`;
      static components = { ChildA, ChildB };
      props = useProps();
    }

    class Parent {
      static template = xml`<Child child="() => this.state.child" />`;
      static components = { Child };

      state = proxy({ child: "a" });
    }

    const parent = await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe(`<div>a</div>`);
    parent.state.child = "b";
    await nextTick();
    expect(fixture.innerHTML).toBe(`<span>b</span>`);
  });

  test("three level of components with collapsing root nodes", async () => {
    class GrandChild {
      static template = xml`<div>2</div>`;
    }
    class Child {
      static components = { GrandChild };
      static template = xml`<GrandChild/>`;
    }
    class Parent {
      static components = { Child };
      static template = xml`<Child></Child>`;
    }

    await mount(Parent, fixture);

    expect(fixture.innerHTML).toBe("<div>2</div>");
  });

  test("do not remove previously rendered dom if not necessary", async () => {
    class SomeComponent {
      title = signal<string | undefined>(undefined);
      static template = xml`<div t-att-title="this.title()"/>`;
    }
    const widget = await mount(SomeComponent, fixture);
    expect(fixture.innerHTML).toBe(`<div></div>`);
    fixture.querySelector("div")!.appendChild(document.createElement("span"));
    expect(fixture.innerHTML).toBe(`<div><span></span></div>`);
    widget.title.set("ok");
    await nextTick();
    expect(fixture.innerHTML).toBe(`<div title="ok"><span></span></div>`);
  });

  test("do not remove previously rendered dom if not necessary, variation", async () => {
    class SomeComponent {
      static template = xml`<div><h1>h1</h1><span><t t-out="this.state.value"/></span></div>`;
      state = proxy({ value: 1 });
    }
    const comp = await mount(SomeComponent, fixture);
    expect(fixture.innerHTML).toBe(`<div><h1>h1</h1><span>1</span></div>`);
    fixture.querySelector("h1")!.appendChild(document.createElement("p"));
    expect(fixture.innerHTML).toBe("<div><h1>h1<p></p></h1><span>1</span></div>");

    comp.state.value++;
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><h1>h1<p></p></h1><span>2</span></div>");
  });

  test("reconciliation alg is not confused in some specific situation", async () => {
    // in this test, we set t-key to 4 because it was in conflict with the
    // template id corresponding to the first child.
    class Child {
      static template = xml`<span>child</span>`;
    }

    class Parent {
      static template = xml`
        <div>
            <Child />
            <Child t-key="4"/>
        </div>
      `;
      static components = { Child };
    }

    await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div><span>child</span><span>child</span></div>");
  });

  test("same t-keys in two different places", async () => {
    class Child {
      static template = xml`<span><t t-out="this.props.blip"/></span>`;
      props = useProps();
    }

    class Parent {
      static template = xml`
        <div>
            <div><Child t-key="1" blip="'1'"/></div>
            <div><Child t-key="1" blip="'2'"/></div>
        </div>`;
      static components = { Child };
    }

    await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div><div><span>1</span></div><div><span>2</span></div></div>");
  });

  test("t-key on a component with t-if, and a sibling component", async () => {
    class Child {
      static template = xml`<span>child</span>`;
    }

    class Parent {
      static template = xml`
        <div>
          <Child t-if="false" t-key="'str'"/>
          <Child/>
        </div>`;
      static components = { Child };
    }

    await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div><span>child</span></div>");
  });

  test("widget after a t-foreach", async () => {
    class SomeComponent {
      static template = xml`<div/>`;
    }

    class Test {
      static template = xml`<div><t t-foreach="Array(2)" t-as="elem" t-key="elem_index">txt</t><SomeComponent/></div>`;
      static components = { SomeComponent };
    }

    await mount(Test, fixture);
    expect(fixture.innerHTML).toBe("<div>txttxt<div></div></div>");
  });

  test("t-if works with t-component", async () => {
    class Child {
      static template = xml`<span>hey</span>`;
    }
    class Parent {
      static template = xml`<div><Child t-if="this.state.flag"/></div>`;
      static components = { Child };
      state = proxy({ flag: true });
    }

    const parent = await mount(Parent, fixture);

    expect(fixture.innerHTML).toBe("<div><span>hey</span></div>");

    parent.state.flag = false;
    await nextTick();
    expect(fixture.innerHTML).toBe("<div></div>");

    parent.state.flag = true;
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><span>hey</span></div>");
  });

  test("t-else works with t-component", async () => {
    class Child {
      static template = xml`<span>hey</span>`;
    }

    class Parent {
      static template = xml`
        <div>
          <div t-if="this.state.flag">somediv</div>
          <Child t-else=""/>
        </div>`;
      static components = { Child };
      state = proxy({ flag: true });
    }

    const parent = await mount(Parent, fixture);

    expect(fixture.innerHTML).toBe("<div><div>somediv</div></div>");

    parent.state.flag = false;
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><span>hey</span></div>");
  });

  test("t-elif works with t-component", async () => {
    class Child {
      static template = xml`<span>hey</span>`;
    }

    class Parent {
      static template = xml`
        <div>
          <div t-if="this.state.flag">somediv</div>
          <Child t-elif="!this.state.flag" />
        </div>`;
      static components = { Child };
      state = proxy({ flag: true });
    }

    const parent = await mount(Parent, fixture);

    expect(fixture.innerHTML).toBe("<div><div>somediv</div></div>");

    parent.state.flag = false;
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><span>hey</span></div>");
  });

  test("t-else with empty string works with t-component", async () => {
    class Child {
      static template = xml`<span>hey</span>`;
    }

    class Parent {
      static template = xml`
        <div>
          <div t-if="this.state.flag">somediv</div>
          <Child t-else="" />
        </div>`;
      static components = { Child };
      state = proxy({ flag: true });
    }

    const parent = await mount(Parent, fixture);

    expect(fixture.innerHTML).toBe("<div><div>somediv</div></div>");

    parent.state.flag = false;
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><span>hey</span></div>");
  });

  test("sub components between t-ifs", async () => {
    // this confuses the patching algorithm...
    class Child {
      static template = xml`<span>child</span>`;
      scope = useScope();
    }

    class Parent {
      static template = xml`
        <div>
          <h1 t-if="this.state.flag">hey</h1>
          <h2 t-else="">noo</h2>
          <span><Child/></span>
          <t t-if="this.state.flag"><span>test</span></t>
        </div>`;
      static components = { Child };
      state = proxy({ flag: false });
    }
    const parent = await mount(Parent, fixture);
    const child = children(parent)[0] as any;
    expect(fixture.innerHTML).toBe(`<div><h2>noo</h2><span><span>child</span></span></div>`);

    parent.state.flag = true;
    await nextTick();
    expect(children(parent)[0]).toBe(child);
    expect(child.scope.isDestroyed()).toBe(false);
    expect(fixture.innerHTML).toBe(
      `<div><h1>hey</h1><span><span>child</span></span><span>test</span></div>`
    );
  });

  test("list of two sub components inside other nodes", async () => {
    class SubWidget {
      static template = xml`<span>asdf</span>`;
    }
    class Parent {
      static template = xml`
      <div>
          <div t-foreach="this.state.blips" t-as="blip" t-key="blip.id">
              <SubWidget />
              <SubWidget />
          </div>
      </div>`;
      static components = { SubWidget };
      state = proxy({ blips: [{ a: "a", id: 1 }] });
    }
    await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div><div><span>asdf</span><span>asdf</span></div></div>");
  });
  // TODO: rename
  test("updating widget immediately", async () => {
    // in this situation, we protect against a bug that occurred: because of the
    // interplay between components and vnodes, a sub widget vnode was patched
    // twice.
    class Child {
      static template = xml`<span>abc<t t-if="this.props.flag()">def</t></span>`;
      props = useProps();
    }
    class Parent {
      static template = xml`<Child flag="() => this.state.flag"/>`;
      static components = { Child };
      state = proxy({ flag: false });
    }

    const parent = await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<span>abc</span>");
    parent.state.flag = true;
    await nextTick();
    expect(fixture.innerHTML).toBe("<span>abcdef</span>");
  });

  test("can inject values in tagged templates", async () => {
    const SUBTEMPLATE = xml`<span><t t-out="this.state.n"/></span>`;
    class Parent {
      static template = xml`<t t-call="${SUBTEMPLATE}"/>`;
      state = proxy({ n: 42 });
    }

    await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<span>42</span>");
  });

  // Depends on t-props
  test("update a reader on a component without its own element", async () => {
    class Custom {
      static template = xml`
        <div class="widget-subkey">
          <t t-out="this.props.key"/>__<t t-out="this.props.subKey"/>
        </div>`;
      props = useProps();
    }
    class Child {
      static components = { Custom };
      static template = xml`
        <Custom
          t-key="this.props.subKey()"
          key="this.props.key"
          subKey="this.props.subKey()"/>`;
      props = useProps();
    }

    class Parent {
      static components = { Child };
      static template = xml`
        <div>
          <Child t-key="this.childProps.key" key="this.childProps.key" subKey="() => this.childProps.subKey"/>
        </div>`;
      childProps = proxy({
        key: 1,
        subKey: 1,
      });
    }
    const parent = await mount(Parent, fixture);
    expect(fixture.textContent!.trim()).toBe("1__1");

    // First step: change the Custom's instance
    Object.assign(parent.childProps, {
      subKey: 2,
    });
    await nextTick();
    expect(fixture.textContent!.trim()).toBe("1__2");

    // Second step, change both Child's and Custom's instance
    Object.assign(parent.childProps, {
      key: 2,
      subKey: 3,
    });
    await nextTick();
    expect(fixture.textContent!.trim()).toBe("2__3");
  });

  test("component children doesn't leak (if case)", async () => {
    class Child {
      static template = xml`<div />`;
      setup() {
        useLogLifecycle();
      }
    }
    class Parent {
      static components = { Child };
      static template = xml`<Child t-if="this.ifVar()" />`;
      ifVar = signal(true);
    }

    const parent = await mount(Parent, fixture);
    expect(children(parent).length).toStrictEqual(1);
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Child:setup",
        "Child:mounted",
      ]
    `);

    parent.ifVar.set(false);
    await nextTick();
    expect(children(parent).length).toStrictEqual(0);
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Child:willDestroy",
      ]
    `);
  });

  test("component children doesn't leak (t-key case)", async () => {
    // This test should encompass the t-foreach and t-call cases too (because they also use a flavor of some key)
    class Child {
      static template = xml`<div />`;
      setup() {
        useLogLifecycle();
      }
    }
    class Parent {
      static components = { Child };
      static template = xml`<Child t-key="this.keyVar()" />`;
      keyVar = signal(1);
    }

    const parent = await mount(Parent, fixture);
    expect(children(parent).length).toStrictEqual(1);
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Child:setup",
        "Child:mounted",
      ]
    `);

    parent.keyVar.set(2);
    await nextTick();
    expect(children(parent).length).toStrictEqual(1);
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Child:setup",
        "Child:willDestroy",
        "Child:mounted",
      ]
    `);
  });

  test("GrandChild display is controlled by its GrandParent", async () => {
    class GrandChild {
      static template = xml`<div />`;
      setup() {
        useLogLifecycle();
      }
    }

    class Child {
      static components = { GrandChild };
      static template = xml`<GrandChild t-if="this.props.displayGrandChild()" />`;
      props = useProps();
    }

    class Parent {
      static template = xml`<t t-component="this.myComp" displayGrandChild="this.displayGrandChild"/>`;
      myComp = Child;
      displayGrandChild = signal(true);
    }

    const parent = await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div></div>");
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "GrandChild:setup",
        "GrandChild:mounted",
      ]
    `);

    parent.displayGrandChild.set(false);
    await nextTick();
    expect(fixture.innerHTML).toBe("");

    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "GrandChild:willDestroy",
      ]
    `);
  });

  test("provide extends the explicit scope of a root", async () => {
    class PluginA {
      name = "A";
    }
    class PluginB {
      name = "B";
    }

    class Child {
      static template = xml`<t t-out="this.a.name"/> - <t t-out="this.b.name"/>`;
      a = use(PluginA);
      b = use(PluginB);
    }

    class Root {
      static template = xml`<Child/>`;
      static components = { Child };
      setup() {
        provide([PluginB]);
      }
    }

    const app = new App();
    const scope = new Scope(app, app.scope);
    scope.provide([PluginA]);
    await app.createRoot(Root, { scope }).mount(fixture);
    expect(fixture.textContent).toBe("A - B");
    app.destroy();
    scope.destroy();
  });
});

describe("mount targets", () => {
  test("can mount a component (with position='first-child')", async () => {
    class Root {
      static template = xml`<div>app</div>`;
    }
    const span = document.createElement("span");
    fixture.appendChild(span);
    await mount(Root, fixture, { position: "first-child" });
    expect(fixture.innerHTML).toBe("<div>app</div><span></span>");
  });

  test("can mount a component (with default position='last-child')", async () => {
    class Root {
      static template = xml`<div>app</div>`;
    }
    const span = document.createElement("span");
    fixture.appendChild(span);
    await mount(Root, fixture, { position: "last-child" });
    expect(fixture.innerHTML).toBe("<span></span><div>app</div>");
  });

  test("mount function: can mount a component (with default position='last-child')", async () => {
    class Root {
      static template = xml`<div>app</div>`;
    }
    const span = document.createElement("span");
    fixture.appendChild(span);
    await mount(Root, fixture, { position: "last-child" });
    expect(fixture.innerHTML).toBe("<span></span><div>app</div>");
  });

  test("default mount option is 'last-child'", async () => {
    class Root {
      static template = xml`<div>app</div>`;
    }
    const span = document.createElement("span");
    fixture.appendChild(span);
    await mount(Root, fixture);
    expect(fixture.innerHTML).toBe("<span></span><div>app</div>");
  });
});

describe("support svg components", () => {
  test("add proper namespace to svg", async () => {
    class GComp {
      static template = xml`
        <g>
            <circle cx="50" cy="50" r="4" stroke="green" stroke-width="1" fill="yellow"/>
        </g>`;
    }

    class Svg {
      static template = xml`
        <svg>
            <GComp/>
        </svg>`;
      static components = { GComp };
    }
    await mount(Svg, fixture);

    expect(fixture.innerHTML).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg"><g xmlns="http://www.w3.org/2000/svg"><circle cx="50" cy="50" r="4" stroke="green" stroke-width="1" fill="yellow"></circle></g></svg>'
    );
  });
});

describe("t-out in components", () => {
  test("update properly on state changes", async () => {
    class Test {
      static template = xml`<div><t t-out="this.state.value"/></div>`;
      state = proxy({ value: markup("<b>content</b>") });
    }
    const component = await mount(Test, fixture);

    markup("prout");
    expect(fixture.innerHTML).toBe("<div><b>content</b></div>");

    component.state.value = markup("<span>other content</span>");
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><span>other content</span></div>");
  });

  test("can render list of t-out ", async () => {
    class Test {
      static template = xml`
        <div>
            <t t-foreach="this.state.items" t-as="item" t-key="item">
            <t t-out="item"/>
            </t>
        </div>`;
      state = proxy({
        items: [markup("<b>one</b>"), markup("<b>two</b>"), markup("<b>tree</b>")],
      });
    }
    await mount(Test, fixture);

    expect(fixture.innerHTML).toBe("<div><b>one</b><b>two</b><b>tree</b></div>");
  });

  test("can switch the contents of two t-out repeatedly", async () => {
    class Test {
      static template = xml`
        <t t-out="this.state.a"/>
        <t t-out="this.state.b"/>
      `;
      state = proxy({
        a: markup("<div>1</div>"),
        b: markup("<div>2</div>"),
      });

      reverse() {
        const { state } = this;
        [state.a, state.b] = [state.b, state.a];
      }
    }

    const comp = await mount(Test, fixture);
    expect(fixture.innerHTML).toBe("<div>1</div><div>2</div>");
    comp.reverse();
    await nextTick();
    expect(fixture.innerHTML).toBe("<div>2</div><div>1</div>");
    comp.reverse();
    await nextTick();
    expect(fixture.innerHTML).toBe("<div>1</div><div>2</div>");
  });

  test("t-out and updating falsy values, ", async () => {
    class Test {
      static template = xml`<t t-out="this.state.a"/>`;
      state: any = proxy({ a: 0 });
    }

    const comp = await mount(Test, fixture);
    expect(fixture.innerHTML).toBe("0");
    comp.state.a = undefined;
    await nextTick();
    expect(fixture.innerHTML).toBe("");

    comp.state.a = "hello";
    await nextTick();
    expect(fixture.innerHTML).toBe("hello");

    comp.state.a = false;
    await nextTick();
    expect(fixture.innerHTML).toBe("false");
  });
});
