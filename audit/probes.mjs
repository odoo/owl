// Run node --expose-gc audit/probes.mjs from the repository root after npm run build.
// Run as a standalone process. This installs DOM globals and destroys the apps it creates.
// Failed expectations are intentional on the audited revision. See README.md for details.
import { JSDOM } from "jsdom";
import { isDeepStrictEqual } from "node:util";

const { window } = new JSDOM("", { pretendToBeVisual: true });
for (const name of [
  "window",
  "document",
  "Document",
  "Node",
  "HTMLElement",
  "Element",
  "DOMParser",
  "DOMTokenList",
  "CharacterData",
  "ShadowRoot",
  "XMLSerializer",
  "Text",
  "Event",
  "EventTarget",
  "CustomEvent",
]) {
  globalThis[name] = window[name];
}
const {
  App,
  Component,
  Plugin,
  effect,
  mount,
  onWillDestroy,
  onWillStart,
  proxy,
  signal,
  useEffect,
  useListener,
  useProps,
  xml,
  __info__,
} = await import("@odoo/owl");
console.log("Testing", __info__.version, __info__.hash);
let failures = 0;
function check(name, actual, expected) {
  const ok = isDeepStrictEqual(actual, expected);
  if (!ok) failures++;
  console.log(ok ? "PASS" : "FAIL", name, { actual, expected });
}
function fixture() {
  const el = document.createElement("section");
  document.body.append(el);
  return el;
}
class Hello extends Component {
  static template = xml`<div>hello</div>`;
}

{
  const before = new Set(App.apps);
  let runs = 0,
    events = 0,
    cleanups = 0;
  const count = signal(0);
  class Broken extends Component {
    static template = Hello.template;
    setup() {
      useEffect(() => {
        count();
        runs++;
      });
      useListener(window, "probe", () => events++);
      onWillDestroy(() => cleanups++);
      throw new Error("setup failed");
    }
  }
  await mount(Broken, fixture()).catch((e) => {
    if (e.message !== "setup failed") throw e;
  });
  check("failed mount releases app", App.apps.size - before.size, 0);
  for (const app of App.apps) {
    if (!before.has(app)) app.destroy();
  }
  count.set(1);
  window.dispatchEvent(new Event("probe"));
  await Promise.resolve();
  check("failed setup cleanup after app destruction", [runs, events, cleanups], [1, 0, 1]);
}
{
  const app = new App();
  const root = app.createRoot(Hello);
  let prepared = false;
  const ready = root.prepare();
  ready.then(() => {
    prepared = true;
  });
  await root.mount(fixture());
  await Promise.resolve();
  check("prepare settles by successful mount", prepared, true);
  app.destroy();
  await Promise.resolve();
  check("prepare has settled after destruction", prepared, true);
}
{
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const starts = [];
  class First extends Plugin {
    static sequence = 1;
    setup() {
      onWillStart(() => gate);
    }
  }
  class Second extends Plugin {
    static sequence = 2;
    setup() {
      starts.push("second");
    }
  }
  const app = new App({ plugins: [First, Second] });
  const ready = app.pluginManager.ready;
  app.destroy();
  release();
  await ready;
  check("destroy stops pending plugin batches", starts, []);
}
{
  const m = proxy(new Map());
  const seen = [];
  const stop = effect(() => {
    seen.push(m.has("entry"));
  });
  m.set("entry", undefined);
  await Promise.resolve();
  check("Map.has observes a present undefined value", seen, [false, true]);
  stop();
  const values = [];
  const off = effect(() => {
    values.push(m.get("b"));
  });
  m.set("a", 1).set("b", 2);
  await Promise.resolve();
  check("chained Map.set notifies second key", values, [undefined, 2]);
  off();
}
{
  const raw = { nested: { n: 1 } };
  const shallow = signal.Object(raw);
  const deep = proxy(raw);
  const seen = [];
  const stop = effect(() => {
    seen.push(deep.nested.n);
  });
  deep.nested.n++;
  await Promise.resolve();
  check("deep proxy after shallow signal", seen, [1, 2]);
  check("signal remains shallow", shallow().nested === raw.nested, true);
  stop();
}
{
  let runs = 0;
  const x = signal(0);
  const stop = effect(() => {
    effect(() => {
      x();
      runs++;
    });
    return () => {
      throw new Error("cleanup failed");
    };
  });
  try {
    stop();
  } catch (e) {
    if (e.message !== "cleanup failed") throw e;
  }
  x.set(1);
  await Promise.resolve();
  check("throwing cleanup still disposes child effect", runs, 1);
}
{
  const target = fixture();
  class Label extends Component {
    static template = xml`<i t-out="this.props.value()"/>`;
    props = useProps();
  }
  class Pair extends Component {
    static components = { Label };
    static template = xml`<div><t t-call="entry" v="'A'"/><t t-call="entry" v="'B'"/></div>`;
  }
  const app = new App({ templates: { entry: '<Label value.signal="v"/>' } });
  await app.createRoot(Pair).mount(target);
  check("two calls with distinct signal props", target.textContent, "AB");
  app.destroy();
}
{
  const target = fixture();
  const order = [];
  class Capture extends Component {
    static template = xml`<div t-on-click.synthetic.capture="() => this.record('outer')"><button t-on-click.synthetic.capture="() => this.record('inner')"/></div>`;
    record(value) {
      order.push(value);
    }
  }
  const app = new App();
  await app.createRoot(Capture).mount(target);
  target.querySelector("button").click();
  check("synthetic capture follows capture order", order, ["outer", "inner"]);
  app.destroy();
}
{
  const templates = new DOMParser().parseFromString(
    '<templates><div t-name="stamp" t-custom-label=""/></templates>',
    "text/xml"
  );
  class Stamp extends Component {
    static template = "stamp";
  }
  const labels = [];
  for (const text of ["first", "second"]) {
    const target = fixture();
    const app = new App({
      templates,
      customDirectives: {
        label(el) {
          el.textContent = text;
        },
      },
    });
    await app.createRoot(Stamp).mount(target);
    labels.push(target.textContent);
    app.destroy();
  }
  check("shared XML respects each app's directives", labels, ["first", "second"]);
}

