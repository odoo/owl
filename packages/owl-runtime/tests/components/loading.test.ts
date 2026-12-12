import {
  App,
  computed,
  effect,
  ErrorBoundary,
  getAbortSignal,
  Loading,
  mount,
  onCleanup,
  Portal,
  signal,
  useProps,
  xml,
} from "../../src";
import { makeDeferred, makeTestFixture, nextTick } from "../helpers";

let fixture: HTMLElement;
beforeEach(() => {
  fixture = makeTestFixture();
});

test.each([true, false])(
  "preserves the form, whether the title comes first or not (%s)",
  async (first) => {
    const requests = [makeDeferred<string>(), makeDeferred<string>()];
    const fetch = vi.fn((id: number) => requests[id]);
    const steps: string[] = [];
    let form!: Editor;
    class Editor {
      static template = xml`
      <input t-ref="this.input"/>
      <b t-out="this.name()"/>
      <button t-on-click="() => this.count.set(this.count()+1)" t-out="this.count()"/>`;
      props = useProps(["id"]);
      input = signal.ref(HTMLInputElement);
      count = signal(0);
      name = computed(() => fetch(this.props.id()));
      setup() {
        form = this;
        steps.push("setup");
        effect(() => {
          const input = this.input();
          if (input) steps.push(input.isConnected ? "mounted" : "detached");
        });
        onCleanup(() => steps.push("destroy"));
      }
    }
    const title = '<h1 t-out="this.id()"/>';
    const editor = '<Editor id="this.id"/>';
    class Screen {
      static components = { Editor, Loading };
      static template = xml`
      <Loading>
        <t t-set-slot="fallback"><em>Loading</em></t>
        ${first ? title + editor : editor + title}
      </Loading>
      <span t-out="this.outside()"/>`;
      id = signal(0);
      outside = signal("a");
    }
    const app = new App();
    const screen = await app.createRoot(Screen).mount(fixture);
    expect(fixture.innerHTML).toBe("<em>Loading</em><span>a</span>");
    expect(steps).toEqual(["setup"]);
    requests[0].resolve("Alice");
    await nextTick();
    expect(steps).toEqual(["setup", "mounted"]);
    const initial = form;
    const input = fixture.querySelector("input")!;
    input.value = "unsaved";
    input.focus();
    const button = fixture.querySelector("button")!;
    button.click();
    await Promise.resolve();
    screen.id.set(1);
    await Promise.resolve();
    expect(fixture.innerHTML).toBe("<em>Loading</em><span>a</span>");
    expect(input.isConnected).toBe(false);
    expect(form.input()).toBe(input);
    button.click();
    screen.outside.set("b");
    await Promise.resolve();
    expect(fixture.innerHTML).toBe("<em>Loading</em><span>b</span>");
    expect(steps).toEqual(["setup", "mounted"]);
    requests[1].resolve("Bob");
    await nextTick();
    expect(form).toBe(initial);
    expect(fixture.querySelector("input")).toBe(input);
    expect(input.value).toBe("unsaved");
    expect(fixture.querySelector("button")).toBe(button);
    expect(button.textContent).toBe("1");
    expect(fixture.querySelector("h1")!.textContent).toBe("1");
    expect(fixture.querySelector("b")!.textContent).toBe("Bob");
    expect(fetch.mock.calls).toEqual([[0], [1]]);
    expect(steps).toEqual(["setup", "mounted"]);
    app.destroy();
    expect(steps).toEqual(["setup", "mounted", "destroy"]);
    expect(form.input()).toBeNull();
  }
);

test("waits for all live readers, including a computed passed to a child and nested bindings", async () => {
  const a = makeDeferred<string>();
  const b = makeDeferred<string>();
  class Child {
    static template = xml`<strong t-out="this.props.name()"/>`;
    props = useProps(["name"]);
  }
  class Root {
    static components = { Loading, Child };
    static template = xml`<Loading>
      <t t-set-slot="fallback">wait</t>
      <section><Child name="this.a"/><i t-out="this.b()"/><b t-out="this.b()"/></section>
    </Loading>`;
    a = computed(() => a);
    b = computed(() => b);
  }
  await mount(Root, fixture);
  expect(fixture.innerHTML).toBe("wait");
  a.resolve("one");
  await nextTick();
  expect(fixture.innerHTML).toBe("wait");
  b.resolve("two");
  await nextTick();
  expect(fixture.innerHTML).toBe("<section><strong>one</strong><i>two</i><b>two</b></section>");
});

test("discarding a pending branch releases its reader and cancels the last request", async () => {
  const request = makeDeferred<string>();
  let abort!: AbortSignal;
  class Root {
    static components = { Loading };
    static template = xml`<Loading>
      <t t-set-slot="fallback">wait</t>
      <p t-if="this.show()" t-out="this.value()"/><p t-else="">done</p>
    </Loading>`;
    show = signal(true);
    value = computed(() => {
      abort = getAbortSignal();
      return request;
    });
  }
  const root = await mount(Root, fixture);
  expect(fixture.innerHTML).toBe("wait");
  root.show.set(false);
  await nextTick();
  expect(fixture.innerHTML).toBe("<p>done</p>");
  expect(abort.aborted).toBe(true);
  request.resolve("late");
  await nextTick();
  expect(fixture.innerHTML).toBe("<p>done</p>");
});

