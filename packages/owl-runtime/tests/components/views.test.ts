import {
  App,
  provide,
  Scope,
  useConfig,
  effect,
  mount,
  onCleanup,
  signal,
  use,
  useProps,
  xml,
} from "../../src";
import { makeTestFixture, nextTick } from "../helpers";

let fixture: HTMLElement;
beforeEach(() => {
  fixture = makeTestFixture();
});

test("views and descendants share a plain instance, each site owns its own content", async () => {
  const initialized = vi.fn();
  const destroyed = vi.fn();
  const disposed = vi.fn();
  const instances: Selection[] = [];
  class Label {
    static template = xml`<i t-out="this.selection.count()"/>`;
    selection = use(Selection);
    setup() {
      instances.push(this.selection);
      onCleanup(disposed);
    }
  }
  class Selection {
    static components = { Label };
    static badge = xml`<span><Label/></span>`;
    static add = xml`<button t-on-click="this.increment"><t t-call-slot="default"/></button>`;
    count = signal(0);
    increment() {
      this.count.set(this.count() + 1);
    }
    setup() {
      initialized(this);
      onCleanup(destroyed);
    }
  }
  class Screen {
    static components = { Selection, Label };
    static template = xml`
      <Selection>
        <Selection.badge t-if="this.show()"/>
        <Label/>
        <Selection.add>More</Selection.add>
      </Selection>`;
    show = signal(true);
  }
  const app = new App();
  const screen = await app.createRoot(Screen).mount(fixture);
  expect(initialized).toHaveBeenCalledTimes(1);
  expect(instances).toHaveLength(2);
  expect(instances[0]).toBe(instances[1]);
  expect(instances[0]).toBe(initialized.mock.calls[0][0]);
  const button = fixture.querySelector("button")!;
  button.click();
  await nextTick();
  expect(fixture.innerHTML).toBe("<span><i>1</i></span><i>1</i><button>More</button>");
  screen.show.set(false);
  await nextTick();
  expect(disposed).toHaveBeenCalledTimes(1);
  expect(destroyed).not.toHaveBeenCalled();
  button.click();
  await nextTick();
  expect(fixture.innerHTML).toBe("<i>2</i><button>More</button>");
  app.destroy();
  expect(disposed).toHaveBeenCalledTimes(2);
  expect(destroyed).toHaveBeenCalledTimes(1);
});

test("a named view has reactive bare arguments, its own slot and shared instance props", async () => {
  class Notebook {
    props = useProps(["index"]);
    static tab = xml`<p><t t-out="index"/>/<t t-out="this.props.index"/>:<t t-call-slot="default"/></p>`;
  }
  class Root {
    static components = { Notebook };
    static template = xml`
      <Notebook index="this.parent()">
        <Notebook.tab index="this.first()">one</Notebook.tab>
        <Notebook.tab index="2">two</Notebook.tab>
      </Notebook>`;
    parent = signal(9);
    first = signal(1);
  }
  const root = await mount(Root, fixture);
  expect(fixture.innerHTML).toBe("<p>1/9:one</p><p>2/9:two</p>");
  root.first.set(3);
  root.parent.set(7);
  await nextTick();
  expect(fixture.innerHTML).toBe("<p>3/7:one</p><p>2/7:two</p>");
});

test("a nearer subclass shadows a parent in use and named views, including caller slots", async () => {
  class Theme {
    static nameView = xml`<b t-out="this.color"/>`;
    color = "outer";
  }
  class Inner extends Theme {
    outer = use(Theme);
    color = "inner";
  }
  class Reader {
    static template = xml`<i t-out="this.theme.color"/>`;
    theme = use(Theme);
  }
  class Root {
    static components = { Theme, Inner, Reader };
    static template = xml`
      <Theme>
        <Theme.nameView/>
        <Inner><Reader/><Theme.nameView/></Inner>
        <Reader/>
      </Theme>`;
  }
  await mount(Root, fixture);
  expect(fixture.innerHTML).toBe("<b>outer</b><i>inner</i><b>inner</b><i>outer</i>");
});

test("a keyed move preserves provider identity and deletion ends its lifetime", async () => {
  const cleanup = vi.fn();
  let nextId = 0;
  class Row {
    static label = xml`<span t-out="this.id"/>`;
    id = ++nextId;
    setup() {
      onCleanup(() => cleanup(this.id));
    }
  }
  class Root {
    static components = { Row };
    static template = xml`<Row t-foreach="this.keys()" t-as="key" t-key="key"><Row.label/></Row>`;
    keys = signal([1, 2]);
  }
  const root = await mount(Root, fixture);
  const first = fixture.firstElementChild;
  root.keys.set([2, 1]);
  await nextTick();
  expect(fixture.lastElementChild).toBe(first);
  expect(nextId).toBe(2);
  expect(cleanup).not.toHaveBeenCalled();
  root.keys.set([2]);
  await nextTick();
  expect(cleanup.mock.calls).toEqual([[1]]);
});

