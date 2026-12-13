import { readOwner } from "@odoo/owl-core";
import { ComponentNode } from "../../src/component_node";
import {
  App,
  computed,
  effect,
  getScope,
  onCleanup,
  onError,
  Scope,
  signal,
  use,
  useProps,
  useScope,
  xml,
} from "../../src";
import { Branch } from "../../src/rendering/content";
import { makeDeferred, makeTestFixture, nextTick } from "../helpers";

test("ordinary children share the render owner and keep distinct injection contexts", async () => {
  const events: string[] = [];
  class Label {
    static template = xml`<i t-out="this.value()"/>`;
    item = use(Item);
    value = computed(() => this.item.props.name + this.item.count());
    setup() {
      effect(() => {
        events.push(this.value());
      });
      onCleanup(() => events.push("label " + this.item.props.name));
    }
  }
  class Item {
    static components = { Label };
    static template = xml`<Label/>`;
    props = useProps(["name"]);
    count = signal(0);
    setup() {
      items.push(this);
      onCleanup(() => events.push("item " + this.props.name));
    }
  }
  const items: Item[] = [];
  class Root {
    static components = { Item };
    static template = xml`<Item name="'A'"/><Item name="'B'"/>`;
  }
  const app = new App();
  const root = app.createRoot(Root);
  const fixture = makeTestFixture();
  await root.mount(fixture);
  expect(root.node!.children).toBeUndefined();
  expect(fixture.textContent).toBe("A0B0");
  items[1].count.set(1);
  await nextTick();
  expect(fixture.textContent).toBe("A0B1");
  app.destroy();
  items[0].count.set(1);
  await nextTick();
  expect(events).toEqual(["A0", "B0", "B1", "label B", "item B", "label A", "item A"]);
});

test("capture depends on the current invocation, even after patching setup", async () => {
  const scopes: Scope[] = [];
  const cleanup = vi.fn();
  class Item {
    static template = xml`<i t-out="this.id"/>`;
    id = useProps(["id"]).id;
    scope = this.id > 1 ? getScope() : null;
    setup() {
      if (this.scope) scopes.push(this.scope);
    }
  }
  class Root {
    static components = { Item };
    static template = xml`<Item t-foreach="this.ids()" t-as="id" t-key="id" id="id"/>`;
    ids = signal([1, 2, 3]);
  }
  const app = new App();
  const root = app.createRoot(Root);
  const screen = await root.mount(makeTestFixture());
  const rows = [...(root.node!.children as Set<Branch>)];
  expect(rows).toHaveLength(3);
  expect(rows[0].children).toBeUndefined();
  expect(scopes).toHaveLength(2);
  expect(scopes[0]).not.toBe(scopes[1]);
  Item.prototype.setup = function () {
    onCleanup(() => cleanup(this.id));
  };
  screen.ids.set([3, 1, 4]);
  await nextTick();
  expect(scopes[0].isDestroyed()).toBe(true);
  expect(scopes[1].isDestroyed()).toBe(false);
  screen.ids.set([3, 1]);
  await nextTick();
  expect(cleanup).toHaveBeenCalledExactlyOnceWith(4);
  app.destroy();
  expect(scopes[1].isDestroyed()).toBe(true);
});

test("a removed shared branch ignores late event errors while its host survives", async () => {
  const request = makeDeferred<void>();
  const failed = vi.fn();
  const run = vi.fn(() => request);
  class Button {
    static template = xml`<button t-on-click="this.run"/>`;
    run = run;
  }
  class Root {
    static components = { Button };
    static template = xml`<Button t-if="this.show()"/>`;
    show = signal(true);
    setup() {
      onError(failed);
    }
  }
  const app = new App();
  const fixture = makeTestFixture();
  const root = await app.createRoot(Root).mount(fixture);
  const button = fixture.querySelector("button")!;
  button.click();
  root.show.set(false);
  await nextTick();
  request.reject(new Error("late"));
  fixture.appendChild(button);
  button.click();
  await nextTick();
  expect(run).toHaveBeenCalledTimes(1);
  expect(failed).not.toHaveBeenCalled();
  app.destroy();
});

test("a captured scope's outer lifetime ends with its branch", async () => {
  let scope!: Scope;
  class Leaf {
    static template = xml`<i/>`;
    setup() {
      scope = useScope();
    }
  }
  const click = vi.fn();
  class Parent {
    static components = { Leaf };
    static template = xml`<button t-on-click="this.click"><Leaf/></button>`;
    click = click;
  }
  class Root {
    static components = { Parent };
    static template = xml`<Parent t-if="this.show()"/>`;
    show = signal(true);
  }
  const app = new App();
  const fixture = makeTestFixture();
  const screen = await app.createRoot(Root).mount(fixture);
  const parent = scope.outer!;
  expect(parent.run(useScope)).toBe(parent);
  fixture.querySelector("button")!.click();
  expect(click).toHaveBeenCalledTimes(1);
  expect(parent.instance).toBeInstanceOf(Parent);
  const released = vi.fn();
  parent.onDestroy(released);
  screen.show.set(false);
  await nextTick();
  expect(released).toHaveBeenCalledTimes(1);
  expect(() => parent.run(() => {})).toThrow(/destroyed scope/);
  app.destroy();
});

