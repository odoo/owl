// Generate a SolidJS adapter and measure the same export sets with one bundler.
import { transformSync } from "@babel/core";
import preset from "babel-preset-solid";
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { gzipSync } from "node:zlib";
import { JSDOM } from "jsdom";
import { pathToFileURL } from "node:url";

const [owl3, owl4, output, solid2Dir, output2] = process.argv.slice(2);
if (!output || !!solid2Dir !== !!output2)
  throw Error("usage: node compare.mjs owl3-dir owl4-dir solid.js [solid2-dir solid2.js]");
const common = {
  bundle: true,
  minify: true,
  write: false,
  target: "es2022",
  define: { "process.env.NODE_ENV": '"production"' },
};
function jsx(source) {
  return transformSync(source, {
    presets: [[preset, { generate: "dom", hydratable: false }]],
    babelrc: false,
    configFile: false,
  }).code;
}
const source = readFileSync(new URL("./solid.jsx", import.meta.url), "utf8");
const stdin = (contents, resolveDir = import.meta.dirname) => ({ contents, resolveDir });
async function adapter(file, code, dir) {
  const result = await build({
    ...common,
    stdin: stdin(code, dir),
    format: "iife",
    globalName: "solidBench",
  });
  writeFileSync(file, result.outputFiles[0].contents);
}
await adapter(
  output,
  jsx(`
  import { render } from "solid-js/web";
  import { batch } from "solid-js";
  import { createMutable } from "solid-js/store";
  function tableStore() {
    const rows = createMutable([]);
    return [rows, op => batch(() => op(rows))];
  }
  ${source}
`)
);

function size(label, contents) {
  console.log(label, contents.length, gzipSync(contents, { level: 9 }).length);
}
async function measure(label, source, alias, templates, dir) {
  const plugins = templates
    ? [
        {
          name: "templates",
          setup(builder) {
            builder.onResolve({ filter: /^templates$/ }, () => ({
              path: "templates",
              namespace: "xml",
            }));
            builder.onLoad({ filter: /.*/, namespace: "xml" }, () => stdin(templates));
          },
        },
      ]
    : [];
  const result = await build({
    ...common,
    stdin: stdin(source, dir),
    alias,
    plugins,
    format: "esm",
  });
  const bundle = result.outputFiles[0];
  if (label.endsWith("-counter")) {
    const { window } = new JSDOM("", { pretendToBeVisual: true, runScripts: "outside-only" });
    try {
      if (label.endsWith("-direct-counter")) {
        if (bundle.text.includes("unused-view")) throw Error("unused template survived bundling");
        window.DOMParser = window.Function = undefined;
      }
      window.eval(bundle.text);
      const frame = () => new Promise((resolve) => window.requestAnimationFrame(resolve));
      await frame();
      await frame();
      const button = window.document.querySelector("button");
      if (button?.textContent !== "0") throw Error(label + " failed to mount");
      button.click();
      await frame();
      await frame();
      if (button.textContent !== "1") throw Error(label + " failed to update");
    } finally {
      window.close();
    }
  }
  size(label, bundle.contents);
}
// Compare the cost of a small working application after tree shaking.
const { window } = new JSDOM();
for (const name of ["window", "document", "DOMParser", "Element", "Node"]) {
  globalThis[name] = window[name];
}
for (const [label, dir] of [
  ["owl3", owl3],
  ["owl4", owl4],
]) {
  const alias = Object.fromEntries(
    ["owl-core", "owl-runtime", "owl-blockdom"].map((name) => [
      "@odoo/" + name,
      path.resolve(dir, "packages", name, "dist", name + ".es.js"),
    ])
  );
  const compiler = path.resolve(dir, "packages/owl-compiler/dist/owl-compiler.es.js");
  const { compile, compileModule } = await import(pathToFileURL(compiler));
  if (compileModule) {
    alias["@odoo/owl-runtime/internal"] = path.resolve(
      dir,
      "packages/owl-runtime/dist/internal.js"
    );
  }
  const dist = path.resolve(dir, "packages/owl/dist");
  size(label + "-iife", readFileSync(path.join(dist, "owl.iife.min.js")));
  const runtime = 'export * from "@odoo/owl-runtime";';
  await measure(label + "-runtime", runtime, alias);
  if (compileModule) {
    for (const name of ["signal", "computed", "effect", "onCleanup", "useProps", "toRaw"]) {
      await measure(label + "-" + name, `export { ${name} } from "@odoo/owl-runtime";`, alias);
    }
    await measure(
      label + "-runtime-all",
      runtime + 'export * from "@odoo/owl-runtime/internal";',
      alias
    );
  }
  await measure(
    label + "-primitives",
    'export {signal,computed,effect} from "@odoo/owl-core"',
    alias
  );
  const xml = '<button t-on-click="() => this.n.set(this.n() + 1)" t-out="this.n()"/>';
  const module = compileModule
    ? compileModule({ Counter: xml })
    : `export const templates = { Counter: ${compile(xml)} };`;
  const base = label === "owl3" ? "Component" : "";
  await measure(
    label + "-counter",
    `
    import { mount, signal, ${base} } from "@odoo/owl-runtime";
    import { templates } from "templates";
    class Counter ${base && "extends Component"} {
      static template = "Counter";
      n = signal(0);
    }
    mount(Counter, document.body, { templates });
  `,
    alias,
    module
  );
  if (compileModule) {
    await measure(
      label + "-direct-counter",
      `
      import { mount, signal } from "@odoo/owl-runtime";
      import { Counter as template } from "templates";
      class Counter {
        static template = template;
        n = signal(0);
      }
      mount(Counter, document.body);
      `,
      alias,
      compileModule({ Counter: xml, Unused: '<div t-att-class="this.name">unused-view</div>' })
    );
  }
}
await measure(
  "solid-runtime",
  'export * from "solid-js"; export * from "solid-js/web"; export * from "solid-js/store"'
);
await measure("solid-primitives", 'export {createSignal,createMemo,createEffect} from "solid-js"');
const counter = `
  import { createSignal } from "solid-js";
  function Counter() {
    const [n, set] = createSignal(0);
    return <button onClick={() => set(n() + 1)}>{n()}</button>;
  }
  render(() => <Counter/>, document.body);
`;
await measure("solid-counter", jsx('import { render } from "solid-js/web";' + counter));

// Resolve both the compiler and the browser imports inside the separate
// Solid 2 installation so the two versions never share a signals runtime.
if (solid2Dir) {
  const dir = path.resolve(solid2Dir);
  const { transform } = createRequire(path.join(dir, "package.json"))("@solidjs/compiler");
  const jsx2 = (code) =>
    transform('import { render } from "@solidjs/web";' + code, {
      filename: "bench.jsx",
      generate: "dom",
      hydratable: false,
      dev: false,
    }).code;
  await adapter(
    output2,
    jsx2(`
    import { createStore } from "solid-js";
    function tableStore() {
      const [rows, setRows] = createStore([]);
      return [rows, op => setRows(draft => { op(draft); })];
    }
    ${source}
  `),
    dir
  );
  const measure2 = (label, code) => measure("solid2-" + label, code, undefined, undefined, dir);
  await measure2("runtime", 'export * from "solid-js"; export * from "@solidjs/web";');
  await measure2("primitives", 'export {createSignal,createMemo,createEffect} from "solid-js"');
  await measure2("counter", jsx2(counter));
}
