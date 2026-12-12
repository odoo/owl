import { App, computed, signal, xml } from "../../src";
import { makeTestFixture, snapshotEverything, waitScheduler } from "../helpers";

snapshotEverything();

// -----------------------------------------------------------------------------
// t-ref
// -----------------------------------------------------------------------------

describe("t-ref", () => {
  test("can get a ref on a node", async () => {
    class Root {
      static template = xml`<div><span t-ref="this.myspan"/></div>`;
      myspan = signal.ref();
    }
    const app = new App(),
      host = makeTestFixture();
    const root = app.createRoot(Root);
    await root.prepare();
    const ref = root.node!.instance as Root;
    expect(ref.myspan()).toBeNull();
    await root.mount(host);
    expect(ref.myspan()).toBe(host.querySelector("span"));
    app.destroy();
    expect(ref.myspan()).toBeNull();
  });

  test("refs in a loop", async () => {
    class Root {
      static template = xml`<div t-foreach="this.items" t-as="item" t-key="item.id" t-ref="item.ref" t-out="item.id"/>`;
      items = [1, 2, 3].map((id) => ({ id, ref: signal.ref() }));
      refs = computed(() => this.items.map((i) => i.ref()));
    }
    const app = new App(),
      host = makeTestFixture();
    const root = app.createRoot(Root);
    await root.prepare();
    const instance = root.node!.instance as Root;
    expect(instance.refs()).toEqual([null, null, null]);
    await root.mount(host);
    instance.refs().forEach((el, i) => expect(el).toBe(host.children[i]));
    app.destroy();
    expect(instance.refs()).toEqual([null, null, null]);
  });

  test.each([false, true])("conditional ref with static sibling %s", async (sibling) => {
    class Root {
      static template = xml`<div><span t-if="this.show()" t-ref="this.name"/>${sibling ? '<p t-ref="this.p"/>' : ""}</div>`;
      show = signal(false);
      name = signal.ref();
      p = signal.ref();
    }
    const app = new App(),
      host = makeTestFixture();
    const root = await app.createRoot(Root).mount(host);
    const p = root.p();
    expect(p).toBe(host.querySelector("p"));
    expect(root.name()).toBeNull();
    root.show.set(true);
    await waitScheduler();
    expect(root.name()!.tagName).toBe("SPAN");
    expect(root.p()).toBe(p);
    root.show.set(false);
    await waitScheduler();
    expect(root.name()).toBeNull();
    expect(root.p()).toBe(p);
    app.destroy();
    expect(root.p()).toBeNull();
  });

  test("ref in a t-call", async () => {
    class Root {
      static template = xml`<div><t t-call="sub"/></div>`;
      name = signal.ref();
    }
    const app = new App();
    app.addTemplate("sub", '<div>1<span t-ref="this.name"/>2</div>');
    const root = await app.createRoot(Root).mount(makeTestFixture());
    expect(root.name()!.tagName).toBe("SPAN");
    app.destroy();
    expect(root.name()).toBeNull();
  });
});
