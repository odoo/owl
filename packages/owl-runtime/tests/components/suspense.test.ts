import {
  App,
  Component,
  onError,
  onMounted,
  computed,
  getAbortSignal,
  Loading,
  xml,
} from "../../src";
import { makeDeferred, makeTestFixture, nextTick } from "../helpers";

let fixture: HTMLElement;

beforeEach(() => {
  fixture = makeTestFixture();
});

test("fallback shows while descendant data read is pending", async () => {
  const rpc = makeDeferred<string>();

  class AsyncChild extends Component {
    static template = xml`<span t-out="this.data()"/>`;
    data = computed(() => rpc);
  }

  class Root extends Component {
    static components = { Loading, AsyncChild };
    static template = xml`
      <Loading>
        <t t-set-slot="fallback">loading...</t>
        <AsyncChild/>
      </Loading>
    `;
  }

  const app = new App();
  await app.createRoot(Root).mount(fixture);
  expect(fixture.innerHTML).toContain("loading...");
  expect(fixture.innerHTML).not.toContain("<span>");

  rpc.resolve("done");
  await nextTick();
  await nextTick();
  expect(fixture.innerHTML).toContain("<span>done</span>");
  expect(fixture.innerHTML).not.toContain("loading...");
  app.destroy();
});

test("sync subtree shows content with no fallback flash", async () => {
  class SyncChild extends Component {
    static template = xml`<span>sync</span>`;
  }

  class Root extends Component {
    static components = { Loading, SyncChild };
    static template = xml`
      <Loading>
        <t t-set-slot="fallback">loading...</t>
        <SyncChild/>
      </Loading>
    `;
  }

  const app = new App();
  await app.createRoot(Root).mount(fixture);
  expect(fixture.innerHTML).toContain("<span>sync</span>");
  expect(fixture.innerHTML).not.toContain("loading...");
  await nextTick();
  expect(fixture.innerHTML).toContain("<span>sync</span>");
  expect(fixture.innerHTML).not.toContain("loading...");
  app.destroy();
});

test("nested Loading: each shows its own fallback", async () => {
  const outerRpc = makeDeferred<string>();
  const innerRpc = makeDeferred<string>();

  class Inner extends Component {
    static template = xml`<span class="inner" t-out="this.data()"/>`;
    data = computed(() => innerRpc);
  }

  class Outer extends Component {
    static components = { Loading, Inner };
    static template = xml`
      <div class="outer" t-out="this.data()"/>
      <Loading>
        <t t-set-slot="fallback">inner-loading</t>
        <Inner/>
      </Loading>
    `;
    data = computed(() => outerRpc);
  }

  class Root extends Component {
    static components = { Loading, Outer };
    static template = xml`
      <Loading>
        <t t-set-slot="fallback">outer-loading</t>
        <Outer/>
      </Loading>
    `;
  }

  const app = new App();
  const mounted = app.createRoot(Root).mount(fixture);
  await mounted;
  expect(fixture.innerHTML).toContain("outer-loading");

  outerRpc.resolve("o");
  await nextTick();
  await nextTick();
  // Outer is now committed; inner Loading shows its own fallback.
  expect(fixture.innerHTML).toContain("inner-loading");
  expect(fixture.innerHTML).toContain('class="outer"');

  innerRpc.resolve("i");
  await nextTick();
  await nextTick();
  expect(fixture.innerHTML).toContain('class="inner"');
  expect(fixture.innerHTML).not.toContain("inner-loading");
  app.destroy();
});

test("unmount during pending aborts descendant data read", async () => {
  const rpc = makeDeferred<string>();
  let capturedSignal: AbortSignal | undefined;

  class AsyncChild extends Component {
    static template = xml`<span t-out="this.data()"/>`;
    data = computed(() => {
      capturedSignal = getAbortSignal();
      return rpc;
    });
  }

  class Root extends Component {
    static components = { Loading, AsyncChild };
    static template = xml`
      <Loading>
        <t t-set-slot="fallback">loading...</t>
        <AsyncChild/>
      </Loading>
    `;
  }

  const app = new App();
  await app.createRoot(Root).mount(fixture);
  await nextTick();
  expect(capturedSignal).toBeDefined();
  expect(capturedSignal!.aborted).toBe(false);

  app.destroy();
  expect(capturedSignal!.aborted).toBe(true);
  rpc.resolve("late"); // let the pending promise settle
});

