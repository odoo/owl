import {
  App,
  computed,
  effect,
  Loading,
  mount,
  signal,
  onCleanup,
  proxy,
  STATUS,
  useProps,
  useScope,
  xml,
} from "../../src";
import {
  observeInsertion,
  elem,
  logStep,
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

describe("lifecycle hooks", () => {
  test("basic checks for a component", async () => {
    expect.assertions(6); // 1 for snapshots
    class Test {
      static template = xml`<span>test</span>`;
      scope = useScope();

      setup() {
        expect(this.scope.status).toBe(STATUS.NEW);
      }
    }

    const app = new App();

    const component = await app.createRoot(Test).mount(fixture);

    expect(fixture.innerHTML).toBe("<span>test</span>");
    expect(component.scope.status).toBe(STATUS.MOUNTED);

    app.destroy();

    expect(fixture.innerHTML).toBe("");
    expect(component.scope.status).toBe(STATUS.DESTROYED);
  });

  test("mounted hook is called if mounted in DOM", async () => {
    let mounted = false;
    class Test {
      static template = xml`<div/>`;

      setup() {
        observeInsertion(() => {
          mounted = true;
        });
      }
    }
    await mount(Test, fixture);
    expect(mounted).toBe(true);
  });

  test("mounted hook is called on subcomponents, in proper order", async () => {
    const steps: any[] = [];

    class Child {
      static template = xml`<div/>`;
      setup() {
        observeInsertion(() => {
          expect(document.body.contains(elem(this))).toBe(true);
          steps.push("child:mounted");
        });
      }
    }

    class Parent {
      static template = xml`<div><Child /></div>`;
      static components = { Child };
      setup() {
        observeInsertion(() => {
          steps.push("parent:mounted");
        });
      }
    }
    await mount(Parent, fixture);
    expect(steps).toEqual(["child:mounted", "parent:mounted"]);
    Object.freeze(steps);
  });

  test("mounted, willunmount, willdestroy hook, same component, in proper order", async () => {
    let steps: any[] = [];

    class Parent {
      static template = xml`<div></div>`;
      setup() {
        observeInsertion(() => {
          steps.push("parent:mounted1");
        });
        observeInsertion(() => {
          steps.push("parent:mounted2");
        });
        onCleanup(() => {
          steps.push("parent:willDestroy1");
        });
        onCleanup(() => {
          steps.push("parent:willDestroy2");
        });
      }
    }

    const app = new App();
    await app.createRoot(Parent).mount(fixture);
    expect(steps).toEqual(["parent:mounted1", "parent:mounted2"]);
    steps.length = 0;
    app.destroy();
    expect(steps).toEqual(["parent:willDestroy2", "parent:willDestroy1"]);
    Object.freeze(steps);
  });

  test("various hooks are called on subsubcomponents, in proper order", async () => {
    const steps: any[] = [];

    class ChildChild {
      static template = xml`<div/>`;
      setup() {
        observeInsertion(() => {
          steps.push("childchild:mounted");
        });
        onCleanup(() => {
          steps.push("childchild:willDestroy");
        });
      }
    }

    class Child {
      static template = xml`<div><ChildChild /></div>`;
      static components = { ChildChild };
      setup() {
        observeInsertion(() => {
          steps.push("child:mounted");
        });
        onCleanup(() => {
          steps.push("child:willDestroy");
        });
      }
    }

    class Parent {
      static template = xml`<div><t t-if="this.state.flag"><Child/></t></div>`;
      static components = { Child };
      state = proxy({ flag: false });
      setup() {
        observeInsertion(() => {
          steps.push("parent:mounted");
        });
        onCleanup(() => {
          steps.push("parent:willDestroy");
        });
      }
    }

    const app = new App();
    const widget = await app.createRoot(Parent).mount(fixture);
    expect(steps).toEqual(["parent:mounted"]);
    widget.state.flag = true;
    await nextTick();
    app.destroy();
    expect(steps).toEqual([
      "parent:mounted",
      "childchild:mounted",
      "child:mounted",

      "childchild:willDestroy",
      "child:willDestroy",
      "parent:willDestroy",
    ]);
    Object.freeze(steps);
  });

  test("nested effects see the updated DOM after prop propagation", async () => {
    const seen: string[] = [];
    function observe(label: string, read: () => number) {
      effect(() => {
        const n = read();
        if (n === 2) seen.push(label + ":" + fixture.textContent);
      });
    }
    class Leaf {
      static template = xml`<b t-out="this.props.n"/>`;
      props = useProps();
      setup() {
        observe("leaf", () => this.props.n);
      }
    }
    class Child {
      static components = { Leaf };
      static template = xml`<Leaf n="this.props.n"/>`;
      props = useProps();
      setup() {
        observe("child", () => this.props.n);
      }
    }
    class Root {
      static components = { Child };
      static template = xml`<Child n="this.n()"/>`;
      n = signal(1);
      setup() {
        observe("root", this.n);
      }
    }
    const root = await mount(Root, fixture);
    root.n.set(2);
    await nextTick();
    expect(seen).toEqual(["root:2", "child:2", "leaf:2"]);
  });

  test("setup and mount on subwidget rendered after main is mounted in some other position", async () => {
    const steps: string[] = [];

    class Child {
      static template = xml`<div/>`;

      setup() {
        steps.push("child:setup");
        observeInsertion(() => {
          steps.push("child:mounted");
        });
      }
    }

    class Parent {
      // the t-else part in the template is important. This is
      // necessary to have a situation that could confuse the vdom
      // patching algorithm
      static template = xml`
        <div>
          <t t-if="this.state.ok">
            <Child />
          </t>
          <t t-else="">
            <div/>
          </t>
        </div>`;

      static components = { Child };
      state = proxy({ ok: false });
    }
    const parent = await mount(Parent, fixture);
    expect(steps).toEqual([]);
    parent.state.ok = true;
    await nextTick();
    expect(steps).toEqual(["child:setup", "child:mounted"]);
    Object.freeze(steps);
    Object.freeze(steps);
  });

  test("components are unmounted destroyed if no longer in DOM", async () => {
    let steps: string[] = [];

    class Child {
      static template = xml`<div/>`;
      setup() {
        steps.push("setup");
        observeInsertion(() => {
          steps.push("mounted");
        });
        onCleanup(() => {
          steps.push("willunmount");
        });
      }
    }
    class Parent {
      static template = xml`<t t-if="this.state.ok"><Child /></t>`;
      static components = { Child };
      state = proxy({ ok: true });
    }

    const parent = await mount(Parent, fixture);
    expect(steps).toEqual(["setup", "mounted"]);
    parent.state.ok = false;
    await nextTick();
    expect(steps).toEqual(["setup", "mounted", "willunmount"]);
    Object.freeze(steps);
  });

  test("components are unmounted and destroyed if no longer in DOM, even after updateprops", async () => {
    class Child {
      static template = xml`<span><t t-out="this.props.n"/></span>`;
      props = useProps();
      setup() {
        useLogLifecycle();
      }
    }

    class Parent {
      static template = xml`
          <div t-if="this.state.flag">
            <Child n="this.state.n"/>
          </div>
      `;
      static components = { Child };
      setup() {
        useLogLifecycle();
      }
      state = proxy({ n: 0, flag: true });
      increment() {
        this.state.n += 1;
      }
      toggleSubWidget() {
        this.state.flag = !this.state.flag;
      }
    }

    const parent = await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div><span>0</span></div>");
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Parent:setup",
        "Child:setup",
        "Child:mounted",
        "Parent:mounted",
      ]
    `);

    parent.increment();
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><span>1</span></div>");
    expect(steps.splice(0)).toMatchInlineSnapshot(`[]`);

    parent.toggleSubWidget();
    await nextTick();
    expect(fixture.innerHTML).toBe("");
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Child:willDestroy",
      ]
    `);
  });

  test("hooks are called in proper order in widget creation/destruction", async () => {
    class Child {
      static template = xml`<div/>`;
      setup() {
        useLogLifecycle();
      }
    }

    class Parent {
      static template = xml`<div><Child/></div>`;
      static components = { Child };
      setup() {
        useLogLifecycle();
      }
    }

    const app = new App();
    await app.createRoot(Parent).mount(fixture);
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Parent:setup",
        "Child:setup",
        "Child:mounted",
        "Parent:mounted",
      ]
    `);

    app.destroy();
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Child:willDestroy",
        "Parent:willDestroy",
      ]
    `);
  });

  test("only a value change triggers the DOM effect", async () => {
    const seen: string[] = [];
    class Root {
      static template = xml`<div t-out="this.value()"/>`;
      value = signal(1);
      setup() {
        effect(() => {
          this.value();
          seen.push(fixture.innerHTML);
        });
      }
    }
    const root = await mount(Root, fixture);
    root.value.set(1);
    await nextTick();
    expect(seen).toEqual([""]);
    root.value.set(3);
    await nextTick();
    expect(seen).toEqual(["", "<div>3</div>"]);
  });

  test("effect sees the updated prop", async () => {
    let n = 0;

    class Child {
      static template = xml`<div/>`;
      props = useProps(["a"]);
      setup() {
        effect(() => {
          if (this.props.a === 2) n++;
        });
      }
    }
    class Parent {
      static template = xml`<div><Child a="this.state.a"/></div>`;
      state = proxy({ a: 1 });
      static components = { Child };
    }

    const widget = await mount(Parent, fixture);
    expect(n).toBe(0);

    widget.state.a = 2;
    await nextTick();
    expect(n).toBe(1);
  });

  test("lifecycle semantics", async () => {
    class Child {
      static template = xml`<div/>`;
      setup() {
        useLogLifecycle();
      }
    }
    class Parent {
      static template = xml`<div><Child a="this.state.a"/></div>`;
      static components = { Child };
      state = proxy({ a: 1 });
      setup() {
        useLogLifecycle();
      }
    }

    const app = new App();
    await app.createRoot(Parent).mount(fixture);
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Parent:setup",
        "Child:setup",
        "Child:mounted",
        "Parent:mounted",
      ]
    `);

    app.destroy();
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Child:willDestroy",
        "Parent:willDestroy",
      ]
    `);
  });

  test("lifecycle semantics, part 2", async () => {
    class GrandChild {
      static template = xml`<div/>`;
      setup() {
        useLogLifecycle();
      }
    }
    class Child {
      static template = xml`<GrandChild/>`;
      static components = { GrandChild };
      setup() {
        useLogLifecycle();
      }
    }

    class Parent {
      static template = xml`<Child t-if="this.state.hasChild"/>`;
      static components = { Child };
      state = proxy({ hasChild: false });
      setup() {
        useLogLifecycle();
      }
    }

    const app = new App();
    const parent = await app.createRoot(Parent).mount(fixture);
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Parent:setup",
        "Parent:mounted",
      ]
    `);

    parent.state.hasChild = true;
    await nextTick();
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Child:setup",
        "GrandChild:setup",
        "GrandChild:mounted",
        "Child:mounted",
      ]
    `);

    app.destroy();
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "GrandChild:willDestroy",
        "Child:willDestroy",
        "Parent:willDestroy",
      ]
    `);
  });

  test("lifecycle semantics, part 3", async () => {
    class GrandChild {
      static template = xml`<div/>`;
      setup() {
        useLogLifecycle();
      }
    }
    class Child {
      static template = xml`<GrandChild/>`;
      static components = { GrandChild };
      setup() {
        useLogLifecycle();
      }
    }

    class Parent {
      static template = xml`<Child t-if="this.state.hasChild"/>`;
      static components = { Child };
      state = proxy({ hasChild: false });
      setup() {
        useLogLifecycle();
      }
    }

    const app = new App();
    const parent = await app.createRoot(Parent).mount(fixture);
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Parent:setup",
        "Parent:mounted",
      ]
    `);

    parent.state.hasChild = true;
    // immediately destroy everything
    app.destroy();
    await nextTick();
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Parent:willDestroy",
      ]
    `);
  });

  test("lifecycle semantics, part 4", async () => {
    let def = makeDeferred();

    class GrandChild {
      static template = xml`<div t-out="this.data()"/>`;
      data = computed(() => def);
      setup() {
        useLogLifecycle();
      }
    }
    class Child {
      static template = xml`<GrandChild/>`;
      static components = { GrandChild };
      setup() {
        useLogLifecycle();
      }
    }

    class Parent {
      static template = xml`<Loading><Child t-if="this.state.hasChild"/></Loading>`;
      static components = { Child, Loading };
      state = proxy({ hasChild: false });
      setup() {
        useLogLifecycle();
      }
    }

    const app = new App();
    const parent = await app.createRoot(Parent).mount(fixture);

    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Parent:setup",
        "Parent:mounted",
      ]
    `);

    parent.state.hasChild = true;
    await nextTick();
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Child:setup",
        "GrandChild:setup",
      ]
    `);

    app.destroy();
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "GrandChild:willDestroy",
        "Child:willDestroy",
        "Parent:willDestroy",
      ]
    `);
  });

  test("lifecycle semantics, part 5", async () => {
    class Child {
      static template = xml`<div/>`;
      setup() {
        useLogLifecycle();
      }
    }

    class Parent {
      static template = xml`<Child t-if="this.state.hasChild"/>`;
      static components = { Child };
      state = proxy({ hasChild: true });
      setup() {
        useLogLifecycle();
      }
    }

    const parent = await mount(Parent, fixture);
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Parent:setup",
        "Child:setup",
        "Child:mounted",
        "Parent:mounted",
      ]
    `);

    parent.state.hasChild = false;
    await nextTick();
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Child:willDestroy",
      ]
    `);
  });

  test("lifecycle semantics, part 6", async () => {
    class Child {
      static template = xml`<div/>`;
      setup() {
        useLogLifecycle();
      }
    }

    class Parent {
      static template = xml`<Child value="this.state.value" />`;
      static components = { Child };
      state = proxy({ value: 1 });
      setup() {
        useLogLifecycle();
      }
    }

    const parent = await mount(Parent, fixture);
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Parent:setup",
        "Child:setup",
        "Child:mounted",
        "Parent:mounted",
      ]
    `);

    parent.state.value = 2;
    await nextTick();
    expect(steps.splice(0)).toMatchInlineSnapshot(`[]`);
  });

  // TODO: rename (remove? seems covered by lifecycle semantics)
  test("sub widget (inside sub node): hooks are correctly called", async () => {
    let created = false;
    let mounted = false;

    class Child {
      static template = xml`<div/>`;
      setup() {
        created = true;
        observeInsertion(() => {
          mounted = true;
        });
      }
    }
    class Parent {
      static template = xml`<Child t-if="this.state.flag"/>`;
      static components = { Child };
      state = proxy({ flag: false });
    }
    const parent = await mount(Parent, fixture);
    expect(created).toBe(false);
    expect(mounted).toBe(false);

    parent.state.flag = true;
    await nextTick();
    expect(mounted).toBe(true);
    expect(created).toBe(true);
  });

  // TODO: rename (corresponds to https://github.com/odoo/owl/blob/master/doc/v3/owl/reference/concurrency_model.md#semantics)
  test("component semantics", async () => {
    class TestWidget {
      name: string = "test";
      setup() {
        useLogLifecycle();
      }
    }
    class B extends TestWidget {
      static template = xml`<div>B</div>`;
      name = "B";
    }
    class D extends TestWidget {
      static template = xml`<div>D</div>`;
      name = "D";
    }
    class E extends TestWidget {
      static template = xml`<div>E</div>`;
      name = "E";
    }

    class F extends TestWidget {
      static template = xml`<div>F</div>`;
      name = "F";
    }
    let c: C;
    class C extends TestWidget {
      static template = xml`
        <div>C<D />
          <E t-if="this.state.flag" />
          <F t-else="!this.state.flag" />
        </div>`;
      static components = { D, E, F };
      name = "C";
      state = proxy({ flag: true });

      setup() {
        c = this;
        super.setup();
      }
    }
    class A extends TestWidget {
      static template = xml`<div>A<B /><C /></div>`;
      static components = { B, C };
      name = "A";
    }

    await mount(A, fixture);
    expect(fixture.innerHTML).toBe(`<div>A<div>B</div><div>C<div>D</div><div>E</div></div></div>`);
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "A:setup",
        "B:setup",
        "C:setup",
        "D:setup",
        "E:setup",
        "B:mounted",
        "D:mounted",
        "E:mounted",
        "C:mounted",
        "A:mounted",
      ]
    `);

    // update
    c!.state.flag = false;
    await nextTick();
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "F:setup",
        "E:willDestroy",
        "F:mounted",
      ]
    `);
  });

  test("mounted hook is called on every mount, not just the first one", async () => {
    class Child {
      static template = xml`<div>child</div>`;
      setup() {
        useLogLifecycle();
      }
    }

    class Parent {
      static template = xml`<Child t-if="this.state.hasChild"/>`;
      static components = { Child };
      state = proxy({ hasChild: true });
      setup() {
        useLogLifecycle();
      }
    }

    const parent = await mount(Parent, fixture);
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Parent:setup",
        "Child:setup",
        "Child:mounted",
        "Parent:mounted",
      ]
    `);

    parent.state.hasChild = false;
    await nextTick();
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Child:willDestroy",
      ]
    `);

    parent.state.hasChild = true;
    await nextTick();
    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "Child:setup",
        "Child:mounted",
      ]
    `);
  });

  test("an insertion callback can update a binding without remounting", async () => {
    class Root {
      static template = xml`<span t-out="this.message()"/>`;
      message = signal("");
      setup() {
        observeInsertion(() => {
          expect(fixture.innerHTML).toBe("<span></span>");
          this.message.set("ready");
        });
      }
    }
    await mount(Root, fixture);
    expect(fixture.innerHTML).toBe("<span>ready</span>");
  });

  test.each(["effect", "cleanup"])(
    "writes during %s schedule a subsequent DOM update",
    async (phase) => {
      const trigger = signal(false);
      class Root {
        static template = xml`<span t-out="this.message()"/>`;
        message = signal("");
        setup() {
          effect(() => {
            if (trigger()) {
              if (phase === "effect") this.message.set("ready");
            } else if (phase === "cleanup") {
              onCleanup(() => this.message.set("ready"));
            }
          });
        }
      }
      await mount(Root, fixture);
      expect(fixture.innerHTML).toBe("<span></span>");
      trigger.set(true);
      await nextTick();
      expect(fixture.innerHTML).toBe("<span>ready</span>");
    }
  );

  test("insertion and cleanup closures capture the component", async () => {
    let instance: any;

    class Test {
      static template = xml`<t t-out="this.props.rev" />`;
      props = useProps();
      setup() {
        instance = this;
        observeInsertion(() => this.record("insert"));
        onCleanup(() => this.record("cleanup"));
      }
      record(name: string) {
        expect(this).toBe(instance);
        logStep(name);
      }
    }

    class Parent {
      static template = xml`<Test rev="this.rev" />`;
      static components = { Test };
      rev = 0;
    }

    const app = new App();
    await app.createRoot(Parent).mount(fixture);
    app.destroy();

    expect(steps.splice(0)).toMatchInlineSnapshot(`
      [
        "insert",
        "cleanup",
      ]
    `);
  });

  test("destroying a prepared tree disposes new children before insertion", async () => {
    class Child {
      static template = xml`child`;
      setup() {
        useLogLifecycle();
      }
    }
    class Parent {
      static components = { Child };
      static template = xml`before<Child t-if="this.show()"/>after`;
      show = signal(false);
      setup() {
        useLogLifecycle();
      }
    }
    const app = new App();
    const root = app.createRoot(Parent);
    await root.prepare();
    (root.node!.instance as Parent).show.set(true);
    await nextTick();
    expect(steps.splice(0)).toEqual(["Parent:setup", "Child:setup"]);
    app.destroy();
    expect(fixture.innerHTML).toBe("");
    expect(steps.splice(0)).toEqual(["Child:willDestroy", "Parent:willDestroy"]);
  });
});
