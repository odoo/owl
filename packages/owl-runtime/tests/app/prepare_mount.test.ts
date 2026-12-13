import { App, computed, effect, signal, getAbortSignal, Loading, onCleanup, xml } from "../../src";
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
    static template = xml`<Loading><span t-ref="this.el" t-out="this.data()"/></Loading>`;
    el = signal.ref();
    data = computed(load);
    setup() {
      effect(() => {
        if (this.el()) mounted(this.el());
      });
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

test("each root keeps the template selected before its setup until preparation", async () => {
  class Root {
    static template = xml`<span>first</span>`;
    setup() {
      Root.template = xml`<span>second</span>`;
    }
  }
  const app = new App();
  const first = app.createRoot(Root);
  const second = app.createRoot(Root);
  expect(first.prepared).toBe(false);
  await second.mount(fixture);
  await first.mount(fixture);
  expect(fixture.innerHTML).toBe("<span>second</span><span>first</span>");
  app.destroy();
});

test("prepare() is idempotent", async () => {
  class Root {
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
  class Root {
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

  class Root {
    static template = xml`<span>ok</span>`;
    setup() {
      onCleanup(() => {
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
  class Root {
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

test("mount() after destroy() rejects with AbortError without inserting", async () => {
  const steps: string[] = [];

  class Root {
    static template = xml`<span t-ref="this.el">ok</span>`;
    el = signal.ref();
    setup() {
      effect(() => {
        if (this.el()) steps.push("mounted");
      });
      onCleanup(() => steps.push("willDestroy"));
    }
  }

  const app = new App();
  const root = app.createRoot(Root);
  await root.prepare();
  root.destroy();
  expect(root.destroyed).toBe(true);

  // The target is perfectly valid here: nothing but the destroyed flag stops
  // the commit from resurrecting the finalized subtree.
  await expect(root.mount(fixture)).rejects.toMatchObject({ name: "AbortError" });
  expect(steps).toEqual(["willDestroy"]);
  expect(fixture.innerHTML).toBe("");
  app.destroy();
});

test("mount() after destroy() does not validate the target", async () => {
  class Root {
    static template = xml`<span>ok</span>`;
  }

  const app = new App();
  const root = app.createRoot(Root);
  await root.prepare();
  root.destroy();
  // A teardown often detaches the target before the root is destroyed: that
  // must not turn into a mount-time crash.
  const detached = document.createElement("div");
  await expect(root.mount(detached)).rejects.toMatchObject({ name: "AbortError" });
  app.destroy();
});

test("destroying a prepared tree aborts its pending read", async () => {
  const rpc = makeDeferred<string>();
  let request!: AbortSignal;
  class Root {
    static components = { Loading };
    static template = xml`<Loading><span t-ref="this.el" t-out="this.data()"/></Loading>`;
    el = signal.ref();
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

  class Root {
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

  class Root {
    static template = xml`<span>ok</span>`;
    setup() {
      onCleanup(() => steps.push("willDestroy"));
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

test.each(["root", "app"])(
  "destroying the %s before insertion settles a pending mount",
  async (owner) => {
    const released = vi.fn();
    class Root {
      static template = xml`<span>ok</span>`;
      setup() {
        onCleanup(released);
      }
    }
    const app = new App();
    const root = app.createRoot(Root);
    const mounting = root.mount(fixture);
    expect(mounting).toBe(root.promise);
    (owner === "root" ? root : app).destroy();
    await expect(mounting).rejects.toMatchObject({ name: "AbortError" });
    expect(fixture.innerHTML).toBe("");
    expect(released).toHaveBeenCalledTimes(1);
    app.destroy();
  }
);

test("teardown on a failed render preserves the original failure", async () => {
  const failure = new Error("render failed");
  class Root {
    static template = xml`<span t-out="this.fail()"/>`;
    fail() {
      throw failure;
    }
  }
  const app = new App();
  const root = app.createRoot(Root);
  await expect(root.mount(fixture)).rejects.toBe(failure);
  expect(root.destroyed).toBe(true);
  expect(fixture.innerHTML).toBe("");
});
