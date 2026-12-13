import {
  App,
  computed,
  effect,
  ErrorBoundary,
  immediateEffect,
  onCleanup,
  onError,
  OwlError,
  provide,
  signal,
  use,
  useListener,
  xml,
} from "../../src";
import { makeDeferred, makeTestFixture, nextTick } from "../helpers";

let fixture: HTMLElement;
beforeEach(() => {
  fixture = makeTestFixture();
});

test("template events run only while the host is mounted", async () => {
  const click = vi.fn();
  class Button {
    static template = xml`<button t-on-click="this.click"/>`;
    click = click;
  }
  const app = new App();
  const root = app.createRoot(Button);
  await root.prepare();
  const button = root.node!.content as HTMLButtonElement;
  expect(button).toBeInstanceOf(HTMLButtonElement);
  button.click();
  expect(click).not.toHaveBeenCalled();
  await root.mount(fixture);
  button.click();
  expect(click).toHaveBeenCalledTimes(1);
  app.destroy();
  button.click();
  expect(click).toHaveBeenCalledTimes(1);
});

test("a call inside a slot binds the caller's method and reports to the slot host", async () => {
  const failure = new Error("failed");
  class Parent {
    static components = { ErrorBoundary };
    static template = xml`
      <ErrorBoundary error="this.error">
        <t t-set-slot="fallback">caught</t>
        <t t-call="action"/>
      </ErrorBoundary>`;
    error = signal<Error | null>(null);
    attempts = 0;
    save() {
      this.attempts++;
      throw failure;
    }
  }
  const app = new App({ templates: { action: '<button t-on-click="this.save"/>' } });
  const parent = await app.createRoot(Parent).mount(fixture);
  fixture.querySelector("button")!.click();
  await nextTick();
  expect(parent.attempts).toBe(1);
  expect(parent.error()).toBe(failure);
  expect(fixture.textContent).toBe("caught");
  app.destroy();
});

test.each([
  ['t-on-click="this.save"', false],
  ['t-on-click="this.save"', true],
  ['t-on-click="() => this.save()"', true],
  ['t-on-click.synthetic="this.save"', false],
] as const)(
  "a slot action runs once and its host catches the failure (%s, async %s)",
  async (binding, rejects) => {
    const error = new Error("save failed");
    const outer = vi.fn();
    class Form {
      static components = { ErrorBoundary };
      static template = xml`
      <ErrorBoundary error="this.error">
        <t t-set-slot="fallback">retry</t>
        <button ${binding}>save</button>
      </ErrorBoundary>`;
      error = signal<Error | null>(null);
      attempts = 0;
      setup() {
        onError(outer);
      }
      save() {
        this.attempts++;
        if (rejects) return Promise.reject(error);
        throw error;
      }
    }
    const app = new App();
    const form = await app.createRoot(Form).mount(fixture);
    fixture.querySelector("button")!.click();
    await nextTick();
    expect(form.error()).toBe(error);
    expect(form.attempts).toBe(1);
    expect(fixture.textContent).toBe("retry");
    expect(outer).not.toHaveBeenCalled();
    form.error.set(null);
    await nextTick();
    expect(fixture.textContent).toBe("save");
    expect(form.attempts).toBe(1);
    app.destroy();
  }
);

test("a click fired by an effect cannot suspend or subscribe the effect", async () => {
  const request = makeDeferred<number>();
  const errors = vi.fn();
  const runs = vi.fn();
  const clicks = vi.fn();
  class Form {
    static template = xml`<button t-ref="this.button" t-on-click="this.click"/>`;
    button = signal.ref();
    data = computed(() => request);
    click() {
      clicks();
      this.data();
    }
    setup() {
      onError(errors);
      effect(() => {
        const button = this.button();
        if (button) {
          runs();
          button.click();
        }
      });
    }
  }
  const app = new App();
  await app.createRoot(Form).mount(fixture);
  expect(errors).toHaveBeenCalledTimes(1);
  expect(errors.mock.calls[0][0]).toBeInstanceOf(OwlError);
  expect(errors.mock.calls[0][0].message).toMatch(/pending computed/);
  request.resolve(42);
  await nextTick();
  expect(runs).toHaveBeenCalledTimes(1);
  expect(clicks).toHaveBeenCalledTimes(1);
  app.destroy();
});