test("error in descendant data read propagates to outer onError", async () => {
  let caught: any = null;

  class Broken extends Component {
    static template = xml`<span t-out="this.data()"/>`;
    data = computed(async () => {
      throw new Error("boom");
    });
  }

  class Root extends Component {
    static components = { Loading, Broken };
    static template = xml`
      <Loading>
        <t t-set-slot="fallback">loading...</t>
        <Broken/>
      </Loading>
    `;
    setup() {
      onError((e) => {
        caught = e;
      });
    }
  }

  const app = new App();
  await app.createRoot(Root).mount(fixture);
  await nextTick();
  await nextTick();
  expect(caught).toBeInstanceOf(Error);
  expect(caught.message).toBe("boom");
  app.destroy();
});

test("multiple sibling async descendants share the fallback", async () => {
  const r1 = makeDeferred<string>();
  const r2 = makeDeferred<string>();

  class ChildA extends Component {
    static template = xml`<span class="a" t-out="this.data()"/>`;
    data = computed(() => r1);
  }
  class ChildB extends Component {
    static template = xml`<span class="b" t-out="this.data()"/>`;
    data = computed(() => r2);
  }

  class Root extends Component {
    static components = { Loading, ChildA, ChildB };
    static template = xml`
      <Loading>
        <t t-set-slot="fallback">loading...</t>
        <ChildA/>
        <ChildB/>
      </Loading>
    `;
  }

  const app = new App();
  await app.createRoot(Root).mount(fixture);
  await nextTick();
  expect(fixture.innerHTML).toContain("loading...");

  r1.resolve("a");
  await nextTick();
  await nextTick();
  // Only one resolved — fallback still shown (RootFiber counter > 0).
  expect(fixture.innerHTML).toContain("loading...");

  r2.resolve("b");
  await nextTick();
  await nextTick();
  expect(fixture.innerHTML).toContain('class="a"');
  expect(fixture.innerHTML).toContain('class="b"');
  expect(fixture.innerHTML).not.toContain("loading...");
  app.destroy();
});

test("descendant data read runs in parallel with async sibling", async () => {
  const order: string[] = [];
  const siblingRpc = makeDeferred<string>();
  const descendantRpc = makeDeferred<string>();

  class AsyncSibling extends Component {
    static template = xml`<span class="sibling" t-out="this.data()"/>`;
    data = computed(async () => {
      order.push("sibling:start");
      const data = await siblingRpc;
      order.push("sibling:end");
      return data;
    });
  }

  class Descendant extends Component {
    static template = xml`<span class="descendant" t-out="this.data()"/>`;
    data = computed(async () => {
      order.push("descendant:start");
      const data = await descendantRpc;
      order.push("descendant:end");
      return data;
    });
  }

  class Root extends Component {
    static components = { Loading, AsyncSibling, Descendant };
    static template = xml`
      <Loading>
        <AsyncSibling/>
        <Loading>
          <t t-set-slot="fallback">loading...</t>
          <Descendant/>
        </Loading>
      </Loading>
    `;
  }

  const app = new App();
  app.createRoot(Root).mount(fixture);

  await nextTick();
  expect(order).toContain("sibling:start");
  expect(order).toContain("descendant:start");

  // The outer boundary still waits on the sibling.
  descendantRpc.resolve("d");
  await nextTick();
  await nextTick();
  expect(fixture.innerHTML).toBe("");
  expect(order).toContain("descendant:end");

  siblingRpc.resolve("s");
  await nextTick();
  await nextTick();
  expect(fixture.innerHTML).toContain('class="sibling"');
  expect(fixture.innerHTML).toContain('class="descendant"');
  app.destroy();
});

test("descendant onMounted sees final DOM (attached, not detached)", async () => {
  let parentAtMount: Node | null = null;
  let isConnectedAtMount = false;

  class AsyncChild extends Component {
    static template = xml`<span class="child" t-out="this.data()"/>`;
    data = computed(() => Promise.resolve("ready"));
    setup() {
      onMounted(() => {
        const el = fixture.querySelector(".child") as HTMLElement | null;
        if (el) {
          parentAtMount = el.parentNode;
          isConnectedAtMount = el.isConnected;
        }
      });
    }
  }

  class Root extends Component {
    static components = { Loading, AsyncChild };
    static template = xml`
      <Loading>
        <t t-set-slot="fallback">loading...</t>
        <AsyncChild/>
      </Loading>
    `;
  }

  const app = new App();
  await app.createRoot(Root).mount(fixture);
  await nextTick();
  await nextTick();
  expect(parentAtMount).not.toBe(null);
  expect(isConnectedAtMount).toBe(true);
  app.destroy();
});

test("fallback slot is optional", async () => {
  class SyncChild extends Component {
    static template = xml`<span>ok</span>`;
  }
  class Root extends Component {
    static components = { Loading, SyncChild };
    static template = xml`
      <Loading>
        <SyncChild/>
      </Loading>
    `;
  }

  const app = new App({ test: true });
  await app.createRoot(Root).mount(fixture);
  expect(fixture.innerHTML).toContain("<span>ok</span>");
  app.destroy();
});