test("app providers support order-independent use and can lend their default template", async () => {
  const setup = vi.fn();
  const cleanup = vi.fn();
  class Service {
    static template = xml`<span t-out="this.value()"/>`;
    static scoped = xml`<i t-out="this.value()"/>`;
    value = signal(42);
    setup() {
      setup();
      effect(() => cleanup);
    }
  }
  class Consumer {
    service = use(Service);
  }
  class Root {
    static components = { Service };
    static template = xml`<Service.template/><Service.scoped/>`;
    service = use(Service);
    consumer = use(Consumer);
  }
  const app = new App({ providers: [Consumer, Service] });
  const root = await app.createRoot(Root).mount(fixture);
  expect(root.service).toBe(root.consumer.service);
  expect(setup).toHaveBeenCalledTimes(1);
  expect(fixture.innerHTML).toBe("<span>42</span><i>42</i>");
  app.destroy();
  expect(cleanup).toHaveBeenCalledTimes(1);
});

test("a missing instance is distinct from a missing class or view", async () => {
  class Model {
    static badge = xml`<span/>`;
  }
  class Root {
    static components = { Model };
    static template = xml`<Model.badge/>`;
  }
  await expect(mount(Root, fixture)).rejects.toThrow("No provider for Model");
  Root.template = xml`<Model><Model.unknown/></Model>`;
  await expect(mount(Root, fixture)).rejects.toThrow('Unknown view "Model.unknown"');
});

test("unrelated app providers may have the same class name", async () => {
  const A = class Provider {};
  const B = class Provider {};
  class Screen {
    a = use(A);
    b = use(B);
  }
  const screen = await mount(Screen, fixture, { providers: [A, B] });
  expect(screen.a).toBeInstanceOf(A);
  expect(screen.b).toBeInstanceOf(B);
});

test("a class can expose a view to its own template and patch setup before mount", async () => {
  class Counter {
    static template = xml`<Counter.badge/>`;
    static badge = xml`<b t-out="this.value"/>`;
    static components = { Counter };
    value = 0;
    setup() {
      this.value++;
    }
  }
  const original = Counter.prototype.setup;
  Counter.prototype.setup = function () {
    original.call(this);
    this.value += 10;
  };
  const root = await mount(Counter, fixture);
  expect(fixture.innerHTML).toBe("<b>11</b>");
  expect(root.value).toBe(11);
  expect("__owl__" in root).toBe(false);
});

test("a local provider shadows a rendered ancestor for use and named views", async () => {
  const cleanup = vi.fn();
  class Theme {
    static badge = xml`<b t-out="this.color"/>`;
    color = "outer";
  }
  class Local extends Theme {
    parent = use(Theme);
    host = use(Host);
    color = useConfig("color");
    setup() {
      onCleanup(cleanup);
    }
  }
  class Host {
    setup() {
      provide([Local], { color: "local" });
      const local = use(Local);
      expect(local.host).toBe(this);
      expect(local.parent.color).toBe("outer");
      expect(use(Theme)).toBe(local);
    }
  }
  class Reader {
    static template = xml`<i t-out="this.theme.color"/>`;
    theme = use(Theme);
  }
  class Screen {
    static components = { Theme, Host, Reader };
    static template = xml`
      <Theme>
        <Host t-if="this.show()"><Reader/><Theme.badge/></Host>
        <Reader/><Theme.badge/>
      </Theme>`;
    show = signal(true);
  }
  const screen = await mount(Screen, fixture);
  expect(fixture.innerHTML).toBe("<i>local</i><b>local</b><i>outer</i><b>outer</b>");
  screen.show.set(false);
  await nextTick();
  expect(cleanup).toHaveBeenCalledTimes(1);
  expect(fixture.innerHTML).toBe("<i>outer</i><b>outer</b>");
});

test("use can bind a service to a consumer while a view borrows the raw instance", async () => {
  let consumer!: AbortSignal;
  class Store {
    static badge = xml`<b t-out="this.value"/>`;
    static scoped(store: Store, scope: Scope) {
      consumer = scope.abortSignal;
      return { read: () => store.value };
    }
    value = 42;
  }
  class Reader {
    store = use(Store);
    static template = xml`<i t-out="this.store.read()"/>`;
  }
  class Screen {
    static components = { Reader, Store };
    static template = xml`<Reader t-if="this.show()"/><Store.badge/>`;
    show = signal(true);
  }
  const screen = await mount(Screen, fixture, { providers: [Store] });
  expect(fixture.innerHTML).toBe("<i>42</i><b>42</b>");
  expect(consumer.aborted).toBe(false);
  screen.show.set(false);
  await nextTick();
  expect(consumer.aborted).toBe(true);
  expect(fixture.innerHTML).toBe("<b>42</b>");
});