test("a scoped provider can keep the consumer until its row leaves", async () => {
  const released: number[] = [];
  class Service {
    static scoped(_service: Service, consumer: Scope) {
      return (id: number) => consumer.onDestroy(() => released.push(id));
    }
  }
  class Item {
    static template = xml`<li t-out="this.id"/>`;
    id = useProps(["id"]).id;
    setup() {
      use(Service)(this.id);
    }
  }
  class Root {
    static components = { Item };
    static template = xml`<ul><Item t-foreach="this.ids()" t-as="id" t-key="id" id="id"/></ul>`;
    ids = signal([1, 2]);
  }
  const app = new App({ providers: [Service] });
  const screen = await app.createRoot(Root).mount(makeTestFixture());
  screen.ids.set([2]);
  await nextTick();
  expect(released).toEqual([1]);
  app.destroy();
  expect(released).toEqual([1, 2]);
});

test("a shared child routes errors through the nearest installed boundary", async () => {
  const failed = vi.fn();
  const outer = vi.fn();
  const error = new Error("failed");
  class Button {
    static template = xml`<button t-on-click="this.click"/>`;
    click() {
      throw error;
    }
  }
  class Wrapper {
    static components = { Button };
    static template = xml`<Button/>`;
  }
  class Boundary {
    static components = { Wrapper };
    static template = xml`<Wrapper/>`;
    setup() {
      onError(failed);
    }
  }
  class Root {
    static components = { Boundary };
    static template = xml`<Boundary/>`;
    setup() {
      onError(outer);
    }
  }
  const app = new App();
  const fixture = makeTestFixture();
  const root = app.createRoot(Root);
  await root.mount(fixture);
  fixture.querySelector("button")!.click();
  expect(failed).toHaveBeenCalledExactlyOnceWith(error);
  expect(outer).not.toHaveBeenCalled();
  app.destroy();
});

test("a props-only child renders and updates without a component node", async () => {
  const calls: string[] = [];
  class Label {
    static template = xml`<i t-out="this.props.text()"/>`;
    props = useProps(["text"]);
    setup() {
      expect(readOwner()).not.toBeInstanceOf(ComponentNode);
      calls.push(this.props.text());
    }
  }
  class Root {
    static components = { Label };
    static template = xml`<Label text="this.first"/><Label text="this.last"/>`;
    first = signal("a");
    last = signal("b");
  }
  const render = vi.spyOn(ComponentNode.prototype, "renderContent");
  const app = new App();
  try {
    const fixture = makeTestFixture();
    const root = await app.createRoot(Root).mount(fixture);
    expect(render).toHaveBeenCalledTimes(1); // Only the root.
    expect(fixture.textContent).toBe("ab");
    root.first.set("c");
    await nextTick();
    expect(fixture.textContent).toBe("cb");
    expect(calls).toEqual(["a", "b"]);
  } finally {
    render.mockRestore();
    app.destroy();
  }
});

test("reentrant construction preserves the active props and publishes the completed instance", async () => {
  const app = new App();
  const log: string[] = [];
  class Label {
    static template = xml`<i t-out="this.id"/>`;
    id = useProps(["id"]).id;
    scope = this.id === "nested" ? useScope() : null;
    setup() {
      if (this.scope) expect(this.scope.instance).toBe(this);
      if (this.id === "outer") app.createRoot(Nested).prepare();
      log.push(useProps(["id"]).id);
    }
  }
  class Nested {
    static components = { Label };
    static template = xml`<Label id="'nested'"/>`;
  }
  class Root {
    static components = { Label };
    static template = xml`<Label id="'outer'"/><Label id="'sibling'"/>`;
  }
  await app.createRoot(Root).mount(makeTestFixture());
  expect(log).toEqual(["nested", "outer", "sibling"]);
  app.destroy();
});

test("a hook in a leaf template can acquire a stable lifetime during rendering", async () => {
  const scopes: Scope[] = [];
  class Label {
    static template = xml`<i t-ref="this.capture()"/>`;
    el = signal.ref(HTMLElement);
    capture() {
      scopes.push(useScope());
      return this.el;
    }
  }
  class Root {
    static components = { Label };
    static template = xml`<Label t-if="this.show()"/><Label/>`;
    show = signal(true);
  }
  const app = new App();
  const fixture = makeTestFixture();
  const root = await app.createRoot(Root).mount(fixture);
  expect(scopes).toHaveLength(2);
  expect((scopes[0].instance as Label).el()).toBe(fixture.firstChild);
  expect((scopes[1].instance as Label).el()).toBe(fixture.lastChild);
  root.show.set(false);
  await nextTick();
  expect(scopes[0].isDestroyed()).toBe(true);
  expect(scopes[1].isDestroyed()).toBe(false);
  app.destroy();
  expect(scopes[1].isDestroyed()).toBe(true);
});
