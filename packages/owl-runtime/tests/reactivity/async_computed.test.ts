import { App, Component, computed, effect, getAbortSignal, signal, xml } from "../../src";
import { makeDeferred, makeTestFixture, nextTick } from "../helpers";

test("destroying a component aborts its pending request and ignores a late rejection", async () => {
  const request = makeDeferred<number>();
  const publish = vi.fn();
  let abort!: AbortSignal;
  class Root extends Component {
    static template = xml``;
    data = computed(() => {
      abort = getAbortSignal();
      return request;
    });
    setup() {
      effect(() => publish(this.data()));
    }
  }

  const app = new App();
  await app.createRoot(Root).mount(makeTestFixture());
  expect(abort.aborted).toBe(false);
  app.destroy();
  expect(abort.aborted).toBe(true);
  request.reject(new Error("too late"));
  await nextTick();
  expect(publish).not.toHaveBeenCalled();
});

test("refreshing through signal.trigger releases the previous effect while waiting", async () => {
  const first = makeDeferred<string>();
  const second = makeDeferred<string>();
  const requests = [first, second];
  const steps: string[] = [];
  class Root extends Component {
    static template = xml``;
    data = computed(() => requests.shift()!);
    setup() {
      effect(() => {
        const value = this.data();
        steps.push(value);
        return () => steps.push("release " + value);
      });
    }
  }
  const app = new App();
  const root = await app.createRoot(Root).mount(makeTestFixture());
  first.resolve("A");
  await nextTick();
  signal.trigger(root.data);
  await nextTick();
  expect(steps).toEqual(["A", "release A"]);
  second.resolve("B");
  await nextTick();
  app.destroy();
  expect(steps).toEqual(["A", "release A", "B", "release B"]);
});
