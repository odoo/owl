import { App, Component, mount, proxy, signal, useProps, xml } from "../../src";
import { isDirectChildOf, makeTestFixture, nextTick, render, snapshotEverything } from "../helpers";

snapshotEverything();

let fixture: HTMLElement;

beforeEach(() => {
  fixture = makeTestFixture();
});

describe("t-call", () => {
  test("dynamic t-call", async () => {
    class Root extends Component {
      static template = xml`
          <t t-call="{{this.current.template}}">
            owl
          </t>`;
      current = proxy({ template: "foo" });
    }

    const root = await mount(Root, fixture, {
      templates: `
        <templates>
          <t t-name="foo"><div>foo</div></t>
          <t t-name="bar">bar</t>
        </templates>`,
    });
    expect(fixture.innerHTML).toBe("<div>foo</div>");

    root.current.template = "bar";
    await nextTick();
    expect(fixture.innerHTML).toBe("bar");
  });

  test("sub components in two t-calls", async () => {
    class Child extends Component {
      static template = xml`<span><t t-out="this.props.val"/></span>`;
      props = useProps();
    }

    class Parent extends Component {
      static template = xml`
          <t t-if="this.state.val===1">
            <t t-call="sub"/>
          </t>
          <div t-else=""><t t-call="sub"/></div>`;
      static components = { Child };
      state = proxy({ val: 1 });
    }
    const app = new App();
    app.templates.addTemplate("sub", `<Child val="this.state.val"/>`);

    const parent = await app.createRoot(Parent).mount(fixture);
    expect(fixture.innerHTML).toBe("<span>1</span>");
    parent.state.val = 2;
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><span>2</span></div>");
  });

  test("handlers are properly bound through a t-call", async () => {
    let parent: any;

    const subTemplate = xml`<p t-on-click="this.update">lucas</p>`;
    class Parent extends Component {
      static template = xml`
        <div><t t-call="${subTemplate}"/><t t-out="this.counter"/></div>`;
      counter = 0;

      update() {
        expect(this).toBe(parent);
        this.counter++;
        render(this);
      }
    }
    parent = await mount(Parent, fixture);

    expect(fixture.innerHTML).toBe("<div><p>lucas</p>0</div>");
    fixture.querySelector("p")!.click();
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><p>lucas</p>1</div>");
  });

  test("handlers are properly bound through a dynamic t-call", async () => {
    let parent: any;

    const subTemplate = xml`<p t-on-click="() => this.update()">lucas</p>`;
    class Parent extends Component {
      static template = xml`
        <div><t t-call="{{'${subTemplate}'}}"/><t t-out="this.counter"/></div>`;
      counter = 0;

      update() {
        expect(this).toBe(parent);
        this.counter++;
        render(this);
      }
    }
    parent = await mount(Parent, fixture);

    expect(fixture.innerHTML).toBe("<div><p>lucas</p>0</div>");
    fixture.querySelector("p")!.click();
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><p>lucas</p>1</div>");
  });

  test("parent is set within t-call", async () => {
    const sub = xml`<Child/>`;
    let child: any = null;
    class Child extends Component {
      static template = xml`<span>lucas</span>`;
      setup() {
        child = this;
      }
    }
    class Parent extends Component {
      static components = { Child };
      static template = xml`<div><t t-call="${sub}"/></div>`;
    }
    const parent = await mount(Parent, fixture);

    expect(fixture.innerHTML).toBe("<div><span>lucas</span></div>");
    expect(isDirectChildOf(child, parent)).toBeTruthy();
  });

  test("t-call in t-foreach and children component", async () => {
    const sub = xml`<Child val="val"/>`;

    class Child extends Component {
      static template = xml`<span><t t-out="this.props.val"/></span>`;
      props = useProps();
    }
    class Parent extends Component {
      static components = { Child };
      static template = xml`
        <div>
          <t t-foreach="['a', 'b', 'c']" t-as="val" t-key="val">
            <t t-call="${sub}"/>
          </t>
        </div>`;
    }
    await mount(Parent, fixture);

    expect(fixture.innerHTML).toBe("<div><span>a</span><span>b</span><span>c</span></div>");
  });

  test("parent is set within t-call with no parentNode", async () => {
    const sub = xml`<Child />`;

    let child: any = null;

    class Child extends Component {
      setup() {
        child = this;
      }
      static template = xml`<span>lucas</span>`;
    }

    class Parent extends Component {
      static components = { Child };
      static template = xml`<t t-call="${sub}"/>`;
    }

    const parent = await mount(Parent, fixture);

    expect(fixture.innerHTML).toBe("<span>lucas</span>");
    expect(isDirectChildOf(child, parent)).toBe(true);
  });

  test("handlers with arguments are properly bound through a t-call", async () => {
    const sub = xml`<p t-on-click="() => this.update(this.a)">lucas</p>`;

    let value: any = null;

    class Parent extends Component {
      static template = xml`<div><t t-call="${sub}"/></div>`;
      update(a: any) {
        expect(this).toBe(parent);
        value = a;
      }
      a = 3;
    }
    const parent = await mount(Parent, fixture);

    fixture.querySelector("p")!.click();
    expect(value).toBe(3);
  });

  test("dynamic t-call: key is propagated", async () => {
    let childId = 0;
    class Child extends Component {
      static template = xml`<div t-att-id="this.id" />`;
      id: any;
      setup() {
        this.id = childId++;
      }
    }
    const sub = xml`<Child />`;

    class Parent extends Component {
      static template = xml`<Child /><t t-call="{{ this.sub }}"/>`;
      static components = { Child };

      sub = sub;
    }

    await mount(Parent, fixture);

    expect(fixture.innerHTML).toBe(`<div id="0"></div><div id="1"></div>`);
  });

  test("recursive t-call binding this -- static t-call", async () => {
    let clickCount = 0;
    class Parent extends Component {
      onClicked?: Function;
      setup() {
        const instance = this;

        this.onClicked = function () {
          clickCount++;
          expect(this).toBe(instance);
        };
      }

      static template = xml`
          <div><t t-call="recursive" level="0"/></div>
      `;
    }

    const app = new App();
    app.templates.addTemplate(
      "recursive",
      `
        <t t-if="level &lt; 2" >
          <div t-on-click.stop="this.onClicked.bind(this)" t-out="level" />
          <t t-call="recursive" level="level + 1" />
        </t>
    `
    );

    await app.createRoot(Parent).mount(fixture);
    for (const div of fixture.querySelectorAll("div")) {
      div.click();
    }
    expect(clickCount).toBe(2);
  });

  test("t-call with t-call-context, simple use", async () => {
    class Root extends Component {
      static template = xml`
          <t t-call="someTemplate" t-call-context="this.subctx"/>`;

      subctx = { aab: "aaron", lpe: "lucas" };
    }

    await mount(Root, fixture, {
      templates: `
        <templates>
          <t t-name="someTemplate"><t t-out="aab"/><t t-out="lpe"/></t>
        </templates>`,
    });
    expect(fixture.innerHTML).toBe("aaronlucas");
  });

  test("t-call with t-call-context and subcomponent", async () => {
    class Child extends Component {
      static template = xml`child<t t-out="this.props.name"/>`;
      props = useProps();
    }

    class Root extends Component {
      static template = xml`
          <t t-call="someTemplate" t-call-context="this.subctx"/>`;

      static components = { Child };

      subctx = { aab: "aaron", lpe: "lucas" };
    }

    await mount(Root, fixture, {
      templates: `
        <templates>
          <t t-name="someTemplate">
            <Child name="aab"/>
            <Child name="lpe"/>
          </t>
        </templates>`,
    });
    expect(fixture.innerHTML).toBe("childaaronchildlucas");
  });

  test("t-call with t-call-context and subcomponent, in dev mode", async () => {
    class Child extends Component {
      static template = xml`child<t t-out="this.props.name"/>`;
      props = useProps(["name"]);
    }

    class Root extends Component {
      static template = xml`
          <t t-call="someTemplate" t-call-context="this.subctx"/>`;

      static components = { Child };

      subctx = { aab: "aaron", lpe: "lucas" };
    }

    await mount(Root, fixture, {
      test: true,
      templates: `
        <templates>
          <t t-name="someTemplate">
            <Child name="aab"/>
            <Child name="lpe"/>
          </t>
        </templates>`,
    });
    expect(fixture.innerHTML).toBe("childaaronchildlucas");
  });

  test("t-call-context: ComponentNode is not looked up in the context", async () => {
    let child: any;
    class Child extends Component {
      static template = xml`<t t-call-slot="default"/>`;
      props = useProps();
      myRef = signal<any>(null);
      myRef2 = signal<any>(null);
      setup() {
        child = this;
      }
    }

    class Root extends Component {
      static template = xml`
          <t t-call="someTemplate" t-call-context="{method: function(){}, myRef: this.myRef, myRef2: this.myRef2}"/>`;
      static components = { Child };
      myRef = signal<any>(null);
      myRef2 = signal<any>(null);
    }

    // The following things need a reference to the ComponentNode, historically
    // we used to do this with ctx.__owl__, but this cannot work inside t-call-context
    // - t-ref: node.refs[refName] = something
    // - t-set: caused a call to capture, which used to use node.component
    // - .bind: used to bind to node.component
    const root = await mount(Root, fixture, {
      templates: `
        <templates>
          <t t-name="someTemplate">
            <div t-ref="myRef">outside slot</div>
            <Child prop.bind="method">
              <div t-ref="myRef2">I'm the default slot</div>
              <t t-set="test" t-value="3"/>
              <div t-out="test"/>
            </Child>
          </t>
        </templates>`,
    });
    expect(fixture.innerHTML).toBe(
      "<div>outside slot</div><div>I'm the default slot</div><div>3</div>"
    );
    expect([child.myRef(), child.myRef2()]).toEqual([null, null]);
    expect([root.myRef(), root.myRef2()]).toEqual([expect.anything(), expect.anything()]);
  });

  test("t-call-context: slots don't make component available again when context is captured", async () => {
    class Child extends Component {
      static template = xml`<t t-call-slot="default"/>`;
      props = useProps();
    }

    class Root extends Component {
      static template = xml`<t t-call="template" t-call-context="{ this: {} }"/>`;
      static components = { Child };
      someValue = "Hello";
    }

    await mount(Root, fixture, {
      test: true,
      templates: `
        <templates>
          <t t-name="template">
            <t t-set="dummy" t-value="0"/>
            <Child>
              <t t-out="Object.keys(this)"/>
            </Child>
          </t>
        </templates>`,
    });
    expect(fixture.innerHTML).toBe("");
  });

  test("t-call-context: this is not available inside t-call-context", async () => {
    class Root extends Component {
      static template = xml`<t t-call="someTemplate" t-call-context="{}"/>`;
    }

    await mount(Root, fixture, {
      templates: `
        <templates>
          <t t-name="someTemplate">
            <t t-out="typeof this"/>
          </t>
        </templates>`,
    });
    expect(fixture.innerHTML).toBe("undefined");
  });

  test("t-call-context: this can be given in the object", async () => {
    class Root extends Component {
      static template = xml`<t t-call="someTemplate" t-call-context="{ this, label: 'value' }"/>`;
      name = "root";
    }

    await mount(Root, fixture, {
      templates: `
        <templates>
          <t t-name="someTemplate"><t t-out="this.name"/>: <t t-out="label"/></t>
        </templates>`,
    });
    expect(fixture.innerHTML).toBe("root: value");
  });

  test("dynamic t-call with same sub component", async () => {
    class Child extends Component {
      static template = xml`child`;
    }

    class Root extends Component {
      static template = xml`
        <t t-out="this.current.template"/>
        <t t-call="{{this.current.template}}"/>`;
      static components = { Child };
      current = proxy({ template: "A" });
    }

    const root = await mount(Root, fixture, {
      templates: `
        <templates>
          <t t-name="A"><Child/></t>
          <t t-name="B"><Child/></t>
        </templates>`,
    });
    expect(fixture.innerHTML).toBe("Achild");

    root.current.template = "B";
    await nextTick();
    expect(fixture.innerHTML).toBe("Bchild");
  });

  test("t-call and t-out", async () => {
    class Root extends Component {
      static template = xml`<t t-call="a"/>`;
    }
    await mount(Root, fixture, {
      templates: `
        <templates>
          <t t-name="a"><t t-out="0"/></t>
        </templates>`,
    });
    expect(fixture.innerHTML).toBe("");
  });

  test("t-set inside t-call are not evaluated before being rendered", async () => {
    class Root extends Component {
      static template = xml`
        <t t-call="a">
          <t t-out="v"/>
          coucou
          <t t-set="v" t-value="this.f()"/>
          <t t-out="v"/>
        </t>`;

      f() {
        return 3;
      }
    }

    await mount(Root, fixture, {
      templates: `
        <templates>
          <t t-name="a"><t t-out="0"/></t>
        </templates>`,
    });
    expect(fixture.innerHTML).toBe(" coucou 3");
  });

  test("body content is not evaluated if callee does not use t-out='0'", async () => {
    let evalCount = 0;
    class Root extends Component {
      static template = xml`
        <t t-call="noZero">
          <t t-out="this.sideEffect()"/>
        </t>`;
      sideEffect() {
        evalCount++;
        return "body";
      }
    }
    await mount(Root, fixture, {
      templates: `
        <templates>
          <t t-name="noZero"><span>no zero here</span></t>
        </templates>`,
    });
    expect(evalCount).toBe(0);
    expect(fixture.innerHTML).toBe("<span>no zero here</span>");
  });

  test("a component in a t-call body and one of the sub-template", async () => {
    class Child extends Component {
      static template = xml`<i><t t-out="this.props.v"/></i>`;
      props = useProps(["v"]);
    }
    const sub = xml`<b><Child v="'A'"/><t t-out="0"/></b>`;
    class Parent extends Component {
      static template = xml`<div><t t-call="${sub}"><Child v="'B'"/></t></div>`;
      static components = { Child };
    }
    await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div><b><i>A</i><i>B</i></b></div>");
  });

  test("a t-call body in a loop of a sub-template called in a loop", async () => {
    class Child extends Component {
      static template = xml`<i><t t-out="this.props.v"/></i>`;
      props = useProps(["v"]);
    }
    const sub = xml`<t t-foreach="[1]" t-as="j" t-key="j"><t t-out="0"/></t>`;
    class Parent extends Component {
      static template = xml`
        <div>
          <t t-foreach="[1, 2]" t-as="i" t-key="i">
            <t t-call="${sub}"><Child v="i"/></t>
          </t>
        </div>`;
      static components = { Child };
    }
    await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div><i>1</i><i>2</i></div>");
  });

  test("a slot in a loop of a sub-template called in a loop", async () => {
    class Child extends Component {
      static template = xml`<i>child</i>`;
    }
    const sub = xml`<t t-foreach="[1]" t-as="j" t-key="j"><t t-call-slot="default"/></t>`;
    class Slotter extends Component {
      static template = xml`
        <div>
          <t t-foreach="[1, 2]" t-as="i" t-key="i"><t t-call="${sub}"/></t>
        </div>`;
    }
    class Parent extends Component {
      static template = xml`<Slotter><Child/></Slotter>`;
      static components = { Child, Slotter };
    }
    await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div><i>child</i><i>child</i></div>");
  });
});