test("useListener preserves the native receiver and routes rejected promises", async () => {
  const error = new Error("listener");
  const caught = vi.fn();
  const receivers: EventTarget[] = [];
  class Form {
    static template = xml`<button t-ref="this.button"/>`;
    button = signal.ref();
    setup() {
      onError(caught);
      useListener(this.button, "click", async function (this: EventTarget) {
        receivers.push(this);
        throw error;
      });
    }
  }
  const app = new App();
  const form = await app.createRoot(Form).mount(fixture);
  const el = form.button()!;
  el.click();
  await nextTick();
  expect(receivers).toEqual([el]);
  expect(caught).toHaveBeenCalledExactlyOnceWith(error);
  app.destroy();
  el.click();
  await nextTick();
  expect(receivers).toHaveLength(1);
});

test("a disposed component cannot replace the next view with a late event failure", async () => {
  const request = makeDeferred();
  const caught = vi.fn();
  class Child {
    static template = xml`<button t-on-click="this.act"/>`;
    act() {
      return request;
    }
  }
  class Root {
    static components = { Child };
    static template = xml`<Child t-if="this.show()"/><t t-else="">done</t>`;
    show = signal(true);
    setup() {
      onError(caught);
    }
  }
  const app = new App();
  const root = await app.createRoot(Root).mount(fixture);
  fixture.querySelector("button")!.click();
  root.show.set(false);
  await nextTick();
  request.reject(new Error("late"));
  await nextTick();
  expect(caught).not.toHaveBeenCalled();
  expect(fixture.textContent).toBe("done");
  app.destroy();
});

test("errors in the fallback propagate to the next boundary", async () => {
  const first = new Error("action");
  const second = new Error("fallback");
  class Root {
    static components = { ErrorBoundary };
    static template = xml`
      <ErrorBoundary error="this.outer">
        <t t-set-slot="fallback">outer</t>
        <ErrorBoundary error="this.inner">
          <t t-set-slot="fallback"><t t-out="this.failAgain()"/></t>
          <button t-on-click="this.fail"/>
        </ErrorBoundary>
      </ErrorBoundary>`;
    outer = signal(null);
    inner = signal(null);
    fail() {
      throw first;
    }
    failAgain() {
      throw second;
    }
  }
  const app = new App();
  const root = await app.createRoot(Root).mount(fixture);
  fixture.querySelector("button")!.click();
  await nextTick();
  expect(root.inner()).toBe(first);
  expect(root.outer()).toBe(second);
  expect(fixture.textContent).toBe("outer");
  app.destroy();
});

test.each(["ref", "nested", "immediate", "cleanup", "provider", "computed", "async"])(
  "the owning boundary catches a failing %s effect",
  async (kind) => {
    const error = new Error(kind);
    const trigger = signal(false);
    const released = vi.fn();
    const fail = () => {
      throw error;
    };
    const check = () => {
      if (trigger()) fail();
    };
    class Service {
      setup() {
        effect(check);
      }
    }
    class Child {
      static template = xml`<input t-ref="this.input"/>`;
      input = signal.ref();
      setup() {
        onCleanup(released);
        switch (kind) {
          case "ref":
            effect(() => {
              if (this.input()) fail();
            });
            break;
          case "nested":
            effect(() => {
              effect(check);
            });
            break;
          case "immediate":
            immediateEffect(check);
            break;
          case "cleanup":
            effect(() => {
              return trigger() ? undefined : fail;
            });
            break;
          case "provider":
            provide([Service]);
            break;
          case "computed": {
            const data = computed(async () => {
              if (trigger()) fail();
              return 1;
            });
            effect(() => data());
            break;
          }
          case "async":
            effect(async () => {
              check();
            });
            break;
        }
      }
    }
    class Root {
      static components = { ErrorBoundary, Child };
      static template = xml`<ErrorBoundary error="this.error">
        <t t-set-slot="fallback">failed</t>
        <Child/>
      </ErrorBoundary>`;
      error = signal<Error | null>(null);
    }
    const app = new App();
    const root = await app.createRoot(Root).mount(fixture);
    trigger.set(true);
    await nextTick();
    expect(root.error()).toBe(error);
    expect(fixture.textContent).toBe("failed");
    expect(released).toHaveBeenCalledTimes(1);
    app.destroy();
  }
);

