import {
  App,
  effect,
  onCleanup,
  onError,
  Loading,
  computed,
  mount,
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
    class Root {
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
    class Root {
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
    class Root {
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
    class Child {
      static template = xml`<span t-ref="this.el" t-out="this.props.value"/>`;
      el = signal.ref();
      props = useProps({ value: t.number() });
      setup() {
        steps.push("setup");
        effect(() => {
          if (this.el()) steps.push("mounted");
        });
      }
    }
    class Parent {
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
    class Root {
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
    class Child {
      static template = xml`<b t-ref="this.el">child</b>`;
      el = signal.ref();
      id = ++id;
      setup() {
        steps.push(`setup ${this.id}`);
        effect(() => {
          if (this.el()) steps.push(`mounted ${this.id}`);
        });
        onCleanup(() => steps.push(`willDestroy ${this.id}`));
      }
    }
    class Parent {
      static template = xml`<div><Child t-if="this.show()"/></div>`;
      static components = { Child };
      show = signal(true);
    }
    const parent = await mount(Parent, fixture);
    expect(steps.splice(0)).toEqual(["setup 1", "mounted 1"]);

    parent.show.set(false);
    await nextTick();
    expect(fixture.innerHTML).toBe("<div></div>");
    expect(steps.splice(0)).toEqual(["willDestroy 1"]);

    parent.show.set(true);
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><b>child</b></div>");
    expect(steps.splice(0)).toEqual(["setup 2", "mounted 2"]);
  });

  test("a keyed t-foreach moves the existing rows", async () => {
    class Root {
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
    class Root {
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
    class Child {
      static template = xml`child`;
      props = useProps({ onReady: t.function() });
      setup() {
        this.props.onReady();
      }
    }
    class Parent {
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

describe("synchronous setup", () => {
  test("load a dependency once before constructing its consumer", async () => {
    const assets = makeDeferred<string>();
    const load = vi.fn(() => assets);
    const steps: string[] = [];
    class Editor {
      static template = xml`<b t-ref="this.el" t-out="this.props.name"/>`;
      el = signal.ref();
      props = useProps(["library", "name"]);
      setup() {
        steps.push("setup " + this.props.library);
        effect(() => {
          if (this.el()) steps.push("mounted " + fixture.textContent);
        });
      }
    }
    class Root {
      static components = { Loading, Editor };
      static template = xml`<Loading>
        <t t-set-slot="fallback">loading</t>
        <Editor library="this.library()" name="this.name()"/>
      </Loading>`;
      name = signal("initial");
      library = computed(load);
    }
    const root = await mount(Root, fixture);
    expect(fixture.textContent).toBe("loading");
    root.name.set("latest");
    await nextTick();
    expect(steps).toEqual([]);
    assets.resolve("monaco");
    await nextTick();
    expect(steps).toEqual(["setup monaco", "mounted latest"]);
    root.name.set("edited");
    await nextTick();
    expect(fixture.textContent).toBe("edited");
    expect(load).toHaveBeenCalledTimes(1);
    expect(steps).toHaveLength(2);
  });

  test("an async setup fails and releases resources acquired before the await", async () => {
    const cleanup = vi.fn();
    class Invalid {
      async setup() {
        onCleanup(cleanup);
        await Promise.resolve();
        throw new Error("late rejection");
      }
    }
    await expect(mount(Invalid, fixture)).rejects.toThrow("Invalid.setup() must be synchronous");
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(fixture.childNodes).toHaveLength(0);
  });
});

test("a render run owns its nested effects and releases them before retry or removal", async () => {
  const events: string[] = [];
  class Screen {
    static template = xml`<i t-if="this.show()" t-out="this.read()"/>`;
    show = signal(true);
    value = signal(0);
    extra = signal("a");

    read() {
      const value = this.value();
      onCleanup(() => events.push("release " + value));
      effect(() => {
        events.push(value + this.extra());
      });
      return value;
    }
  }
  const screen = await mount(Screen, fixture);
  expect(events).toEqual(["0a"]);
  screen.extra.set("b");
  screen.value.set(1);
  await nextTick();
  expect(events).toEqual(["0a", "release 0", "1b"]);
  screen.show.set(false);
  screen.extra.set("c");
  await nextTick();
  expect(events).toEqual(["0a", "release 0", "1b", "release 1"]);
});

test("a row owns resources created when its template is built, independently of list updates", async () => {
  const events: string[] = [];
  class Screen {
    static template = xml`<i t-foreach="this.ids()" t-as="id" t-key="id" t-ref="this.ref(id)"/>`;
    ids = signal([1, 2]);
    ref(id: number) {
      events.push("create " + id);
      onCleanup(() => events.push("release " + id));
      return signal.ref();
    }
  }
  const app = new App();
  const screen = await app.createRoot(Screen).mount(fixture);
  screen.ids.set([2, 1]);
  await nextTick();
  expect(events).toEqual(["create 1", "create 2"]);
  screen.ids.set([2]);
  await nextTick();
  expect(events).toEqual(["create 1", "create 2", "release 1"]);
  app.destroy();
  expect(events).toEqual(["create 1", "create 2", "release 1", "release 2"]);
});

test("a suspended binding releases partial work before the fallback and owns the retry", async () => {
  const pending = makeDeferred<number>();
  const cleanup = vi.fn();
  class Screen {
    static components = { Loading };
    static template = xml`<Loading><t t-set-slot="fallback">wait</t><i t-out="this.read()"/></Loading>`;
    value = computed(() => pending);
    read() {
      onCleanup(cleanup);
      return this.value();
    }
  }
  const app = new App();
  await app.createRoot(Screen).mount(fixture);
  expect(fixture.textContent).toBe("wait");
  expect(cleanup).toHaveBeenCalledTimes(1);
  pending.resolve(42);
  await nextTick();
  expect(fixture.textContent).toBe("42");
  expect(cleanup).toHaveBeenCalledTimes(1);
  app.destroy();
  expect(cleanup).toHaveBeenCalledTimes(2);
});

test("a throwing cleanup still releases sibling branches and the host", async () => {
  const events: string[] = [];
  class Screen {
    static template = xml`<b t-if="true" t-out="this.first()"/><i t-if="true" t-out="this.second()"/>`;
    setup() {
      onError((error) => events.push(error.message));
      onCleanup(() => events.push("host"));
    }
    first() {
      onCleanup(() => {
        throw new Error("failed");
      });
      return 1;
    }
    second() {
      onCleanup(() => events.push("second"));
      return 2;
    }
  }
  const app = new App();
  await app.createRoot(Screen).mount(fixture);
  app.destroy();
  expect(events).toEqual(["failed", "second", "host"]);
});
