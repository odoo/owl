import { compile } from "@odoo/owl-compiler";
import {
  App,
  Component,
  onMounted,
  onWillPatch,
  onWillStart,
  proxy,
  STATUS,
  globalTemplates,
  TemplateSet,
  useProps,
  xml,
} from "../../src";
import { useApp } from "../../src/hooks";
import {
  elem,
  makeDeferred,
  makeTestFixture,
  nextMicroTick,
  nextTick,
  render,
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
    class SomeComponent extends Component {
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
    class SomeComponent extends Component {
      static template = xml`<div t-out="this.props.value"/>`;
      props = useProps();
    }

    const app = new App();
    await app.createRoot(SomeComponent, { props: { value: 333 } }).mount(fixture);
    expect(fixture.innerHTML).toBe("<div>333</div>");
  });

  test("can mount app in an iframe", async () => {
    class SomeComponent extends Component {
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
    class Child extends Component {
      static template = xml`<span>child</span>`;
      setup() {
        childRef = new WeakRef(this);
      }
    }
    class Parent extends Component {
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

  test("app: clear scheduler tasks on destroy", async () => {
    let def = makeDeferred();
    class B extends Component {
      static template = xml`B`;
      setup() {
        useLogLifecycle();
        onWillStart(() => def);
      }
    }
    class A extends Component {
      static template = xml`A<t t-if="this.state.value"><B/></t>`;
      static components = { B };
      state = proxy({ value: false });
      setup() {
        useLogLifecycle();
      }
    }

    const app = new App();
    const comp = await app.createRoot(A).mount(fixture);
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "A:setup",
        "A:willStart",
        "A:mounted",
      ]
    `);

    comp.state.value = true;
    await nextTick();
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "B:setup",
        "B:willStart",
      ]
    `);

    // rerender to force the instantiation of a new B component (destroying the first)
    render(comp);
    await nextMicroTick();
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "B:willDestroy",
        "B:setup",
        "B:willStart",
      ]
    `);

    app.destroy();
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "A:willUnmount",
        "B:willDestroy",
        "A:willDestroy",
      ]
    `);
  });

  test("destroying one root does not mount another pending root", async () => {
    const steps: string[] = [];

    class A extends Component {
      static template = xml`<span>A</span>`;
    }

    class B extends Component {
      static template = xml`<span>B</span>`;
      setup() {
        onMounted(() => steps.push("B:mounted"));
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

    class A extends Component {
      static template = xml`<span>A</span>`;
    }

    class B extends Component {
      static template = xml`<span>B</span>`;
      setup() {
        onMounted(() => steps.push("B:mounted"));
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

  test("deprecated template methods forward to the app's template set", async () => {
    class SomeComponent extends Component {
      static template = "hello";
    }
    const app = new App();
    expect(app.templates).toBeInstanceOf(TemplateSet);
    app.addTemplate("hello", `<div>hello</div>`);
    app.addTemplates(`<templates><div t-name="world">world</div></templates>`);
    expect(Object.keys(app.templates.rawTemplates)).toEqual(["hello", "world"]);
    expect(app.getTemplate("hello")).toBe(app.templates.getTemplate("hello"));
    await app.createRoot(SomeComponent).mount(fixture);
    expect(fixture.innerHTML).toBe("<div>hello</div>");
  });

  test("deprecated App.registerTemplate registers a global template", async () => {
    class SomeComponent extends Component {
      static template = "__app_register_template__";
    }
    App.registerTemplate("__app_register_template__", compile(`<div>global</div>`));
    expect(globalTemplates["__app_register_template__"]).toBeDefined();
    await new App().createRoot(SomeComponent).mount(fixture);
    expect(fixture.innerHTML).toBe("<div>global</div>");
    delete globalTemplates["__app_register_template__"];
  });

  test("can load templates from an object name-string", async () => {
    const templates = {
      hello: `<div class="hello">hello</div>`,
      world: `<div>world</div>`,
    };
    class SomeComponent extends Component {
      static template = "hello";
    }

    const app = new App({ templates });
    await app.createRoot(SomeComponent).mount(fixture);
    expect(fixture.querySelector(".hello")).toBeDefined();
    // Only the "hello" template is used, so the "world" template is not yet loaded
    expect(Object.keys(app.templates.templates)).toEqual(["hello"]);
    expect(Object.keys(app.templates.rawTemplates)).toEqual(["hello", "world"]);
  });

  test("can load precompiled templates from an object name-fn", async () => {
    // simulates the output of the `compile_templates` script, which produces
    // a `Record<string, TemplateFunction>` to be passed to the `App` config.
    const templates = {
      hello: compile(`<div class="hello">hello</div>`),
      world: compile(`<div>world</div>`),
    };
    class SomeComponent extends Component {
      static template = "hello";
    }

    const app = new App({ templates });
    await app.createRoot(SomeComponent).mount(fixture);
    expect(fixture.innerHTML).toBe(`<div class="hello">hello</div>`);
    expect(Object.keys(app.templates.rawTemplates)).toEqual(["hello", "world"]);
  });

  test("can mix string and precompiled templates in the templates config", async () => {
    const templates = {
      stringTpl: `<div class="from-string">hi</div>`,
      fnTpl: compile(`<div class="from-fn">hello</div>`),
    };
    class FromString extends Component {
      static template = "stringTpl";
    }
    class FromFn extends Component {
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

  test("can call processTask twice in a row without crashing", async () => {
    class Child extends Component {
      static template = xml`<div/>`;
      setup() {
        onWillPatch(() => app.scheduler.processTasks());
      }
    }
    class SomeComponent extends Component {
      static template = xml`parent<Child/>`;
      static components = { Child };
    }

    const app = new App();
    await app.createRoot(SomeComponent).mount(fixture);
    expect(fixture.innerHTML).toBe("parent<div></div>");
  });

  test("can add functions to the bdom", async () => {
    const steps: string[] = [];
    class SomeComponent extends Component {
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

  test("app creates and destroys a plugin manager", () => {
    const app = new App();
    expect(app.pluginManager.status).toBe(STATUS.MOUNTED);
    app.destroy();
    expect(app.pluginManager.status).toBe(STATUS.DESTROYED);
  });
});

describe("useApp", () => {
  test("destroy remove the widget from the DOM", async () => {
    let appFromComponent = null;
    class SomeComponent extends Component {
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
    class SomeComponent extends Component {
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
