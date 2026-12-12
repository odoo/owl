import { mount, signal, useProps, xml } from "../../src";
import { makeTestFixture, nextTick, snapshotEverything } from "../helpers";

snapshotEverything();

let fixture: HTMLElement;

beforeEach(() => {
  fixture = makeTestFixture();
});

// -----------------------------------------------------------------------------
// t-set
// -----------------------------------------------------------------------------

describe("t-set", () => {
  test("each active branch can shadow an outer local", async () => {
    class Comp {
      static template = xml`
        <t t-set="value" t-value="0"/>
        <t t-set="flag" t-value="this.flag()"/>
        <t t-if="flag === 'if'">
          <t t-set="value" t-value="value + 2"/>
          <b t-out="value"/>
        </t>
        <t t-elif="flag === 'elif'">
          <t t-set="value" t-value="value + 3"/>
          <b t-out="value"/>
        </t>
        <t t-else="">
          <t t-set="value" t-value="value + 4"/>
          <b t-out="value"/>
        </t>
        <p t-out="value"/>`;
      flag = signal("if");
    }
    const comp = await mount(Comp, fixture);
    expect(fixture.innerHTML).toBe("<b>2</b><p>0</p>");
    comp.flag.set("elif");
    await nextTick();
    expect(fixture.innerHTML).toBe("<b>3</b><p>0</p>");
    comp.flag.set("else");
    await nextTick();
    expect(fixture.innerHTML).toBe("<b>4</b><p>0</p>");
  });

  test("a local defined in a branch stays inside it", async () => {
    class Comp {
      static template = xml`
        <t t-if="this.visible()">
          <t t-set="label">inside</t>
          <b t-out="label"/>
        </t>
        <p t-out="label"/>`;
      visible = signal(false);
    }
    const comp = await mount(Comp, fixture);
    expect(fixture.innerHTML).toBe("<p></p>");
    comp.visible.set(true);
    await nextTick();
    expect(fixture.innerHTML).toBe("<b>inside</b><p></p>");
    comp.visible.set(false);
    await nextTick();
    expect(fixture.innerHTML).toBe("<p></p>");
  });

  test("a callback stored in a local runs only when invoked", async () => {
    class Comp {
      static template = xml`
        <t t-set="inc" t-value="() => this.count.set(this.count() + 1)"/>
        <button t-on-click="inc" t-out="this.count()"/>`;
      count = signal(0);
    }
    await mount(Comp, fixture);
    expect(fixture.textContent).toBe("0");
    fixture.querySelector("button")!.click();
    await nextTick();
    expect(fixture.textContent).toBe("1");
  });

  test("t-set can't alter component even if key in component", async () => {
    class Comp {
      static template = xml`
        <div>
          <p><t t-out="this.iter"/></p>
          <t t-set="iter" t-value="5"/>
          <p><t t-out="this.iter"/></p>
          <p><t t-out="iter"/></p>
        </div>`;
      iter = 1;
    }
    const comp = await mount(Comp, fixture);

    expect(fixture.innerHTML).toBe("<div><p>1</p><p>1</p><p>5</p></div>");
    expect(comp.iter).toBe(1);
  });

  test("t-set can't alter component if key not in component", async () => {
    class Comp {
      static template = xml`
        <div>
          <p><t t-out="this.iter"/></p>
          <t t-set="iter" t-value="5"/>
          <p><t t-out="this.iter"/></p>
          <p><t t-out="iter"/></p>
        </div>`;
    }
    const comp = await mount(Comp, fixture);

    expect(fixture.innerHTML).toBe("<div><p></p><p></p><p>5</p></div>");
    expect((comp as any).iter).toBeUndefined();
  });

  test("slot setted value (with t-set) not accessible with t-out", async () => {
    class Childcomp {
      static template = xml`<div><t t-out="iter"/><t t-set="iter" t-value="'called'"/><t t-out="iter"/></div>`;
    }
    class Comp {
      static components = { Childcomp };
      static template = xml`
        <div>
          <t t-set="iter" t-value="'source'"/>
          <p><t t-out="iter"/></p>
          <Childcomp>
            <t t-set="iter" t-value="'inCall'"/>
          </Childcomp>
          <p><t t-out="iter"/></p>
        </div>`;
    }
    await mount(Comp, fixture);

    expect(fixture.innerHTML).toBe("<div><p>source</p><div>called</div><p>source</p></div>");
  });

  test("t-set not altered by child comp", async () => {
    let child;
    class Childcomp {
      static template = xml`
        <div>
          <t t-out="this.iter"/>
          <t t-set="iter" t-value="'called'"/>
          <t t-out="this.iter"/>
          <t t-out="iter"/>
        </div>`;
      iter = "child";
      setup() {
        child = this;
      }
    }
    class Comp {
      static components = { Childcomp };
      static template = xml`
        <div>
          <t t-set="iter" t-value="'source'"/>
          <p><t t-out="iter"/></p>
          <Childcomp/>
          <p><t t-out="iter"/></p>
        </div>`;
    }
    await mount(Comp, fixture);

    expect(fixture.innerHTML).toBe(
      "<div><p>source</p><div>childchildcalled</div><p>source</p></div>"
    );
    expect((child as any).iter).toBe("child");
  });

  test("t-set with something in body", async () => {
    class Comp {
      static template = xml`
        <div>
          <t t-set="v">
            <p>coucou</p>
          </t>
          <div><t t-out="v"/></div>
        </div>`;
    }

    await mount(Comp, fixture);

    expect(fixture.innerHTML).toBe("<div><div><p>coucou</p></div></div>");
  });

  test("t-set with a component in body", async () => {
    class Child {
      static template = xml`Child`;
    }

    class Comp {
      static template = xml`
        <div>
          <t t-set="v">
            <Child/>
          </t>
          <div><t t-out="v"/></div>
        </div>`;
      static components = { Child };
    }

    await mount(Comp, fixture);

    expect(fixture.innerHTML).toBe("<div><div>Child</div></div>");
  });

  test("slots with an unused t-set with a component in body", async () => {
    class Child {
      static template = xml`Child <t t-call-slot="default"/>`;
      props = useProps();
    }

    class Comp {
      static template = xml`
            <Child>
              <t t-set="v">
                <Child/>
              </t>
              in slot
            </Child>`;
      static components = { Child };
    }

    await mount(Comp, fixture);

    expect(fixture.innerHTML).toBe("Child  in slot ");
  });

  test("slots with a t-set with a component in body", async () => {
    class C {
      static template = xml`C`;
    }
    class Child {
      static template = xml`Child <t t-call-slot="default"/>`;
      props = useProps();
    }

    class Comp {
      static template = xml`
            <Child>
              <t t-set="v">
                <C/>
              </t>
              in slot
              <t t-out="v" />
            </Child>`;
      static components = { Child, C };
    }

    await mount(Comp, fixture);

    expect(fixture.innerHTML).toBe("Child  in slot C");
  });

  test("t-set with a component in body, in nested loops", async () => {
    class Child {
      static template = xml`<i><t t-out="this.props.v"/></i>`;
      props = useProps(["v"]);
    }
    class Comp {
      static template = xml`
        <div>
          <t t-foreach="[1, 2]" t-as="i" t-key="i">
            <t t-foreach="[1]" t-as="j" t-key="j">
              <t t-set="v"><Child v="i"/></t>
              <t t-out="v"/>
            </t>
          </t>
        </div>`;
      static components = { Child };
    }
    await mount(Comp, fixture);
    expect(fixture.innerHTML).toBe("<div><i>1</i><i>2</i></div>");
  });

  test("slots with an t-set with a component in body", async () => {
    class Child {
      static template = xml`Child`;
    }
    class Blorg {
      static template = xml`Blorg <t t-call-slot="default"/>`;
      props = useProps();
    }

    class Comp {
      static template = xml`
        <Blorg>
          <t t-set="v">
            <Child/>
            <div>coffee</div>
          </t>
          tea
          <t t-out="v"/>
        </Blorg>`;
      static components = { Child, Blorg };
    }

    await mount(Comp, fixture);

    expect(fixture.innerHTML).toBe("Blorg  tea Child<div>coffee</div>");
  });
});
