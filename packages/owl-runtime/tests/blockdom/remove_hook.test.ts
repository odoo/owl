import { App, onCleanup, signal, xml } from "../../src";
import { makeTestFixture, waitScheduler } from "../helpers";

test.each(["<Child/>", "<div><Child/></div>", "<Child/><i/>", "<i/><Child/><Child/>"])(
  "discarding %s detaches and releases all descendants once",
  async (body) => {
    const released: HTMLElement[] = [];
    class Child {
      static template = xml`<b t-ref="this.el"/>`;
      el = {
        add: (el: HTMLElement) => {
          this.node = el;
        },
        delete: () => {},
      };
      node!: HTMLElement;
      setup() {
        onCleanup(() => {
          expect(this.node.isConnected).toBe(false);
          released.push(this.node);
        });
      }
    }
    class Root {
      static components = { Child };
      static template = xml`<section><t t-key="this.key()"><t t-if="this.show()">${body}</t></t><hr/></section>`;
      key = signal(0);
      show = signal(true);
    }
    const host = makeTestFixture(),
      app = new App();
    const root = await app.createRoot(Root).mount(host);
    const initial = [...host.querySelectorAll("b")];

    root.key.set(1);
    await waitScheduler();
    expect(released).toEqual(initial);
    expect(initial.every((el) => !el.isConnected)).toBe(true);
    const next = [...host.querySelectorAll("b")];

    root.show.set(false);
    await waitScheduler();
    expect(host.innerHTML).toBe("<section><hr></section>");
    app.destroy();
    expect(released).toEqual([...initial, ...next]);
  }
);
