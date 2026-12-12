// Lower a block once, while its DOM and all binding sites are known. The
// runtime only builds the inert prototype and clones it. Empty strings are
// real text nodes, including anchors between two structural children.
type ElementSpec = [string, string[]?, (string | ElementSpec)[]?, string?];

export function compileBlock(root: Element, helpers: Set<string>, dynamicTag = false): string {
  let refCount = 0;
  const collect: string[] = [];
  const locations: string[] = [];
  const children: number[][] = [];

  function helper(name: string) {
    helpers.add(name);
    return name;
  }

  function reference(path: string) {
    const index = refCount++;
    collect.push(`r[${index}] = ${path};`);
    return index;
  }

  function visit(el: Element, path: string, ns: string | null): ElementSpec {
    let index: number | undefined;
    const ref = () => (index ??= reference(path));
    const attrs: string[] = [];
    const nodes: (string | ElementSpec)[] = [];
    const spec: ElementSpec = [el.tagName];
    const namespace = el.namespaceURI || el.getAttribute("xmlns") || ns;
    if (namespace && namespace !== ns) {
      spec[3] = namespace;
      if (!el.hasAttribute("xmlns")) attrs.push("xmlns", namespace);
    }
    for (const { name, value } of Array.from(el.attributes)) {
      if (!name.startsWith("block-")) {
        attrs.push(name, value);
        continue;
      }
      const [, kind, id] = name.split("-");
      const i = Number(id ?? value);
      const arg = JSON.stringify(value);
      let setters = "";
      switch (kind) {
        case "handler":
          setters = `, ...${helper("eventSetters")}(${arg})`;
          break;
        case "attributes":
          setters = `, ${helper("attrsSetter")}, ${helper("attrsUpdater")}`;
          break;
        case "attribute":
          if (value === "class" || value === "style") {
            const suffix = value === "class" ? "Class" : "Style";
            setters = `, ${helper("set" + suffix)}, ${helper("update" + suffix)}`;
          } else {
            setters = `, ${helper("createAttrUpdater")}(${arg})`;
          }
          break;
        case "property":
          setters = `, ${helper("makePropSetter")}(${arg})`;
          break;
        case "ref":
          break;
      }
      locations[i] = `[${ref()}${setters}]`;
    }
    // A structural child needs its parent, even if it is the only binding.
    const content = Array.from(el.childNodes);
    if (content.some((node) => node.nodeName.startsWith("block-child-"))) ref();
    let childPath = (index === undefined ? path : `r[${index}]`) + ".firstChild";
    for (const node of content) {
      const tag = node.nodeName;
      const before = refCount;
      if (node.nodeType === Node.TEXT_NODE) {
        nodes.push(node.textContent!);
      } else if (tag.startsWith("block-child-")) {
        const child = [ref()];
        if (content.length > 1) {
          child.push(reference(childPath));
          nodes.push("");
        }
        children[Number(tag.slice(12))] = child;
      } else if (tag.startsWith("block-text-")) {
        locations[Number(tag.slice(11))] = `[${reference(childPath)}]`;
        nodes.push("");
      } else if (node.nextSibling && node.firstChild) {
        // Reuse the path to a sibling with nested bindings. Walking from
        // firstChild for every <li><t t-out="..."/></li> would be quadratic.
        const position = collect.length;
        const local = `n${position}`;
        collect.push("");
        nodes.push(visit(node as Element, local, namespace));
        if (refCount > before) {
          collect[position] = `const ${local} = ${childPath};`;
          childPath = local;
        }
      } else {
        nodes.push(visit(node as Element, childPath, namespace));
      }
      if (!node.firstChild && refCount > before) childPath = `r[${before}]`;
      childPath += ".nextSibling";
    }
    if (attrs.length) spec[1] = attrs;
    if (nodes.length) spec[2] = nodes;
    return spec;
  }

  const spec = visit(root, "el", null);
  const args = [JSON.stringify(spec)];
  if (refCount) {
    args.push(
      `${refCount}`,
      `(el, r) => { ${collect.filter(Boolean).join(" ")} }`,
      `[${locations.join(", ")}]`
    );
    if (children.length) args.push(JSON.stringify(children));
  }
  return `${helper(dynamicTag ? "dynamicBlock" : "createBlock")}(${args.join(", ")})`;
}