test("a suspended fallback reaches the enclosing boundary", async () => {
  const value = makeDeferred<string>();
  const label = makeDeferred<string>();
  class Root {
    static components = { Loading };
    static template = xml`<Loading>
      <t t-set-slot="fallback">outer</t>
      <div><Loading>
        <t t-set-slot="fallback"><i t-out="this.label()"/></t>
        <span t-out="this.value()"/>
      </Loading></div>
    </Loading>`;
    value = computed(() => value);
    label = computed(() => label);
  }
  await mount(Root, fixture);
  expect(fixture.innerHTML).toBe("outer");
  label.resolve("inner");
  await nextTick();
  expect(fixture.innerHTML).toBe("<div><i>inner</i></div>");
  value.resolve("ready");
  await nextTick();
  expect(fixture.innerHTML).toBe("<div><span>ready</span></div>");
});

test("a real rejection goes to the error boundary", async () => {
  const request = makeDeferred<string>();
  class Root {
    static components = { ErrorBoundary, Loading };
    static template = xml`<ErrorBoundary>
      <t t-set-slot="fallback">failed</t>
      <Loading><t t-set-slot="fallback">wait</t><p t-out="this.value()"/></Loading>
    </ErrorBoundary>`;
    value = computed(() => request);
  }
  await mount(Root, fixture);
  expect(fixture.innerHTML).toBe("wait");
  request.reject(new Error("broken"));
  await nextTick();
  expect(fixture.innerHTML).toBe("failed");
});

test("a pending render outside Loading gives a useful error", async () => {
  class Root {
    static template = xml`<p t-out="this.value()"/>`;
    value = computed(() => makeDeferred<string>());
  }
  await expect(mount(Root, fixture)).rejects.toThrow("no loading boundary");
});

test("focus returns to a preserved input unless the user moved elsewhere", async () => {
  const requests = [makeDeferred<string>(), makeDeferred<string>()];
  class Root {
    static components = { Loading };
    static template = xml`
      <Loading><div><input/><i t-out="this.data()"/></div></Loading>
      <button>outside</button>`;
    id = signal(-1);
    data = computed(() => (this.id() < 0 ? "initial" : requests[this.id()]));
  }
  const root = await mount(Root, fixture);
  const input = fixture.querySelector("input")!;
  const outside = fixture.querySelector("button")!;
  input.focus();
  root.id.set(0);
  await nextTick();
  requests[0].resolve("first");
  await nextTick();
  expect(document.activeElement).toBe(input);
  root.id.set(1);
  await nextTick();
  outside.focus();
  requests[1].resolve("second");
  await nextTick();
  expect(document.activeElement).toBe(outside);
});

test("a portal follows the boundary and keeps the same DOM", async () => {
  const request = makeDeferred<string>();
  const target = document.createElement("section");
  fixture.appendChild(target);
  class Root {
    static components = { Loading, Portal };
    static template = xml`<Loading>
      <t t-set-slot="fallback">wait</t>
      <Portal target="this.target"><button t-out="this.data()"/></Portal>
      <span>editor</span>
    </Loading>`;
    target = target;
    refresh = signal(false);
    data = computed(() => (this.refresh() ? request : "initial"));
  }
  const app = new App();
  const root = await app.createRoot(Root).mount(fixture);
  const button = target.querySelector("button")!;
  expect(button.textContent).toBe("initial");
  root.refresh.set(true);
  await nextTick();
  expect(fixture.textContent).toBe("wait");
  expect(button.isConnected).toBe(false);
  request.resolve("new");
  await nextTick();
  expect(target.querySelector("button")).toBe(button);
  expect(button.textContent).toBe("new");
  app.destroy();
  expect(target.childNodes.length).toBe(0);
});

test("a second ID change during the initial load keeps the child and ignores old results", async () => {
  const requests = [makeDeferred<string>(), makeDeferred<string>()];
  const setup = vi.fn();
  const mounted = vi.fn();
  class Child {
    static template = xml`<span t-ref="this.el" t-out="this.data()"/>`;
    el = signal.ref();
    props = useProps(["id"]);
    data = computed(() => requests[this.props.id()]);
    setup() {
      setup();
      effect(() => {
        if (this.el()) mounted();
      });
    }
  }
  class Root {
    static components = { Loading, Child };
    static template = xml`<Loading><t t-set-slot="fallback">wait</t><Child id="this.id"/></Loading>`;
    id = signal(0);
  }
  const root = await mount(Root, fixture);
  root.id.set(1);
  await nextTick();
  requests[0].resolve("old");
  await nextTick();
  expect(fixture.innerHTML).toBe("wait");
  expect(mounted).not.toHaveBeenCalled();
  requests[1].resolve("new");
  await nextTick();
  expect(fixture.innerHTML).toBe("<span>new</span>");
  expect(setup).toHaveBeenCalledTimes(1);
  expect(mounted).toHaveBeenCalledTimes(1);
});

