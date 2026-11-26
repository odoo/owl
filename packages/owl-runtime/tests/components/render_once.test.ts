import {
  Component,
  ErrorBoundary,
  mount,
  onMounted,
  onWillDestroy,
  onWillStart,
  onWillUnmount,
  onWillUpdateProps,
  Portal,
  proxy,
  signal,
  t,
  useProps,
  xml,
} from "../../src";
import { makeDeferred, makeTestFixture, nextTick } from "../helpers";

// -----------------------------------------------------------------------------
// render once: templates are instantiated once, render effects update the dom
// -----------------------------------------------------------------------------

let fixture: HTMLElement;

beforeEach(() => {
  fixture = makeTestFixture();
});

describe("render once", () => {
  test("an update changes the existing dom", async () => {
    class Root extends Component {
      static template = xml`<div class="root"><span t-out="this.count()"/></div>`;
      count = signal(0);
    }
    const root = await mount(Root, fixture);
    const div = fixture.firstElementChild!;
    const span = div.firstElementChild!;

    root.count.set(1);
    await nextTick();
    expect(fixture.innerHTML).toBe('<div class="root"><span>1</span></div>');
    expect(fixture.firstElementChild).toBe(div);
    expect(div.firstElementChild).toBe(span);
  });

  test("updates are applied in the next microtask", async () => {
    class Root extends Component {
      static template = xml`<span t-out="this.count()"/>`;
      count = signal(0);
    }
    const root = await mount(Root, fixture);
    root.count.set(1);
    expect(fixture.innerHTML).toBe("<span>0</span>");
    await Promise.resolve();
    expect(fixture.innerHTML).toBe("<span>1</span>");
  });

  test("a change only re-runs the blocks that read it", async () => {
    let aReads = 0;
    let bReads = 0;
    class Root extends Component {
      static template = xml`<p t-att-title="this.readA()"/><p t-att-title="this.readB()"/>`;
      a = signal("a");
      b = signal("b");
      readA() {
        aReads++;
        return this.a();
      }
      readB() {
        bReads++;
        return this.b();
      }
    }
    const root = await mount(Root, fixture);
    expect([aReads, bReads]).toEqual([1, 1]);

    root.a.set("A");
    await nextTick();
    expect(fixture.innerHTML).toBe('<p title="A"></p><p title="b"></p>');
    expect([aReads, bReads]).toEqual([2, 1]);
  });

  test("a prop change updates the child in place", async () => {
    const steps: string[] = [];
    class Child extends Component {
      static template = xml`<span t-out="this.props.value"/>`;
      props = useProps({ value: t.number() });
      setup() {
        steps.push("setup");
        onMounted(() => steps.push("mounted"));
      }
    }
    class Parent extends Component {
      static template = xml`<div><Child value="this.value()"/></div>`;
      static components = { Child };
      value = signal(1);
    }
    const parent = await mount(Parent, fixture);
    const span = fixture.querySelector("span");

    parent.value.set(2);
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><span>2</span></div>");
    expect(fixture.querySelector("span")).toBe(span);
    expect(steps).toEqual(["setup", "mounted"]);
  });

  test("a t-if runs before what it contains", async () => {
    // the span reads `user().name`: if it updated before the t-if discards it,
    // it would read the name of null
    class Root extends Component {
      static template = xml`<t t-if="this.user() and this.visible()"><span t-out="this.user().name"/></t>`;
      user = signal<{ name: string } | null>({ name: "Alice" });
      visible = signal(1);
    }
    const root = await mount(Root, fixture);
    expect(fixture.innerHTML).toBe("<span>Alice</span>");

    // the t-if re-runs and keeps its branch: it now subscribes to `user` after
    // the span, so the order in which they are notified no longer helps
    root.visible.set(2);
    await nextTick();
    expect(fixture.innerHTML).toBe("<span>Alice</span>");

    root.user.set(null);
    await nextTick();
    expect(fixture.innerHTML).toBe("");

    root.user.set({ name: "Bob" });
    await nextTick();
    expect(fixture.innerHTML).toBe("<span>Bob</span>");
  });

  test("toggling a t-if creates and destroys the component", async () => {
    const steps: string[] = [];
    let id = 0;
    class Child extends Component {
      static template = xml`<b>child</b>`;
      id = ++id;
      setup() {
        steps.push(`setup ${this.id}`);
        onMounted(() => steps.push(`mounted ${this.id}`));
        onWillUnmount(() => steps.push(`willUnmount ${this.id}`));
        onWillDestroy(() => steps.push(`willDestroy ${this.id}`));
      }
    }
    class Parent extends Component {
      static template = xml`<div><Child t-if="this.show()"/></div>`;
      static components = { Child };
      show = signal(true);
    }
    const parent = await mount(Parent, fixture);
    expect(steps.splice(0)).toEqual(["setup 1", "mounted 1"]);

    parent.show.set(false);
    await nextTick();
    expect(fixture.innerHTML).toBe("<div></div>");
    expect(steps.splice(0)).toEqual(["willUnmount 1", "willDestroy 1"]);

    parent.show.set(true);
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><b>child</b></div>");
    expect(steps.splice(0)).toEqual(["setup 2", "mounted 2"]);
  });

  test("a keyed t-foreach moves the existing rows", async () => {
    class Root extends Component {
      static template = xml`
        <ul>
          <t t-foreach="this.items" t-as="item" t-key="item.id">
            <li t-out="item.text"/>
          </t>
        </ul>`;
      items = proxy([
        { id: 1, text: "a" },
        { id: 2, text: "b" },
        { id: 3, text: "c" },
      ]);
    }
    const root = await mount(Root, fixture);
    const [a, b, c] = fixture.querySelectorAll("li");

    root.items.reverse();
    await nextTick();
    expect(fixture.innerHTML).toBe("<ul><li>c</li><li>b</li><li>a</li></ul>");
    let lis = fixture.querySelectorAll("li");
    expect(lis[0]).toBe(c);
    expect(lis[1]).toBe(b);
    expect(lis[2]).toBe(a);

    root.items.splice(1, 1);
    await nextTick();
    lis = fixture.querySelectorAll("li");
    expect(lis.length).toBe(2);
    expect(lis[0]).toBe(c);
    expect(lis[1]).toBe(a);

    root.items[0].text = "C";
    await nextTick();
    expect(fixture.innerHTML).toBe("<ul><li>C</li><li>a</li></ul>");
    expect(fixture.querySelector("li")).toBe(c);
  });

  test("a kept row reads the new item of its key", async () => {
    class Root extends Component {
      static template = xml`
        <ul>
          <t t-foreach="this.items()" t-as="item" t-key="item.id">
            <li t-out="item.text + item_index"/>
          </t>
        </ul>`;
      items = signal([
        { id: 1, text: "a" },
        { id: 2, text: "b" },
      ]);
    }
    const root = await mount(Root, fixture);
    const [first, second] = fixture.querySelectorAll("li");

    root.items.set([
      { id: 2, text: "B" },
      { id: 1, text: "A" },
    ]);
    await nextTick();
    expect(fixture.innerHTML).toBe("<ul><li>B0</li><li>A1</li></ul>");
    const lis = fixture.querySelectorAll("li");
    expect(lis[0]).toBe(second);
    expect(lis[1]).toBe(first);
  });

  test("a write made while a region creates its content is not lost", async () => {
    // the child is created by the t-if's render effect, and its setup writes
    // the signal that effect just read
    class Child extends Component {
      static template = xml`child`;
      props = useProps({ onReady: t.function() });
      setup() {
        this.props.onReady();
      }
    }
    class Parent extends Component {
      static template = xml`
        <t t-if="!this.ready()"><Child onReady="() => this.ready.set(true)"/></t>
        <t t-else="">ready</t>`;
      static components = { Child };
      ready = signal(false);
    }
    await mount(Parent, fixture);
    await nextTick();
    expect(fixture.innerHTML).toBe("ready");
  });
});

