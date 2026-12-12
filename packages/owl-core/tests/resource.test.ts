import { effect, signal, Scope, Resource, types as t } from "../src";
import { waitScheduler } from "./helpers";

test("can add and get values", () => {
  const resource = new Resource();
  expect(resource.items()).toEqual([]);
  resource.add("value");
  expect(resource.items()).toEqual(["value"]);
});

test("can check if it contains values", () => {
  const resource = new Resource();

  expect(resource.has("value")).toBe(false);
  resource.add("value");
  expect(resource.has("value")).toBe(true);
});

test("can add multiple values (chainable)", () => {
  const resource = new Resource();
  expect(resource.items()).toEqual([]);
  resource.add("value").add("other");
  expect(resource.items()).toEqual(["value", "other"]);
});

test("can remove values", () => {
  const resource = new Resource();
  resource.add("a").add("b").add("c").add("d");
  expect(resource.items()).toEqual(["a", "b", "c", "d"]);
  resource.delete("b");
  expect(resource.items()).toEqual(["a", "c", "d"]);
  resource.delete("a").delete("d");
  expect(resource.items()).toEqual(["c"]);
});

test("can remove every value", () => {
  const resource = new Resource();
  resource.add("a").add("b");
  resource.clear();
  expect(resource.items()).toEqual([]);
  expect(resource.has("a")).toBe(false);
  resource.add("c");
  expect(resource.items()).toEqual(["c"]);
});

test("clear notifies effects", async () => {
  const resource: Resource<string> = new Resource();
  resource.add("a");
  const steps: string[][] = [];

  effect(() => {
    steps.push(resource.items());
  });
  expect(steps).toEqual([["a"]]);
  resource.clear();
  await waitScheduler();
  expect(steps).toEqual([["a"], []]);
});

test("sequence", async () => {
  const resource = new Resource<string>({ name: "r" });

  resource.add("a", { sequence: 10 });
  resource.add("b"); // default = 50
  resource.add("c", { sequence: 14 });
  resource.add("d", { sequence: 100 });

  const items = resource.items;
  expect(items()).toEqual(["a", "c", "b", "d"]);
});

test("items and effects", async () => {
  const resource: Resource<string> = new Resource();

  resource.add("a");
  const items = resource.items;
  const steps: string[] = [];

  effect(() => {
    steps.push(...items());
  });
  expect(steps).toEqual(["a"]);
  resource.add("b");
  expect(steps).toEqual(["a"]);
  await waitScheduler();
  expect(steps).toEqual(["a", "a", "b"]);
});

test("validation schema", async () => {
  const resource = new Resource({
    name: "test",
    validation: t.object({
      blip: t.string(),
    }),
  });

  resource.add({ blip: "asdf" });
  expect(() => {
    resource.add({ blip: 1 } as any);
  }).toThrow("Resource item does not match the type");
});

test("validation schema, with a class", async () => {
  class A {}
  class B {}

  const resource = new Resource({
    name: "test",
    validation: t.instanceOf(A),
  });

  resource.add(new A());
  expect(() => {
    resource.add(new B());
  }).toThrow("Resource item does not match the type");
});

test("do not bind signals on add", async () => {
  const steps: string[] = [];

  const resource = new Resource<string>();
  effect(() => {
    resource.add("a");
    steps.push("a is added");
  });
  expect(steps.splice(0)).toEqual(["a is added"]);

  resource.add("b");
  await waitScheduler();
  expect(steps.splice(0)).toEqual([]);
});

test("do not bind signals on delete", async () => {
  const steps: string[] = [];

  const resource = new Resource<string>();
  effect(() => {
    resource.delete("a");
    steps.push("a is deleted");
  });
  expect(steps.splice(0)).toEqual(["a is deleted"]);

  resource.add("b");
  await waitScheduler();
  expect(steps.splice(0)).toEqual([]);
});

test("do not bind signals on clear", async () => {
  const steps: string[] = [];

  const resource = new Resource<string>();
  effect(() => {
    resource.clear();
    steps.push("resource is cleared");
  });
  expect(steps.splice(0)).toEqual(["resource is cleared"]);

  resource.add("b");
  await waitScheduler();
  expect(steps.splice(0)).toEqual([]);
});

describe("use()", () => {
  test("throws when called outside a component/plugin context", () => {
    const resource = new Resource<string>();
    expect(() => resource.use("red")).toThrow("No active scope");
  });

  test("does not mutate when called outside a context", () => {
    const resource = new Resource<string>();
    expect(() => resource.use("red")).toThrow();
    expect(resource.has("red")).toBe(false);
    expect(resource.items()).toEqual([]);
  });

  test("adds within plugin setup and removes on plugin destroy", () => {
    const shared = new Resource<string>();

    class A {
      setup() {
        shared.use("red");
      }
    }

    const manager = new Scope({});
    manager.provide([A]);
    expect(shared.items()).toEqual(["red"]);

    manager.destroy();
    expect(shared.items()).toEqual([]);
  });

  test("is chainable", () => {
    const shared = new Resource<string>();

    class A {
      setup() {
        shared.use("a").use("b").use("c");
      }
    }

    const manager = new Scope({});
    manager.provide([A]);
    expect(shared.items()).toEqual(["a", "b", "c"]);

    manager.destroy();
    expect(shared.items()).toEqual([]);
  });

  test("respects sequence option", () => {
    const shared = new Resource<string>();

    class A {
      setup() {
        shared.use("a", { sequence: 100 });
        shared.use("b", { sequence: 10 });
        shared.use("c");
      }
    }

    const manager = new Scope({});
    manager.provide([A]);
    expect(shared.items()).toEqual(["b", "c", "a"]);
  });

  test("only items from destroyed scope are removed", () => {
    const shared = new Resource<string>();

    class A {
      setup() {
        shared.use("a");
      }
    }
    class B {
      setup() {
        shared.use("b");
      }
    }

    const app = {};
    const parent = new Scope(app);
    parent.provide([A]);

    const child = new Scope(app, parent);
    child.provide([B]);
    expect(shared.items()).toEqual(["a", "b"]);

    child.destroy();
    expect(shared.items()).toEqual(["a"]);

    parent.destroy();
    expect(shared.items()).toEqual([]);
  });
});

test("each scope removes only its own occurrence of the same item", () => {
  const resource = new Resource<string>();
  const first = new Scope({});
  const second = new Scope({});
  first.run(() => resource.use("x", { sequence: 10 }));
  resource.add("middle");
  second.run(() => resource.use("x", { sequence: 90 }));
  expect(resource.items()).toEqual(["x", "middle", "x"]);
  first.destroy();
  expect(resource.items()).toEqual(["middle", "x"]);
  second.destroy();
  expect(resource.items()).toEqual(["middle"]);
});

test("a registration can belong to a single effect run", async () => {
  const resource = new Resource<string>();
  const name = signal("a");
  const stop = effect(() => resource.use(name()));
  expect(resource.items()).toEqual(["a"]);
  name.set("b");
  await waitScheduler();
  expect(resource.items()).toEqual(["b"]);
  stop();
  expect(resource.items()).toEqual([]);
});
