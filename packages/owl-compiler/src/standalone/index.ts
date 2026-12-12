// -----------------------------------------------------------------------------
// This file exports a function that allows compiling templates ahead of time.
// It is used by the "compile_owl_template" command registered in the "bin"
// section of owl's package.json
// -----------------------------------------------------------------------------

import { readdir, readFile, stat } from "fs/promises";
import path from "path";
import "./setup_jsdom";
// Compiler imports must be made after setting up jsdom in the global namespace
import { compileModule, parseXML } from "..";

// -----------------------------------------------------------------------------
// helpers
// -----------------------------------------------------------------------------
async function getXmlFiles(paths: string[]): Promise<string[]> {
  return (
    await Promise.all(
      paths.map(async (file) => {
        const stats = await stat(path.join(file));
        if (stats.isDirectory()) {
          return await getXmlFiles(
            (await readdir(file)).map((fileName) => path.join(file, fileName))
          );
        }
        if (file.endsWith(".xml")) {
          return file;
        }
        return [];
      })
    )
  ).flat();
}

export async function compileTemplates(paths: string[], global = false) {
  const files = await getXmlFiles(paths);
  const templates: Record<string, Element> = Object.create(null);
  for (const file of files) {
    const doc = parseXML(await readFile(file, "utf8"));
    for (const template of doc.querySelectorAll("[t-name]")) {
      const name = template.getAttribute("t-name")!;
      template.removeAttribute("owl");
      if (templates[name]) throw new Error(`Duplicate template "${name}" in ${file}`);
      templates[name] = template;
    }
  }
  const code = compileModule(templates, { global });
  console.log(`${Object.keys(templates).length} templates compiled`);
  return code;
}