test("destroying while hidden disposes the retained body and fallback exactly once", async () => {
  const request = makeDeferred<string>();
  const disposed = vi.fn();
  let abort!: AbortSignal;
  class Fallback {
    setup() {
      onCleanup(() => disposed("fallback"));
    }
  }
  class Body {
    static template = xml`<span t-out="this.value()"/>`;
    value = computed(() => {
      abort = getAbortSignal();
      return request;
    });
    setup() {
      onCleanup(() => disposed("body"));
    }
  }
  class Root {
    static components = { Loading, Body, Fallback };
    static template = xml`<Loading><t t-set-slot="fallback"><Fallback/></t><Body/></Loading>`;
  }
  const app = new App();
  await app.createRoot(Root).mount(fixture);
  app.destroy();
  expect(abort.aborted).toBe(true);
  request.resolve("late");
  await nextTick();
  expect(disposed.mock.calls.flat().sort()).toEqual(["body", "fallback"]);
  expect(fixture.innerHTML).toBe("");
});

test("one binding may suspend repeatedly without recreating the fallback", async () => {
  const first = makeDeferred<string>();
  const second = makeDeferred<string>();
  const cleanup = vi.fn();
  class Spinner {
    static template = xml`<i>wait</i>`;
    setup() {
      onCleanup(cleanup);
    }
  }
  class Root {
    static components = { Loading, Spinner };
    static template = xml`<Loading>
      <t t-set-slot="fallback"><Spinner/></t>
      <b t-out="this.first() + this.second()"/>
    </Loading>`;
    first = computed(() => first);
    second = computed(() => second);
  }
  await mount(Root, fixture);
  const spinner = fixture.querySelector("i");
  expect(spinner).not.toBeNull();
  first.resolve("a");
  await nextTick();
  expect(fixture.querySelector("i")).toBe(spinner);
  expect(cleanup).not.toHaveBeenCalled();
  second.resolve("b");
  await nextTick();
  expect(fixture.innerHTML).toBe("<b>ab</b>");
  expect(cleanup).toHaveBeenCalledTimes(1);
});

test("reordering and removing pending rows preserves live readers and their DOM", async () => {
  const requests = [makeDeferred<string>(), makeDeferred<string>(), makeDeferred<string>()];
  const signals: AbortSignal[] = [];
  const mounted: number[] = [];
  const destroyed: number[] = [];
  class Row {
    static template = xml`<li t-ref="this.el" t-out="this.data()"/>`;
    el = signal.ref();
    props = useProps(["id"]);
    data = computed(() => {
      const id = this.props.id;
      signals[id] = getAbortSignal();
      return requests[id];
    });
    setup() {
      const id = this.props.id;
      effect(() => {
        if (this.el()) mounted.push(id);
      });
      onCleanup(() => destroyed.push(id));
    }
  }
  class Root {
    static components = { Loading, Row };
    static template = xml`<Loading>
      <t t-set-slot="fallback">waiting</t>
      <ul><Row t-foreach="this.ids()" t-as="id" t-key="id" id="id"/></ul>
    </Loading>`;
    ids = signal([0]);
  }
  const root = await mount(Root, fixture);
  requests[0].resolve("first");
  await nextTick();
  const first = fixture.querySelector("li")!;
  root.ids.set([1, 0, 2]);
  await nextTick();
  expect(fixture.textContent).toBe("waiting");
  root.ids.set([2, 0]);
  await nextTick();
  expect(signals[1].aborted).toBe(true);
  expect(signals[2].aborted).toBe(false);
  expect(destroyed).toEqual([1]);
  expect(mounted).toEqual([0]);
  requests[2].resolve("last");
  await nextTick();
  expect(fixture.innerHTML).toBe("<ul><li>last</li><li>first</li></ul>");
  expect(fixture.querySelector("li:last-child")).toBe(first);
  expect(mounted).toEqual([0, 2]);
  requests[1].reject(new Error("obsolete"));
  await nextTick();
  expect(fixture.textContent).toBe("lastfirst");
});

test("replacing a suspended dynamic component releases the boundary immediately", async () => {
  const request = makeDeferred<string>();
  const cleanup = vi.fn();
  class Slow {
    static template = xml`<b t-out="this.value()"/>`;
    value = computed(() => request);
    setup() {
      onCleanup(cleanup);
    }
  }
  class Fast {
    static template = xml`<i>ready</i>`;
  }
  class Root {
    static components = { Loading };
    static template = xml`<Loading>
      <t t-set-slot="fallback">waiting</t>
      <t t-component="this.current()"/>
    </Loading>`;
    current = signal<typeof Slow | typeof Fast>(Slow);
  }
  const root = await mount(Root, fixture);
  expect(fixture.textContent).toBe("waiting");
  root.current.set(Fast);
  await nextTick();
  expect(cleanup).toHaveBeenCalledTimes(1);
  expect(fixture.innerHTML).toBe("<i>ready</i>");
  request.resolve("late");
  await nextTick();
  expect(fixture.innerHTML).toBe("<i>ready</i>");
});