// Garbage collection is non-deterministic. Log the comparisons without asserting counts.
if (globalThis.gc) {
  async function collect() {
    for (let i = 0; i < 5; i++) {
      await new Promise(setImmediate);
      globalThis.gc();
    }
  }
  function retained(refs) {
    return refs.filter((ref) => ref.deref() !== undefined).length;
  }
  function sample(map) {
    return Array.from({ length: 1000 }, () => {
      const key = {};
      map.has(key);
      return new WeakRef(key);
    });
  }
  const native = new WeakMap();
  const wrapped = proxy(new WeakMap());
  const a = sample(native),
    b = sample(wrapped);
  await collect();
  console.log("WeakMap keys still live (native, proxied)", retained(a), retained(b));
  native.has({});
  wrapped.has({});

  class Row extends Component {
    static template = xml`<i/>`;
  }
  class Rows extends Component {
    static components = { Row };
    rows = signal(Array.from({ length: 100 }, (_, id) => ({ id })));
  }
  class Plain extends Rows {
    static template = xml`<div><Row t-foreach="this.rows()" t-as="r" t-key="r.id" data="r"/></div>`;
  }
  class Adapted extends Rows {
    static template = xml`<div><Row t-foreach="this.rows()" t-as="r" t-key="r.id" data.signal="r"/></div>`;
  }
  for (const Parent of [Plain, Adapted]) {
    const target = fixture();
    const app = new App();
    const parent = await app.createRoot(Parent).mount(target);
    const refs = parent.rows().map((row) => new WeakRef(row));
    check(Parent.name + " rows mounted", target.querySelectorAll("i").length, 100);
    parent.rows.set([]);
    await new Promise((resolve) =>
      window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))
    );
    check(Parent.name + " rows removed", target.querySelectorAll("i").length, 0);
    await collect();
    console.log(Parent.name, "removed rows still live out of 100", retained(refs));
    app.destroy();
  }
} else {
  console.log("Use node --expose-gc for the optional retention comparisons.");
}
window.close();
console.log(failures, "expectations failed");
process.exitCode = failures ? 1 : 0;