describe("onWillStart", () => {
  test("the initial mount waits for the whole tree", async () => {
    const def = makeDeferred();
    class Child extends Component {
      static template = xml`<b>child</b>`;
      setup() {
        onWillStart(() => def);
      }
    }
    class Parent extends Component {
      static template = xml`<div><Child/></div>`;
      static components = { Child };
    }
    const promise = mount(Parent, fixture);
    await nextTick();
    expect(fixture.innerHTML).toBe("");

    def.resolve();
    await promise;
    expect(fixture.innerHTML).toBe("<div><b>child</b></div>");
  });

  test("a new branch is inserted once its components are ready", async () => {
    const steps: string[] = [];
    const def = makeDeferred();
    class A extends Component {
      static template = xml`<i>a</i>`;
      setup() {
        onWillUnmount(() => steps.push("A willUnmount"));
        onWillDestroy(() => steps.push("A willDestroy"));
      }
    }
    class B extends Component {
      static template = xml`<b>b</b>`;
      setup() {
        onWillStart(() => def);
        onMounted(() => steps.push(`B mounted: ${fixture.innerHTML}`));
      }
    }
    class Parent extends Component {
      static template = xml`<div><A t-if="!this.flag()"/><B t-else=""/></div>`;
      static components = { A, B };
      flag = signal(false);
    }
    const parent = await mount(Parent, fixture);
    parent.flag.set(true);
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><i>a</i></div>");
    expect(steps).toEqual([]);

    def.resolve();
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><b>b</b></div>");
    expect(steps).toEqual(["A willUnmount", "A willDestroy", "B mounted: <div><b>b</b></div>"]);
  });

  test("the dom of a component waits for its transition", async () => {
    const steps: string[] = [];
    const def = makeDeferred();
    class Child extends Component {
      static template = xml`<b>child</b>`;
      setup() {
        onWillStart(() => def);
        // the whole update is applied before the new components are mounted
        onMounted(() => steps.push(fixture.innerHTML));
      }
    }
    class Parent extends Component {
      static template = xml`
        <div><p t-out="this.count()"/><Child t-if="this.flag()"/></div>`;
      static components = { Child };
      flag = signal(false);
      count = signal(0);
    }
    const parent = await mount(Parent, fixture);
    parent.flag.set(true);
    parent.count.set(1);
    await nextTick();
    parent.count.set(2);
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><p>0</p></div>");

    def.resolve();
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><p>2</p><b>child</b></div>");
    expect(steps).toEqual(["<div><p>2</p><b>child</b></div>"]);
  });

  test("an async onWillUpdateProps delays the update of its parent", async () => {
    const def = makeDeferred();
    class Child extends Component {
      static template = xml`<b t-out="this.props.value"/>`;
      props = useProps({ value: t.number() });
      setup() {
        onWillUpdateProps(() => def);
      }
    }
    class Parent extends Component {
      static template = xml`<div><p t-out="this.value()"/><Child value="this.value()"/></div>`;
      static components = { Child };
      value = signal(0);
    }
    const parent = await mount(Parent, fixture);
    parent.value.set(1);
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><p>0</p><b>0</b></div>");

    def.resolve();
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><p>1</p><b>1</b></div>");
  });

  test("an update waits for the async onWillUpdateProps of a grandchild", async () => {
    const def = makeDeferred();
    class GrandChild extends Component {
      static template = xml`<b t-out="this.props.value"/>`;
      props = useProps({ value: t.number() });
      setup() {
        onWillUpdateProps(() => def);
      }
    }
    class Child extends Component {
      static template = xml`<i t-out="this.props.value"/><GrandChild value="this.props.value"/>`;
      static components = { GrandChild };
      props = useProps({ value: t.number() });
    }
    class Parent extends Component {
      static template = xml`<div><p t-out="this.value()"/><Child value="this.value()"/></div>`;
      static components = { Child };
      value = signal(0);
    }
    const parent = await mount(Parent, fixture);
    parent.value.set(1);
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><p>0</p><i>0</i><b>0</b></div>");

    def.resolve();
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><p>1</p><i>1</i><b>1</b></div>");
  });

  test("the children of a waiting component are waited for too", async () => {
    const steps: string[] = [];
    const defChild = makeDeferred();
    const defGrandChild = makeDeferred();
    class GrandChild extends Component {
      static template = xml`<b>grandchild</b>`;
      setup() {
        onWillStart(() => defGrandChild);
        onMounted(() => steps.push("GrandChild mounted"));
      }
    }
    class Child extends Component {
      static template = xml`<p>child<GrandChild/></p>`;
      static components = { GrandChild };
      setup() {
        onWillStart(() => defChild);
        onMounted(() => steps.push("Child mounted"));
      }
    }
    class Parent extends Component {
      static template = xml`<div>a<Child t-if="this.show()"/></div>`;
      static components = { Child };
      show = signal(false);
    }
    const parent = await mount(Parent, fixture);
    parent.show.set(true);
    await nextTick();
    defChild.resolve();
    await nextTick();
    expect(fixture.innerHTML).toBe("<div>a</div>");
    expect(steps).toEqual([]);

    defGrandChild.resolve();
    await nextTick();
    expect(fixture.innerHTML).toBe("<div>a<p>child<b>grandchild</b></p></div>");
    expect(steps).toEqual(["GrandChild mounted", "Child mounted"]);
  });

  test("a waiting content is destroyed if the region changes again", async () => {
    const steps: string[] = [];
    class Child extends Component {
      static template = xml`<b t-out="this.props.value"/>`;
      props = useProps({ value: t.number() });
      setup() {
        const value = this.props.value;
        onWillStart(() => (value === 1 ? makeDeferred() : undefined));
        onMounted(() => steps.push(`mounted ${value}`));
        onWillDestroy(() => steps.push(`willDestroy ${value}`));
      }
    }
    class Parent extends Component {
      static template = xml`<div><Child t-if="this.value()" t-key="this.value()" value="this.value()"/></div>`;
      static components = { Child };
      value = signal(0);
    }
    const parent = await mount(Parent, fixture);
    parent.value.set(1);
    await nextTick();
    expect(fixture.innerHTML).toBe("<div></div>");

    parent.value.set(2);
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><b>2</b></div>");
    expect(steps).toEqual(["willDestroy 1", "mounted 2"]);
  });

  test("going back to the content shown drops the waiting one", async () => {
    const steps: string[] = [];
    class Child extends Component {
      static template = xml`<b>child</b>`;
      setup() {
        onWillStart(() => makeDeferred());
        onWillDestroy(() => steps.push("Child willDestroy"));
      }
    }
    class Parent extends Component {
      static template = xml`<div><Child t-if="this.show()"/><i t-else="">nothing</i></div>`;
      static components = { Child };
      show = signal(false);
    }
    const parent = await mount(Parent, fixture);
    const i = fixture.querySelector("i");
    parent.show.set(true);
    await nextTick();
    parent.show.set(false);
    await nextTick();
    expect(steps).toEqual(["Child willDestroy"]);
    expect(fixture.innerHTML).toBe("<div><i>nothing</i></div>");
    expect(fixture.querySelector("i")).toBe(i);
  });

  test("the new contents of a component are inserted together", async () => {
    const defA = makeDeferred();
    const defB = makeDeferred();
    class A extends Component {
      static template = xml`<i>a</i>`;
      setup() {
        onWillStart(() => defA);
      }
    }
    class B extends Component {
      static template = xml`<b>b</b>`;
      setup() {
        onWillStart(() => defB);
      }
    }
    class Parent extends Component {
      static template = xml`<div><A t-if="this.a()"/><B t-if="this.b()"/><p t-if="this.c()">c</p></div>`;
      static components = { A, B };
      a = signal(false);
      b = signal(false);
      c = signal(false);
    }
    const parent = await mount(Parent, fixture);
    parent.a.set(true);
    await nextTick();
    parent.b.set(true);
    parent.c.set(true);
    await nextTick();
    defB.resolve();
    await nextTick();
    expect(fixture.innerHTML).toBe("<div></div>");

    defA.resolve();
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><i>a</i><b>b</b><p>c</p></div>");
  });

  test("a list update waits for its new rows", async () => {
    const steps: string[] = [];
    const def = makeDeferred();
    class Child extends Component {
      static template = xml`<b t-out="this.props.id"/>`;
      props = useProps({ id: t.number() });
      setup() {
        if (this.props.id === 3) {
          onWillStart(() => def);
        }
        onMounted(() => steps.push(`mounted ${this.props.id}`));
      }
    }
    class Parent extends Component {
      static template = xml`
        <ul><li t-foreach="this.state.items" t-as="item" t-key="item.id"><t t-out="item.text"/><Child id="item.id"/></li></ul>`;
      static components = { Child };
      state = proxy({
        items: [
          { id: 1, text: "a" },
          { id: 2, text: "b" },
        ],
      });
    }
    const parent = await mount(Parent, fixture);
    steps.splice(0);
    const lis = [...fixture.querySelectorAll("li")];
    parent.state.items = [
      { id: 3, text: "c" },
      { id: 1, text: "A" },
    ];
    await nextTick();
    expect(fixture.innerHTML).toBe("<ul><li>a<b>1</b></li><li>b<b>2</b></li></ul>");

    def.resolve();
    await nextTick();
    expect(fixture.innerHTML).toBe("<ul><li>c<b>3</b></li><li>A<b>1</b></li></ul>");
    expect(fixture.querySelectorAll("li")[1]).toBe(lis[0]);
    expect(steps).toEqual(["mounted 3"]);
  });

  test("an error boundary in a waiting content shows its fallback when it commits", async () => {
    const def = makeDeferred();
    const defOk = makeDeferred();
    class Boom extends Component {
      static template = xml`<b>boom</b>`;
      setup() {
        onWillStart(() => def);
      }
    }
    class Ok extends Component {
      static template = xml`<i>ok</i>`;
      setup() {
        onWillStart(() => defOk);
      }
    }
    class Parent extends Component {
      static template = xml`
        <div>
          <t t-if="this.show()">
            <ErrorBoundary><t t-set-slot="fallback">fallback</t><Boom/></ErrorBoundary>
            <Ok/>
          </t>
        </div>`;
      static components = { ErrorBoundary, Boom, Ok };
      show = signal(false);
    }
    const parent = await mount(Parent, fixture);
    parent.show.set(true);
    await nextTick();
    def.reject(new Error("kaboom"));
    await nextTick();
    expect(fixture.innerHTML).toBe("<div></div>");

    defOk.resolve();
    await nextTick();
    expect(fixture.innerHTML).toBe("<div>fallback<i>ok</i></div>");
  });

  test("a portal inserts its content once its components are ready", async () => {
    const def = makeDeferred();
    class Child extends Component {
      static template = xml`<b>child</b>`;
      setup() {
        onWillStart(() => def);
      }
    }
    class Parent extends Component {
      static template = xml`<div><Portal target="'#target'"><p>portal<Child/></p></Portal></div>`;
      static components = { Portal, Child };
    }
    const target = document.createElement("section");
    target.id = "target";
    fixture.appendChild(target);
    await mount(Parent, fixture);
    expect(target.innerHTML).toBe("");

    def.resolve();
    await nextTick();
    expect(target.innerHTML).toBe("<p>portal<b>child</b></p>");
  });

  test("a region in a waiting content is updated right away", async () => {
    const def = makeDeferred();
    class Child extends Component {
      static template = xml`<b>child</b>`;
      setup() {
        onWillStart(() => def);
      }
    }
    class Parent extends Component {
      static template = xml`
        <div><t t-if="this.show()"><Child/><t t-if="this.inner()"><i>inner</i></t></t></div>`;
      static components = { Child };
      show = signal(false);
      inner = signal(false);
    }
    const parent = await mount(Parent, fixture);
    parent.show.set(true);
    await nextTick();
    parent.inner.set(true);
    await nextTick();
    expect(fixture.innerHTML).toBe("<div></div>");

    def.resolve();
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><b>child</b><i>inner</i></div>");
  });

  test("a component destroyed while waiting does not block the initial mount", async () => {
    class Child extends Component {
      static template = xml`<b>child</b>`;
      setup() {
        onWillStart(() => makeDeferred());
      }
    }
    class Parent extends Component {
      static template = xml`<div><Child t-if="this.show()"/></div>`;
      static components = { Child };
      show = signal(true);
      setup() {
        parent = this;
      }
    }
    let parent: Parent;
    const promise = mount(Parent, fixture);
    await nextTick();
    parent!.show.set(false);
    await promise;
    expect(fixture.innerHTML).toBe("<div></div>");
  });
});
