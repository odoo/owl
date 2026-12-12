import * as helpers from "../../src/internal";
import { compile } from "@odoo/owl-compiler";
import { App, computed, Loading, getAbortSignal, proxy, useProps, xml } from "../../src";
import { useApp } from "../../src/hooks";
import {
  observeInsertion,
  elem,
  makeDeferred,
  makeTestFixture,
  nextTick,
  snapshotEverything,
  steps,
  useLogLifecycle,
} from "../helpers";

let fixture: HTMLElement;

snapshotEverything();

beforeEach(() => {
  fixture = makeTestFixture();
});

describe("app", () => {
  test("destroy remove the widget from the DOM", async () => {
    class SomeComponent {
      static template = xml`<div/>`;
    }

    const app = new App();
    const root = app.createRoot(SomeComponent);
    const comp = await root.mount(fixture);
    const el = elem(comp);
    expect(document.contains(el)).toBe(true);
    app.destroy();
    expect(document.contains(el)).toBe(false);
    expect(root.destroyed).toBe(true);
  });

  test("can configure an app with props", async () => {
    class SomeComponent {
      static template = xml`<div t-out="this.props.value"/>`;
      props = useProps();
    }

    const app = new App();
    await app.createRoot(SomeComponent, { props: { value: 333 } }).mount(fixture);
    expect(fixture.innerHTML).toBe("<div>333</div>");
  });

  test("can mount app in an iframe", async () => {
    class SomeComponent {
      static template = xml`<div class="my-div"/>`;
    }

    const iframe = document.createElement("iframe");
    fixture.appendChild(iframe);
    const app = new App();
    const iframeDoc = iframe.contentDocument!;
    const root = app.createRoot(SomeComponent);
    await root.mount(iframeDoc.body);
    const div = iframeDoc.querySelector(".my-div");
    expect(div).not.toBe(null);
    expect(iframeDoc.contains(div)).toBe(true);
    app.destroy();
    expect(iframeDoc.contains(div)).toBe(false);
    expect(root.destroyed).toBe(true);
  });

  test("a mounted root does not keep the components of its first render alive", async () => {
    const { setFlagsFromString } = await import("node:v8");
    const { runInNewContext } = await import("node:vm");
    setFlagsFromString("--expose-gc");
    const gc: () => void = runInNewContext("gc");

    let childRef: WeakRef<object> | null = null;
    class Child {
      static template = xml`<span>child</span>`;
      setup() {
        childRef = new WeakRef(this);
      }
    }
    class Parent {
      static template = xml`<div><Child t-if="this.state.show"/></div>`;
      static components = { Child };
      state = proxy({ show: true });
    }

    const app = new App();
    const root = app.createRoot(Parent);
    const parent = await root.mount(fixture);
    parent.state.show = false;
    await nextTick();
    expect(fixture.innerHTML).toBe("<div></div>");
    expect(root.prepared).toBe(true);

    // a WeakRef target is kept until the end of the current task
    await new Promise((resolve) => setTimeout(resolve));
    gc();
    expect(childRef!.deref()).toBe(undefined);
    app.destroy();
  });

  test("destroy aborts a pending child and drops its queued updates", async () => {
    const def = makeDeferred<string>();
    let request!: AbortSignal;
    class B {
      static template = xml`<b t-out="this.value()"/>`;
      value = computed(() => {
        request = getAbortSignal();
        return def;
      });
      setup() {
        useLogLifecycle();
      }
    }
    class A {
      static template = xml`A<Loading><B t-if="this.state.value"/></Loading>`;
      static components = { B, Loading };
      state = proxy({ value: false });
      setup() {
        useLogLifecycle();
      }
    }
    const app = new App();
    const comp = await app.createRoot(A).mount(fixture);
    comp.state.value = true;
    await nextTick();
    expect(steps.splice(0)).toEqual(["A:setup", "A:mounted", "B:setup"]);
    comp.state.value = false;
    app.destroy();
    expect(request.aborted).toBe(true);
    def.resolve("late");
    await nextTick();
    expect(steps.splice(0)).toEqual(["B:willDestroy", "A:willDestroy"]);
    expect(fixture.innerHTML).toBe("");
  });

  test("destroying one root does not mount another pending root", async () => {
    const steps: string[] = [];

    class A {
      static template = xml`<span>A</span>`;
    }

    class B {
      static template = xml`<span>B</span>`;
      setup() {
        observeInsertion(() => steps.push("B:mounted"));
      }
    }

    const app = new App();
    const rootA = app.createRoot(A);
    await rootA.mount(fixture);

    const target = document.createElement("div");
    document.body.appendChild(target);
    const rootB = app.createRoot(B);
    const mountedB = rootB.mount(target);
    expect(target.innerHTML).toBe("");

    rootA.destroy();
    expect(target.innerHTML).toBe("");
    expect(steps).toEqual([]);

    await mountedB;
    expect(target.innerHTML).toBe("<span>B</span>");
    expect(steps).toEqual(["B:mounted"]);
    app.destroy();
    target.remove();
  });

  test("destroying an app does not mount pending roots", async () => {
    const steps: string[] = [];

    class A {
      static template = xml`<span>A</span>`;
    }

    class B {
      static template = xml`<span>B</span>`;
      setup() {
        observeInsertion(() => steps.push("B:mounted"));
      }
    }

    const app = new App();
    await app.createRoot(A).mount(fixture);

    const target = document.createElement("div");
    document.body.appendChild(target);
    app.createRoot(B).mount(target);
    expect(target.innerHTML).toBe("");

    app.destroy();
    expect(target.innerHTML).toBe("");
    expect(steps).toEqual([]);
    target.remove();
  });

  test("can load templates from an object name-string", async () => {
    const templates = {
      hello: `<div class="hello">hello</div>`,
      world: `<div>world</div>`,
    };
    class SomeComponent {
      static template = "hello";
    }

    const app = new App({ templates });
    await app.createRoot(SomeComponent).mount(fixture);
    expect(fixture.querySelector(".hello")).toBeDefined();
    // Only the "hello" template is used, so the "world" template is not yet loaded
    expect(Object.keys(app.templates)).toEqual(["hello"]);
    expect(Object.keys(app.rawTemplates)).toEqual(["hello", "world"]);
  });

  test("can load precompiled templates from an object name-fn", async () => {
    // simulates the output of the `compile_templates` script, which produces
    // a `Record<string, Template>` to be passed to the `App` config.
    const templates = {
      hello: compile(`<div class="hello">hello</div>`)(helpers),
      world: compile(`<div>world</div>`)(helpers),
    };
    class SomeComponent {
      static template = "hello";
    }

    const app = new App({ templates });
    await app.createRoot(SomeComponent).mount(fixture);
    expect(fixture.innerHTML).toBe(`<div class="hello">hello</div>`);
    expect(Object.keys(app.rawTemplates)).toEqual(["hello", "world"]);
  });

  test("can mix string and precompiled templates in the templates config", async () => {
    const templates = {
      stringTpl: `<div class="from-string">hi</div>`,
      fnTpl: compile(`<div class="from-fn">hello</div>`)(helpers),
    };
    class FromString {
      static template = "stringTpl";
    }
    class FromFn {
      static template = "fnTpl";
    }
    const app = new App({ templates });
    await app.createRoot(FromString).mount(fixture);
    expect(fixture.innerHTML).toBe(`<div class="from-string">hi</div>`);
    app.destroy();

    fixture = makeTestFixture();
    const app2 = new App({ templates });
    await app2.createRoot(FromFn).mount(fixture);
    expect(fixture.innerHTML).toBe(`<div class="from-fn">hello</div>`);
  });

  test("a second update scheduled during a flush reaches the DOM", async () => {
    class Root {
      static template = xml`<b t-out="this.read()"/><i t-out="this.state.b"/>`;
      state = proxy({ a: 0, b: 0 });
      read() {
        this.state.b = this.state.a + 1;
        return this.state.a;
      }
    }
    const app = new App();
    const root = await app.createRoot(Root).mount(fixture);
    root.state.a = 2;
    await nextTick();
    expect(fixture.innerHTML).toBe("<b>2</b><i>3</i>");
    app.destroy();
  });

  test("can add functions to the bdom", async () => {
    const steps: string[] = [];
    class SomeComponent {
      static template = xml`<div t-on-click="() => __globals__.plop('click')" class="my-div"/>`;
    }
    const app = new App({
      globalValues: {
        plop: (string: any) => {
          steps.push(string);
        },
      },
    });
    await app.createRoot(SomeComponent).mount(fixture);
    expect(fixture.innerHTML).toBe(`<div class="my-div"></div>`);
    fixture.querySelector("div")!.click();
    expect(steps).toEqual(["click"]);
  });

  test("app owns its scope until destruction", () => {
    const app = new App();
    expect(app.scope.isDestroyed()).toBe(false);
    app.destroy();
    expect(app.scope.isDestroyed()).toBe(true);
  });
});

describe("useApp", () => {
  test("destroy remove the widget from the DOM", async () => {
    let appFromComponent = null;
    class SomeComponent {
      static template = xml`<div/>`;
      setup() {
        appFromComponent = useApp();
      }
    }
    const app = new App();
    await app.createRoot(SomeComponent).mount(fixture);
    expect(appFromComponent).toBe(app);
  });

  test("destroying app does not crash if root component crashed in setup", async () => {
    class SomeComponent {
      static template = xml`<div/>`;
      setup() {
        throw new Error("setup error");
      }
    }

    const app = new App();
    const root = app.createRoot(SomeComponent);
    await expect(root.mount(fixture)).rejects.toThrow("setup error");
    expect(() => app.destroy()).not.toThrow();
  });
});
