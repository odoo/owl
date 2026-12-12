import * as esbuild from "esbuild";
import { execSync } from "child_process";
import { readFileSync, mkdirSync, writeFileSync } from "fs";

const pkg = JSON.parse(readFileSync("./package.json", "utf-8"));

const IIFE_FILENAME = "dist/owl.iife.js";
const CJS_FILENAME = "dist/owl.cjs";
const ES_FILENAME = "dist/owl.es.js";

if (pkg.module !== ES_FILENAME || pkg.main !== CJS_FILENAME) {
  throw new Error("package.json has been modified. Build script should be updated accordingly");
}

function getGitHash() {
  return execSync("git rev-parse --short HEAD").toString().trim();
}

function addSuffix(filename, suffix) {
  const parts = filename.split(".");
  parts.splice(parts.length - 1, 0, suffix);
  return parts.join(".");
}

const define = {
  __BUILD_DATE__: JSON.stringify(new Date().toISOString()),
  __BUILD_HASH__: JSON.stringify(getGitHash()),
};

async function buildVariant(entry, suffix) {
  const esm = suffix ? addSuffix(ES_FILENAME, suffix) : ES_FILENAME;
  const cjs = suffix ? addSuffix(CJS_FILENAME, suffix) : CJS_FILENAME;
  const iife = suffix ? addSuffix(IIFE_FILENAME, suffix) : IIFE_FILENAME;
  const iifeMin = addSuffix(iife, "min");

  const common = {
    entryPoints: [entry],
    bundle: true,
    define,
    target: "es2022",
    // Force owl-core and owl-blockdom to resolve to their built dist files.
    // Without this, esbuild picks up the `paths` mapping in
    // owl-runtime/tsconfig.json and pulls their sources in addition to their
    // dist (owl-core is also reached via owl-compiler) — bundling them twice.
    alias: {
      "@odoo/owl-core": "../owl-core/dist/owl-core.es.js",
      "@odoo/owl-blockdom": "../owl-blockdom/dist/owl-blockdom.es.js",
    },
  };

  // esbuild exposes the exports of an iife bundle as getters, which cannot be
  // reassigned. Replace the `owl` global with a plain copy, so that code using
  // it (e.g. Odoo) can override them. No export is a live binding (`export
  // let`), so nothing is lost by copying.
  const iifeOptions = { entryPoints: ["src/iife.ts"], format: "iife", globalName: "owl", footer: { js: "owl = { ...owl };" } };

  await Promise.all([
    esbuild.build({ ...common, outfile: esm, format: "esm" }),
    esbuild.build({ ...common, outfile: cjs, format: "cjs" }),
    esbuild.build({ ...common, ...iifeOptions, outfile: iife }),
    esbuild.build({ ...common, ...iifeOptions, outfile: iifeMin, minify: true }),
  ]);
}

// The reference for coding agents ships next to the bundles (npm package and
// GitHub release), so that it travels with the owl.js it describes. It is
// stamped with the version, so a reader can tell which build it matches.
function buildAgentReference() {
  const content = readFileSync("owl.llm.md", "utf-8").replaceAll("__VERSION__", pkg.version);
  mkdirSync("dist", { recursive: true });
  writeFileSync("dist/owl.llm.md", content);
}

function buildTypes() {
  mkdirSync("dist/types", { recursive: true });
  execSync(
    "npx dts-bundle-generator --project tsconfig.types.json -o dist/types/owl.d.ts src/index.ts --no-banner",
    { stdio: "inherit" }
  );
}

const target = process.argv[2];

switch (target) {
  case "types":
    buildTypes();
    break;
  default:
    await buildVariant("src/index.ts");
    buildAgentReference();
}
