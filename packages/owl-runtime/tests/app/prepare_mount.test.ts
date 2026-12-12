import {
  App,
  Component,
  computed,
  getAbortSignal,
  Loading,
  onMounted,
  onWillDestroy,
  xml,
} from "../../src";
import { makeDeferred, makeTestFixture, nextTick } from "../helpers";

let fixture: HTMLElement;

beforeEach(() => {
  fixture = makeTestFixture();
});

test("prepare starts the first data read without inserting the tree", async () => {
  const request = makeDeferred<string>();
  const load = vi.fn(() => request);
  const mounted = vi.fn();
  class Root {
    static components = { Loading };
    static template = xml`<Loading><span t-out="this.data()"/></Loading>`;
    data = computed(load);
    setup() {
      onMounted(mounted);
    }
  }
  const app = new App();
  const root = app.createRoot(Root);
  expect(load).not.toHaveBeenCalled();
  await root.prepare();
  expect(root.prepared).toBe(true);
  expect(load).toHaveBeenCalledTimes(1);
  request.resolve("hello");
  await nextTick();
  expect(fixture.innerHTML).toBe("");
  expect(mounted).not.toHaveBeenCalled();
  await root.mount(fixture);
  expect(fixture.innerHTML).toBe("<span>hello</span>");
  expect(mounted).toHaveBeenCalledTimes(1);
  expect(load).toHaveBeenCalledTimes(1);
  app.destroy();
});

test("prepare() is idempotent", async () => {
  class Root extends Component {
    static template = xml`<span>ok</span>`;
  }

  const app = new App();
  const root = app.createRoot(Root);
  const p1 = root.prepare();
  const p2 = root.prepare();
  expect(p1).toBe(p2);
  await p1;
  await root.mount(fixture);
  expect(fixture.innerHTML).toBe("<span>ok</span>");
  app.destroy();
});

test("mount() without prior prepare() prepares internally", async () => {
  class Root extends Component {
    static template = xml`<span>ok</span>`;
  }

  const app = new App();
  const root = app.createRoot(Root);
  // No prepare() — mount() triggers it.
  await root.mount(fixture);
  expect(fixture.innerHTML).toBe("<span>ok</span>");
  app.destroy();
});

test("destroy() without mount() cleans up the prepared tree", async () => {
  let destroyed = false;

  class Root extends Component {
    static template = xml`<span>ok</span>`;
    setup() {
      // Use onWillDestroy via a raw hook to observe destroy.
      this.__owl__.onDestroy(() => {
        destroyed = true;
      });
    }
  }

  const app = new App();
  const root = app.createRoot(Root);
  await root.prepare();
  // Never mount.
  root.destroy();
  expect(destroyed).toBe(true);
  app.destroy();
});

test("mount() validates the target, prepare() does not", async () => {
  class Root extends Component {
    static template = xml`<span>ok</span>`;
  }

  const app = new App();
  const root = app.createRoot(Root);
  // prepare does not touch the DOM — invalid target is fine until mount.
  await root.prepare();
  const detached = document.createElement("div"); // not attached to document
  expect(() => root.mount(detached)).toThrow(/detached/);
  app.destroy();
});

test("prepared roots reveal data independently", async () => {
  const requests = [makeDeferred<string>(), makeDeferred<string>()];
  let index = 0;
  class Root {
    static components = { Loading };
    static template = xml`<Loading><t t-set-slot="fallback">...</t><b t-out="this.data()"/></Loading>`;
    data = computed(() => requests[index++]);
  }
  const app = new App();
  const a = app.createRoot(Root);
  const b = app.createRoot(Root);
  await Promise.all([a.prepare(), b.prepare()]);
  expect(index).toBe(2);
  await Promise.all([a.mount(fixture), b.mount(fixture)]);
  requests[1].resolve("B");
  await nextTick();
  expect(fixture.innerHTML).toBe("...<b>B</b>");
  requests[0].resolve("A");
  await nextTick();
  expect(fixture.innerHTML).toBe("<b>A</b><b>B</b>");
  app.destroy();
});

test("mount() after destroy() is a no-op", async () => {
  const steps: string[] = [];

  class Root extends Component {
    static template = xml`<span>ok</span>`;
    setup() {
      onMounted(() => steps.push("mounted"));
      onWillDestroy(() => steps.push("willDestroy"));
    }
  }

  const app = new App();
  const root = app.createRoot(Root);
  await root.prepare();
  root.destroy();
  expect(root.destroyed).toBe(true);

  // The target is perfectly valid here: nothing but the destroyed flag stops
  // the commit from resurrecting the finalized subtree.
  let mounted = false;
  root.mount(fixture).then(() => (mounted = true));
  await nextTick();
  expect(steps).toEqual(["willDestroy"]);
  expect(fixture.innerHTML).toBe("");
  // The mount was cancelled, not completed: its promise never settles.
  expect(mounted).toBe(false);
  app.destroy();
});

test("mount() after destroy() does not validate the target", async () => {
  class Root extends Component {
    static template = xml`<span>ok</span>`;
  }

  const app = new App();
  const root = app.createRoot(Root);
  await root.prepare();
  root.destroy();
  // A teardown often detaches the target before the root is destroyed: that
  // must not turn into a mount-time crash.
  const detached = document.createElement("div");
  expect(() => root.mount(detached)).not.toThrow();
  app.destroy();
});

test("destroying a prepared tree aborts its pending read", async () => {
  const rpc = makeDeferred<string>();
  let request!: AbortSignal;
  class Root {
    static components = { Loading };
    static template = xml`<Loading><span t-out="this.data()"/></Loading>`;
    data = computed(() => {
      request = getAbortSignal();
      return rpc;
    });
  }
  const app = new App();
  const root = app.createRoot(Root);
  await root.prepare();
  expect(request.aborted).toBe(false);
  root.destroy();
  expect(request.aborted).toBe(true);
  rpc.resolve("late");
  await nextTick();
  expect(fixture.innerHTML).toBe("");
  app.destroy();
});

test("prepare() after destroy() does not start a render", async () => {
  const steps: string[] = [];

  class Root extends Component {
    static template = xml`<span t-out="this.read()"/>`;
    read = () => steps.push("render");
  }

  const app = new App();
  const root = app.createRoot(Root);
  root.destroy();

  const p1 = root.prepare();
  const p2 = root.prepare();
  expect(p1).toBe(p2);
  await p1;
  expect(steps).toEqual([]);
  expect(root.prepared).toBe(false);
  app.destroy();
});

test("destroy() is idempotent and keeps the component destroyed", async () => {
  const steps: string[] = [];

  class Root extends Component {
    static template = xml`<span>ok</span>`;
    setup() {
      onWillDestroy(() => steps.push("willDestroy"));
    }
  }

  const app = new App();
  const root = app.createRoot(Root);
  await root.mount(fixture);
  expect(fixture.innerHTML).toBe("<span>ok</span>");

  root.destroy();
  root.destroy();
  expect(steps).toEqual(["willDestroy"]);
  expect(fixture.innerHTML).toBe("");
  expect(root.destroyed).toBe(true);

  root.mount(fixture);
  await nextTick();
  expect(fixture.innerHTML).toBe("");
  expect(root.destroyed).toBe(true);
  app.destroy();
});
