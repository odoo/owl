import { mount, proxy, useProps, xml } from "../../src";
import { makeTestFixture, nextTick, snapshotEverything } from "../helpers";

snapshotEverything();

let fixture: HTMLElement;

beforeEach(() => {
  fixture = makeTestFixture();
});

describe("t-props", () => {
  test("t-props captures a shallow snapshot", async () => {
    class Comp {
      static template = xml`<div><t t-out="this.props.a"/></div>`;
      props = useProps();
    }
    class Parent {
      static components = { Comp };
      static template = xml`<div><div><Comp t-props="this.state"/></div></div>`;
      state = proxy({
        a: "first",
      });
    }
    const parent = await mount(Parent, fixture);
    expect(fixture.textContent).toBe("first");
    parent.state.a = "";
    await nextTick();
    expect(fixture.textContent).toBe("first");
    parent.state.a = "fixed";
    await nextTick();
    expect(fixture.textContent).toBe("first");
  });

  test("t-props and other props", async () => {
    class Comp {
      static template = xml`<div><t t-out="this.props.a"/><t t-out="this.props.b"/></div>`;
      props = useProps();
    }
    class Parent {
      static components = { Comp };
      static template = xml`<div><div><Comp t-props="this.state1" a="this.a"/></div></div>`;
      state1 = proxy({
        a: "first",
        b: "second",
      });
      overrides = proxy<{ a?: string }>({ a: "third" });
      get a() {
        return this.overrides.a;
      }
    }
    const parent = await mount(Parent, fixture);
    expect(fixture.textContent).toBe("thirdsecond");
    delete parent.overrides.a;
    await nextTick();
    expect(fixture.textContent).toBe("thirdsecond");
  });

  test("basic use", async () => {
    expect.assertions(5);

    const state = { a: 1, b: 2 };

    class Child {
      static template = xml`
          <span>
              <t t-out="this.props.a + this.props.b"/>
          </span>
        `;
      props = useProps();
      setup() {
        expect(this.props).toEqual({ a: 1, b: 2 });
        expect(this.props).not.toBe(state);
      }
    }
    class Parent {
      static template = xml`
          <div>
              <Child t-props="this.some.obj"/>
          </div>
        `;
      static components = { Child };

      some = { obj: state };
    }

    await mount(Parent, fixture);
    expect(fixture.innerHTML).toBe("<div><span>3</span></div>");
  });

  test("t-props with props", async () => {
    expect.assertions(3); // 2 comes from snapshots

    class Child {
      static template = xml`<div />`;
      props = useProps();
      setup() {
        expect(this.props).toEqual({ a: 1, b: 2, c: "c" });
      }
    }
    class Parent {
      static template = xml`
          <div>
              <Child t-props="this.childProps" a="1" b="2" />
          </div>
        `;
      static components = { Child };

      childProps = { a: "a", c: "c" };
    }

    await mount(Parent, fixture);
  });

  test("child receives a readonly view of t-props", async () => {
    class Child {
      static template = xml`<div/>`;
      props = useProps();
      setup() {
        expect(this.props).toEqual({ a: 1, b: 2 });
        expect(Reflect.set(this.props, "d", 5)).toBe(false);
      }
    }
    class Parent {
      static template = xml`<Child t-props="this.childProps"/>`;
      static components = { Child };

      childProps = { a: 1, b: 2 };
    }

    const parent = await mount(Parent, fixture);
    expect(parent.childProps).not.toHaveProperty("d");
  });
});
