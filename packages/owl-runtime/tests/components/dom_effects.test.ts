import {
  App,
  computed,
  effect,
  immediateEffect,
  Loading,
  onCleanup,
  Portal,
  signal,
  xml,
} from "../../src";
import { Branch, create, disposeTree, mountTree, onInsertion } from "../../src/rendering/content";
import { makeDeferred, makeTestFixture, nextTick } from "../helpers";

let fixture: HTMLElement;
beforeEach(() => {
  fixture = makeTestFixture();
});

test("siblings attached during insertion mount and dispose in registration order", () => {
  const steps: string[] = [];
  const parent = new Branch(null);
  const first = new Branch(parent);
  create(first, () => onCleanup(() => steps.push("remove first")));
  onInsertion(first, () => {
    steps.push("first");
    const second = new Branch(parent);
    create(second, () => onCleanup(() => steps.push("remove second")));
    onInsertion(second, () => steps.push("second"));
  });
  onInsertion(parent, () => steps.push("parent"));
  mountTree(parent);
  disposeTree(parent);
  expect(steps).toEqual(["first", "second", "parent", "remove first", "remove second"]);
});

test("removing an only child releases the branch before the next insertion", () => {
  const parent = new Branch(null);
  const first = new Branch(parent);
  expect(parent.children).toBe(first);
  disposeTree(first);
  expect(parent.children).toBeUndefined();
  const next = new Branch(parent);
  expect(parent.children).toBe(next);
  disposeTree(parent);
  expect(parent.children).toBeUndefined();
});

test("discarding prepared content never exposes its refs", async () => {
  const input = signal.ref();
  const seen: (HTMLElement | null)[] = [];
  class Form {
    static template = xml`<input t-ref="this.input"/>`;
    input = input;
    setup() {
      immediateEffect(() => seen.push(this.input()));
    }
  }
  const app = new App();
  const root = app.createRoot(Form);
  await root.prepare();
  app.destroy();
  expect(seen).toEqual([null]);
});

test("one effect run per inserted element, with cleanup after removal", async () => {
  const steps: string[] = [];
  class Form {
    static template = xml`<input t-if="this.show()" t-key="this.id()" t-ref="this.input"/>`;
    input = signal.ref(HTMLInputElement);
    show = signal(true);
    id = signal(0);
    setup() {
      effect(() => {
        const input = this.input();
        if (!input) return;
        input.focus();
        steps.push("focus " + (document.activeElement === input));
        return () => steps.push("removed " + !input.isConnected);
      });
    }
  }
  const app = new App();
  const form = await app.createRoot(Form).mount(fixture);
  expect(steps.splice(0)).toEqual(["focus true"]);
  const original = form.input();
  form.id.set(1);
  await nextTick();
  expect(form.input()).not.toBe(original);
  expect(steps.splice(0)).toEqual(["removed true", "focus true"]);
  form.show.set(false);
  await nextTick();
  expect(form.input()).toBeNull();
  expect(steps.splice(0)).toEqual(["removed true"]);
  form.show.set(true);
  await nextTick();
  app.destroy();
  expect(form.input()).toBeNull();
  expect(steps).toEqual(["focus true", "removed true"]);
});

test.each([true, false])(
  "a new ref waits for reveal (same update as suspension: %s)",
  async (sameUpdate) => {
    const request = makeDeferred<string>();
    const seen: boolean[] = [];
    class Form {
      static components = { Loading };
      static template = xml`<Loading>
      <b t-out="this.value()"/>
      <input t-if="this.edit()" t-ref="this.input"/>
    </Loading>`;
      edit = signal(false);
      refresh = signal(false);
      value = computed(() => (this.refresh() ? request : "initial"));
      input = signal.ref();
      setup() {
        immediateEffect(() => {
          const input = this.input();
          if (input) seen.push(input.isConnected);
        });
      }
    }
    const app = new App();
    const form = await app.createRoot(Form).mount(fixture);
    form.refresh.set(true);
    if (!sameUpdate) await nextTick();
    form.edit.set(true);
    await nextTick();
    expect(form.input()).toBeNull();
    expect(seen).toEqual([]);
    request.resolve("done");
    await nextTick();
    expect(form.input()).toBe(fixture.querySelector("input"));
    expect(seen).toEqual([true]);
    app.destroy();
  }
);

test("a portal follows a sibling ref and disposes its old DOM before cleanup", async () => {
  const steps: string[] = [];
  class Editor {
    static template = xml`<input t-ref="this.el"/>`;
    el = signal.ref();
    setup() {
      effect(() => {
        const el = this.el();
        if (!el) return;
        steps.push("insert " + el.isConnected);
        return () => steps.push("remove " + !el.isConnected);
      });
    }
  }
  class Root {
    static components = { Portal, Editor };
    static template = xml`
      <Portal target="this.target"><Editor/></Portal>
      <section t-key="this.id()" t-ref="this.target"/>`;
    target = signal.ref();
    id = signal(0);
  }
  const app = new App();
  const root = await app.createRoot(Root).mount(fixture);
  await nextTick();
  expect(steps.splice(0)).toEqual(["insert true"]);
  const old = root.target()!;
  root.id.set(1);
  await nextTick();
  expect(old.innerHTML).toBe("");
  expect(root.target()!.innerHTML).toBe("<input>");
  expect(steps.splice(0)).toEqual(["remove true", "insert true"]);
  app.destroy();
  expect(steps).toEqual(["remove true"]);
});

test("moving a portal keeps its editor alive until removal from the external target", async () => {
  const target = fixture.appendChild(document.createElement("section"));
  const events: string[] = [];
  class Editor {
    static template = xml`<input t-ref="this.el"/>`;
    el = signal.ref();
    setup() {
      effect(() => {
        const el = this.el();
        if (!el) return;
        events.push("start");
        return () => events.push(el.isConnected ? "connected" : "removed");
      });
    }
  }
  class Root {
    static components = { Portal, Editor };
    static template = xml`
      <Portal target="this.target" position="this.position"><Editor/></Portal>
      <Portal target="this.target" position="() => 1"><b/></Portal>`;
    target = target;
    position = signal(0);
  }
  const app = new App();
  const root = await app.createRoot(Root).mount(fixture);
  const el = target.firstElementChild!;
  expect(el.tagName).toBe("INPUT");
  root.position.set(2);
  await nextTick();
  expect(target.lastElementChild).toBe(el);
  expect(events).toEqual(["start"]);
  app.destroy();
  expect(target.isConnected).toBe(true);
  expect(target.childNodes.length).toBe(0);
  expect(events).toEqual(["start", "removed"]);
});
