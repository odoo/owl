import {
  App,
  effect,
  getScope,
  onCleanup,
  onError,
  Loading,
  computed,
  mount,
  proxy,
  signal,
  t,
  useProps,
  useScope,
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

  test("a signal passed as a prop updates the child in place", async () => {
    const steps: string[] = [];
    class Child {
      static template = xml`<span t-ref="this.el" t-out="this.props.value()"/>`;
      el = signal.ref();
      props = useProps({ value: t.function<[], number>() });
      setup() {
        steps.push("setup");
        effect(() => {
          if (this.el()) steps.push("mounted");
        });
      }
    }
    class Parent {
      static template = xml`<div><Child value="this.value"/></div>`;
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
      static template = xml`<b t-ref="this.el" t-out="this.props.name()"/>`;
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
        <Editor t-if="this.library()" library="this.library()" name="this.name"/>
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

test("direct keys use plain loop values while bindings track the corresponding row", async () => {
  class Root {
    static template = xml`<div>
      <i t-foreach="this.items()" t-as="k" t-key="k_value.id" t-out="k"/>
      <b t-foreach="this.items()" t-as="k" t-key="k_index" t-out="k_value.id"/>
    </div>`;
    items = signal({ a: { id: 1 }, b: { id: 2 } });
  }
  const app = new App();
  const root = await app.createRoot(Root).mount(fixture);
  const firstItem = fixture.querySelector("i");
  const firstPosition = fixture.querySelector("b");
  expect(fixture.textContent).toBe("ab12");
  root.items.set({ a: { id: 2 }, b: { id: 1 } });
  await nextTick();
  expect(fixture.querySelectorAll("i")[1]).toBe(firstItem);
  expect(fixture.querySelector("b")).toBe(firstPosition);
  expect(fixture.textContent).toBe("ab21");
  app.destroy();
});

test("direct row readers follow moved keys, replacement records and loop metadata", async () => {
  class Item {
    static template = xml`<i t-out="this.props.info()"/>`;
    props = useProps();
  }
  class Root {
    static components = { Item };
    static template = xml`<div>
      <Item t-foreach="this.items()" t-as="k" t-key="k"
            info="() => k + k_index + k_value.label + k_first"/>
      <b t-foreach="this.items()" t-as="k" t-key="k" t-att-title="k_value.label"
         t-out="k_last ? k : k_index"/>
    </div>`;
    items = signal({ a: { label: "A" }, b: { label: "B" } });
  }
  const app = new App();
  const root = await app.createRoot(Root).mount(fixture);
  const first = fixture.querySelector("i");
  expect(fixture.textContent).toBe("a0Atrueb1Bfalse0b");
  root.items.set({ b: { label: "X" }, a: { label: "Y" } });
  await nextTick();
  expect(fixture.querySelectorAll("i")[1]).toBe(first);
  expect(fixture.textContent).toBe("b0Xtruea1Yfalse0a");
  expect(fixture.querySelector("b")!.title).toBe("X");
  app.destroy();
});

test("component rows attach directly and own their props, slots and loop locals", async () => {
  const events: string[] = [];
  class Item {
    static template = xml`<button t-on-click="this.click" t-ref="this.el">
      <t t-out="this.props.info()"/><t t-call-slot="default"/>
    </button>`;
    props = useProps();
    el = signal.ref();
    setup() {
      const id = this.props.id;
      events.push("start " + this.props.info());
      onCleanup(() => events.push("stop " + id));
    }
    click() {
      events.push("click " + this.props.id);
    }
  }
  class Parent {
    static components = { Item };
    static template = xml`<Item t-foreach="this.items()" t-as="k" t-key="k"
      id="this.capture(k)" info="() => k + k_index + k_value"><t t-out="k_first ? 'F' : k_last ? 'L' : '-'"/></Item>`;
    items = signal<Record<string, number>>({});
    capture(key: string) {
      expect(getScope()).toBeNull();
      onCleanup(() => events.push("release " + key));
      return key;
    }
  }
  const app = new App();
  const root = app.createRoot(Parent);
  const parent = await root.mount(fixture);
  parent.items.set({ a: 1 });
  await nextTick();
  const child = root.node!.children;
  expect(child).toMatchObject({ instance: expect.any(Item), mounted: true });
  const first = fixture.querySelector("button")!;
  expect(first.textContent?.trim()).toBe("a01F");
  parent.items.set({ b: 2, a: 3 });
  await nextTick();
  expect(fixture.lastElementChild).toBe(first);
  expect(first.textContent?.trim()).toBe("a13L");
  first.click();
  parent.items.set({ b: 4 });
  await nextTick();
  first.click();
  expect(fixture.textContent?.trim()).toBe("b04F");
  expect(events).toEqual(["start a01", "start b02", "click a", "stop a", "release a"]);
  parent.items.set({});
  await nextTick();
  expect(root.node!.children).toBeUndefined();
  expect(events.slice(-2)).toEqual(["stop b", "release b"]);
  app.destroy();
  expect(events).toHaveLength(7);
});

test("a component row reports setup failure to its parent and releases the failed scope", async () => {
  const events: string[] = [];
  class Item {
    static template = xml`<i t-out="this.id"/>`;
    id = useProps(["id"]).id;
    setup() {
      const scope = useScope();
      scope.onDestroy(() => events.push("stop " + this.id));
      if (this.id === 2) throw new Error("failed");
    }
  }
  class Parent {
    static components = { Item };
    static template = xml`<Item t-foreach="this.items()" t-as="i" t-key="i" id="i"/>`;
    items = signal([1]);
    setup() {
      onError((error) => events.push(error.message));
    }
  }
  const app = new App();
  const parent = await app.createRoot(Parent).mount(fixture);
  parent.items.set([2, 1, 3]);
  await nextTick();
  expect(fixture.innerHTML).toBe("<i>1</i><i>3</i>");
  expect(events).toEqual(["stop 2", "failed"]);
  parent.items.set([3]);
  await nextTick();
  app.destroy();
  expect(events).toEqual(["stop 2", "failed", "stop 1", "stop 3"]);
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

test("distant keyed swaps leave every intervening row in place", async () => {
  class Root {
    static template = xml`
      <div>
        <i>before</i>
        <t t-foreach="this.items()" t-as="item" t-key="item">
          <span t-out="item"/><input/>
        </t>
        <b>after</b>
      </div>`;
    items = signal([0, 1, 2, 3, 4, 5, 6]);
  }
  const root = await mount(Root, fixture);
  const div = fixture.firstElementChild!;
  const inputs = div.querySelectorAll("input");
  const removed: Node[] = [];
  const observer = new MutationObserver((records) => {
    for (const record of records) removed.push(...record.removedNodes);
  });
  observer.observe(div, { childList: true });
  root.items.set([0, 5, 2, 3, 4, 1, 6]);
  await nextTick();
  observer.disconnect();
  expect(div.textContent).toBe("before0523416after");
  expect(div.querySelectorAll("input")[1]).toBe(inputs[5]);
  expect(div.querySelectorAll("input")[5]).toBe(inputs[1]);
  expect(removed.filter((node) => node instanceof HTMLInputElement)).toHaveLength(2);
  expect(removed).not.toContain(inputs[3]);
});

test("nested rows keep their own variables through t-set and keyed moves", async () => {
  class Root {
    static template = xml`
      <section t-foreach="this.groups()" t-as="group" t-key="group.id">
        <t t-set="title" t-value="group.id + group_index"/>
        <b t-foreach="group.values" t-as="val" t-key="val">
          <t t-out="title"/>/<t t-out="group.id"/>/<t t-out="val"/>/<t t-out="val_index"/>/<t t-out="val_first"/>/<t t-out="val_last"/>
        </b>
      </section>`;
    groups = signal([
      { id: "a", values: [1, 2] },
      { id: "b", values: [3] },
    ]);
  }
  const root = await mount(Root, fixture);
  const first = fixture.querySelector("b");
  root.groups.set([
    { id: "b", values: [4, 3] },
    { id: "a", values: [2, 1] },
  ]);
  await nextTick();
  expect([...fixture.querySelectorAll("b")].map((b) => b.textContent)).toEqual([
    "b0/b/4/0/true/false",
    "b0/b/3/1/false/true",
    "a1/a/2/0/true/false",
    "a1/a/1/1/false/true",
  ]);
  expect(fixture.querySelectorAll("b")[3]).toBe(first);
});

test("shared text readers keep each row's contexts across t-set, moves and removal", async () => {
  const a = { id: 1, label: signal("a") };
  const b = { id: 2, label: signal("b") };
  class Root {
    static template = xml`
      <p t-foreach="this.rows()" t-as="row" t-key="row.id" t-att-title="row.label()">
        <t t-set="label" t-value="row.label()"/>
        <b t-out="label"/>
        <t t-set="label" t-value="label.toUpperCase()"/>
        <i t-out="label"/>
      </p>`;
    rows = signal([a, b]);
  }
  const root = await mount(Root, fixture);
  const [first, second] = fixture.querySelectorAll("p");
  expect(first.textContent).toBe("aA");
  expect(second.textContent).toBe("bB");
  root.rows.set([b, a]);
  b.label.set("c");
  await nextTick();
  expect(fixture.firstChild).toBe(second);
  expect(second.outerHTML).toBe('<p title="c"><b>c</b><i>C</i></p>');
  expect(first.textContent).toBe("aA");

  root.rows.set([a]);
  b.label.set("gone");
  a.label.set("d");
  await nextTick();
  expect(second.textContent).toBe("cC");
  expect(fixture.innerHTML).toBe('<p title="d"><b>d</b><i>D</i></p>');
});

test("a rich output keeps its owner across sibling updates and disposes it on replacement", async () => {
  const events: string[] = [];
  class Child {
    static template = xml`<em>child</em>`;
    setup() {
      events.push("create");
      onCleanup(() => events.push("dispose"));
    }
  }
  class Root {
    static components = { Child };
    static template = xml`
      <t t-set="body"><Child/></t>
      <p><t t-out="this.rich() ? body : this.value()"/><t t-out="this.value()"/></p>`;
    rich = signal(false);
    value = signal<string | null>(null);
  }
  const app = new App();
  const root = await app.createRoot(Root).mount(fixture);
  const text = fixture.querySelector("p")!.firstChild;
  root.value.set("a");
  await nextTick();
  expect(fixture.querySelector("p")!.firstChild).toBe(text);
  root.rich.set(true);
  await nextTick();
  const child = fixture.querySelector("em");
  root.value.set("b");
  await nextTick();
  expect(fixture.innerHTML).toBe("<p><em>child</em>b</p>");
  expect(fixture.querySelector("em")).toBe(child);
  expect(events).toEqual(["create"]);
  root.rich.set(false);
  await nextTick();
  expect(fixture.innerHTML).toBe("<p>bb</p>");
  expect(events).toEqual(["create", "dispose"]);
  root.rich.set(true);
  await nextTick();
  app.destroy();
  expect(events).toEqual(["create", "dispose", "create", "dispose"]);
});

test("sibling text bindings in a loading boundary start both requests immediately", async () => {
  const first = makeDeferred<string>();
  const second = makeDeferred<string>();
  const started: string[] = [];
  class Root {
    static components = { Loading };
    static template = xml`
      <Loading>
        <t t-set-slot="fallback">wait</t>
        <p><t t-out="this.first()"/>/<t t-out="this.second()"/></p>
      </Loading>`;
    first = computed(() => {
      started.push("first");
      return first;
    });
    second = computed(() => {
      started.push("second");
      return second;
    });
  }
  await mount(Root, fixture);
  expect(started).toEqual(["first", "second"]);
  expect(fixture.textContent).toBe("wait");
  second.resolve("B");
  await nextTick();
  expect(fixture.textContent).toBe("wait");
  first.resolve("A");
  await nextTick();
  expect(fixture.innerHTML).toBe("<p>A/B</p>");
});

test("sibling attributes in Loading start together and retry independently", async () => {
  const title = makeDeferred<string>();
  const id = makeDeferred<string>();
  const reads: string[] = [];
  class Root {
    static components = { Loading };
    static template = xml`
      <Loading>
        <t t-set-slot="fallback">wait</t>
        <p t-att-title="this.readTitle()" t-att-id="this.readId()"/>
      </Loading>`;
    title = computed(() => title);
    id = computed(() => id);
    readTitle() {
      reads.push("title");
      return this.title();
    }
    readId() {
      reads.push("id");
      return this.id();
    }
  }
  await mount(Root, fixture);
  expect(reads).toEqual(["title", "id"]);
  expect(fixture.textContent).toBe("wait");
  id.resolve("a");
  await nextTick();
  expect(reads).toEqual(["title", "id", "id"]);
  expect(fixture.textContent).toBe("wait");
  title.resolve("A");
  await nextTick();
  expect(reads).toEqual(["title", "id", "id", "title"]);
  expect(fixture.querySelector("p")!.id).toBe("a");
  expect(fixture.querySelector("p")!.title).toBe("A");
});

test("a t-out containing a component runs before its next sibling", async () => {
  const calls: string[] = [];
  class Child {
    static template = xml`<i t-out="this.props.name"/>`;
    props = useProps(["name"]);
    setup() {
      calls.push(this.props.name);
    }
  }
  class Root {
    static components = { Child };
    static template = xml`
      <t t-set="body"><Child name="'first'"/></t>
      <div><t t-out="body"/><Child name="'second'"/></div>`;
  }
  await mount(Root, fixture);
  expect(fixture.innerHTML).toBe("<div><i>first</i><i>second</i></div>");
  expect(calls).toEqual(["first", "second"]);
});

test("grouped attributes keep their own locals across t-set", async () => {
  class Root {
    static template = xml`
      <section>
        <t t-set="title" t-value="this.label()"/>
        <b t-att-title="title"/>
        <t t-set="title" t-value="title.toUpperCase()"/>
        <i t-att-title="title"/>
      </section>`;
    label = signal("a");
  }
  const root = await mount(Root, fixture);
  const titles = () =>
    Array.from(fixture.querySelectorAll("[title]"), (el) => el.getAttribute("title"));
  expect(titles()).toEqual(["a", "A"]);
  root.label.set("b");
  await nextTick();
  expect(titles()).toEqual(["b", "B"]);
});

test("attribute updates leave text reads alone and unchanged text stays in place", async () => {
  let reads = 0;
  class Root {
    static template = xml`
      <p t-att-title="this.title()"><t t-out="this.label()"/><t t-out="this.count()"/></p>`;
    title = signal("initial");
    count = signal(0);
    label() {
      reads++;
      return "label";
    }
  }
  const root = await mount(Root, fixture);
  const label = fixture.querySelector("p")!.firstChild;
  root.title.set("next");
  await nextTick();
  expect(reads).toBe(1);
  root.count.set(1);
  await nextTick();
  expect(fixture.innerHTML).toBe('<p title="next">label1</p>');
  expect(fixture.querySelector("p")!.firstChild).toBe(label);
});

test("filling and clearing an only-child list publishes refs after insertion and releases rows", async () => {
  const events: string[] = [];
  class Root {
    static template = xml`
      <ul><li t-foreach="this.ids" t-as="id" t-key="id" t-ref="this.refs" t-out="id"/></ul>`;
    ids = proxy<number[]>([]);
    refs = {
      add(el: HTMLElement) {
        events.push("add " + el.textContent + " in " + el.parentElement!.textContent);
      },
      delete(el: HTMLElement) {
        expect(el.isConnected).toBe(false);
        events.push("remove " + el.textContent);
      },
    };
  }
  const app = new App();
  const root = await app.createRoot(Root).mount(fixture);
  const ul = fixture.querySelector("ul")!;
  const anchor = ul.firstChild;
  root.ids.push(1, 2);
  await nextTick();
  expect(events.splice(0)).toEqual(["add 1 in 12", "add 2 in 12"]);
  const first = ul.firstChild;
  root.ids.length = 0;
  await nextTick();
  expect(events.splice(0)).toEqual(["remove 1", "remove 2"]);
  expect(ul.childNodes).toHaveLength(1);
  expect(ul.firstChild).toBe(anchor);
  root.ids.push(1);
  await nextTick();
  expect(ul.firstChild).not.toBe(first);
  expect(ul.lastChild).toBe(anchor);
  app.destroy();
  expect(events).toEqual(["add 1 in 1", "remove 1"]);
});

test("clearing a multi-node list keeps adjacent siblings and disposes pending row work", async () => {
  const reads: string[] = [];
  const released: string[] = [];
  class Root {
    static template = xml`<section><header/><t t-foreach="this.rows()" t-as="row" t-key="row">
      <b t-out="row"/><i t-out="this.read(row)"/>
    </t><footer/></section>`;
    rows = signal(["a", "b"]);
    suffix = signal("!");
    read(row: string) {
      reads.push(row);
      onCleanup(() => released.push(row));
      return row + this.suffix();
    }
  }
  const root = await mount(Root, fixture);
  const header = fixture.querySelector("header");
  const footer = fixture.querySelector("footer");
  root.suffix.set("?");
  root.rows.set([]);
  await nextTick();
  root.rows.set([]);
  await nextTick();
  expect(fixture.innerHTML).toBe("<section><header></header><footer></footer></section>");
  expect(reads).toEqual(["a", "b"]);
  expect(released).toEqual(["a", "b"]);
  root.rows.set(["b"]);
  await nextTick();
  expect(fixture.querySelector("header")).toBe(header);
  expect(fixture.querySelector("footer")).toBe(footer);
  expect(fixture.textContent).toBe("bb?");
});

test("empty nested lists can shadow an outer key and update retained map entries", async () => {
  class Root {
    static template = xml`<div t-foreach="this.groups" t-as="item" t-key="item.id">
      <b t-out="item.id"/>
      <i t-foreach="item.entries()" t-as="item" t-key="item">
        <t t-out="item"/>:<t t-out="item_value"/>:<t t-out="item_index"/>:<t t-out="item_last"/>
      </i>
    </div>`;
    entries = signal(new Map<string, number>());
    groups = [{ id: "outer", entries: this.entries }];
  }
  const root = await mount(Root, fixture);
  expect(fixture.textContent).toBe("outer");
  root.entries.set(
    new Map([
      ["a", 1],
      ["b", 2],
    ])
  );
  await nextTick();
  const a = fixture.querySelector("i");
  expect(fixture.textContent).toBe("outera:1:0:falseb:2:1:true");
  root.entries.set(
    new Map([
      ["b", 3],
      ["a", 4],
    ])
  );
  await nextTick();
  expect(fixture.querySelector("i:last-child")).toBe(a);
  expect(fixture.textContent).toBe("outerb:3:0:falsea:4:1:true");
  root.entries.set(new Map());
  await nextTick();
  root.entries.set(new Map([["a", 5]]));
  await nextTick();
  expect(fixture.querySelector("i")).not.toBe(a);
  expect(fixture.textContent).toBe("outera:5:0:true");
});

test("list snapshots track positions, reactive keys and empty transitions", async () => {
  class Root {
    static template = xml`<i t-foreach="this.rows" t-as="r" t-key="this.key(r, r_index)" t-out="r?.name ?? '-'"/>`;
    rows = proxy<{ id: number; name: string }[]>([]);
    reads = 0;
    key(row: { id: number } | undefined, index: number) {
      this.reads++;
      return row?.id ?? -index - 1;
    }
  }
  const root = await mount(Root, fixture);
  const rows = root.rows;
  rows.push({ id: 1, name: "A" });
  await nextTick();
  const first = fixture.firstChild;
  rows[0].name = "B";
  Object.assign(rows, { "01": 3, "4294967295": 4 });
  await nextTick();
  expect(fixture.textContent).toBe("B");
  expect(root.reads).toBe(1);
  rows[0] = { id: 1, name: "C" };
  await nextTick();
  expect(fixture.textContent).toBe("C");
  expect(fixture.firstChild).toBe(first);
  rows[0].id = 2;
  await nextTick();
  expect(fixture.firstChild).not.toBe(first);
  rows.length = 3;
  await nextTick();
  expect(fixture.textContent).toBe("C--");
  delete rows[0];
  await nextTick();
  expect(fixture.textContent).toBe("---");
  rows.length = 0;
  await nextTick();
  expect(fixture.textContent).toBe("");
  rows.push({ id: 3, name: "D" });
  await nextTick();
  expect(fixture.textContent).toBe("D");
});

test("keyed edits preserve both ends and update all row variables and ranges", async () => {
  class Root {
    static template = xml`<t t-foreach="this.rows()" t-as="r" t-key="r.id">
      <b t-out="r.label"/><i t-out="r_index + (r_first ? 'F' : '') + (r_last ? 'L' : '')"/>
    </t>`;
    rows = signal.Array<{ id: number; label: string }>();
  }
  const root = await mount(Root, fixture);
  let before = new Map<number, Node>();
  for (const ids of [
    [1, 2, 3, 4, 5],
    [1, 3, 4, 5],
    [1, 6, 3, 7, 4, 5],
    [1, 4, 3, 6, 5],
    [5, 6, 3, 4, 1],
    [6],
    [],
  ]) {
    const records = ids.map((id) => ({ id, label: id + "/" + ids.length }));
    root.rows().splice(0, root.rows().length, ...records);
    await nextTick();
    const nodes = fixture.querySelectorAll("b");
    expect(nodes).toHaveLength(ids.length);
    const after = new Map<number, Node>();
    ids.forEach((id, i) => {
      expect(root.rows()[i]).toBe(records[i]);
      if (before.has(id)) expect(nodes[i]).toBe(before.get(id));
      expect(nodes[i].textContent).toBe(records[i].label);
      expect(nodes[i].nextSibling!.textContent).toBe(
        i + (i === 0 ? "F" : "") + (i === ids.length - 1 ? "L" : "")
      );
      after.set(id, nodes[i]);
    });
    before = after;
  }
});