test("reads made by onError are outside the failing effect", async () => {
  const incidental = signal(0);
  const fired = signal(false);
  const caught = vi.fn();
  class Root {
    static template = xml``;
    setup() {
      onError(() => caught(incidental()));
      effect(() => {
        if (fired()) throw new Error("broken");
      });
    }
  }
  const app = new App();
  await app.createRoot(Root).mount(fixture);
  fired.set(true);
  await nextTick();
  incidental.set(1);
  await nextTick();
  expect(caught).toHaveBeenCalledExactlyOnceWith(0);
  app.destroy();
});

test("a subroot inherits injection from its scope but has its own error chain", async () => {
  const caught = vi.fn();
  const error = new Error("subroot");
  class Host {
    static template = xml`<div/>`;
    setup() {
      onError(caught);
    }
  }
  class Subroot {
    static template = xml`<button t-on-click="this.fail"/>`;
    host = use(Host);
    fail() {
      throw error;
    }
  }
  const app = new App();
  app._handleError = vi.fn();
  const root = app.createRoot(Host);
  const host = await root.mount(fixture);
  const subroot = await app.createRoot(Subroot, { scope: root.node! }).mount(fixture);
  expect(subroot.host).toBe(host);
  fixture.querySelector("button")!.click();
  expect(caught).not.toHaveBeenCalled();
  expect(app._handleError).toHaveBeenCalledExactlyOnceWith(error);
  expect(app.destroyed).toBe(true);
});

test("without a handler the original event error reaches the app exactly once", async () => {
  const error = new Error("uncaught");
  class Root {
    static template = xml`<button t-on-click="this.fail"/>`;
    fail() {
      throw error;
    }
  }
  const app = new App();
  app._handleError = vi.fn();
  await app.createRoot(Root).mount(fixture);
  fixture.querySelector("button")!.click();
  expect(app._handleError).toHaveBeenCalledExactlyOnceWith(error);
  expect(app.destroyed).toBe(true);
});

test("two failures before the fallback mounts stay inside the same boundary", async () => {
  const first = new Error("first");
  const second = new Error("second");
  const outer = vi.fn();
  class Root {
    static components = { ErrorBoundary };
    static template = xml`
      <ErrorBoundary error="this.error">
        <t t-set-slot="fallback">failed</t>
        <button t-on-click="this.one"/><button t-on-click="this.two"/>
      </ErrorBoundary>`;
    error = signal<Error | null>(null);
    one() {
      throw first;
    }
    two() {
      throw second;
    }
    setup() {
      onError(outer);
    }
  }
  const app = new App();
  const root = await app.createRoot(Root).mount(fixture);
  const buttons = fixture.querySelectorAll("button");
  buttons[0].click();
  buttons[1].click();
  await nextTick();
  expect(root.error()).toBe(first);
  expect(outer).not.toHaveBeenCalled();
  expect(fixture.textContent).toBe("failed");
  app.destroy();
});

test("rejections from a superseded effect run are ignored", async () => {
  const calls = [makeDeferred(), makeDeferred()];
  const index = signal(0);
  const caught = vi.fn();
  class Root {
    static template = xml``;
    setup() {
      onError(caught);
      effect(() => calls[index()]);
    }
  }
  const app = new App();
  await app.createRoot(Root).mount(fixture);
  index.set(1);
  await nextTick();
  calls[0].reject(new Error("superseded"));
  const current = new Error("current");
  calls[1].reject(current);
  await nextTick();
  expect(caught).toHaveBeenCalledExactlyOnceWith(current);
  app.destroy();
});

test("an explicitly stopped effect reports cleanup errors to its owner", async () => {
  const error = new Error("cleanup");
  const caught = vi.fn();
  class Root {
    static template = xml``;
    stop = effect(() => () => {
      throw error;
    });
    setup() {
      onError(caught);
    }
  }
  const app = new App();
  const root = await app.createRoot(Root).mount(fixture);
  root.stop();
  app.destroy();
  expect(caught).toHaveBeenCalledExactlyOnceWith(error);
});

test("failed setup unwinds and cleans up before the parent handles it", async () => {
  const error = new Error("failed setup");
  const events: unknown[] = [];
  class Child {
    static template = xml``;
    setup() {
      onCleanup(() => events.push("cleaned"));
      effect(() => {
        throw error;
      });
      events.push("continued");
    }
  }
  class Root {
    static components = { Child };
    static template = xml`<Child/>`;
    setup() {
      onError((e) => events.push(e));
    }
  }
  const app = new App();
  await app.createRoot(Root).mount(fixture);
  app.destroy();
  expect(events).toEqual(["cleaned", error]);
});
