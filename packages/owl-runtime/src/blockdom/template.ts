type ElementSpec = [string, string[]?, (string | ElementSpec)[]?, string?];

// Build prototypes in a template document so attributes such as img.src
// cannot start requests before a clone is inserted.
function build(
  doc: Document,
  [tag, attrs, children, ns]: ElementSpec,
  parentNS?: string
): HTMLElement {
  ns ||= parentNS;
  const el = ns ? doc.createElementNS(ns, tag) : doc.createElement(tag);
  if (attrs) {
    for (let i = 0; i < attrs.length; i += 2) el.setAttribute(attrs[i], attrs[i + 1]);
  }
  if (children) {
    for (const child of children) {
      Node.prototype.appendChild.call(
        el,
        typeof child === "string" ? doc.createTextNode(child) : build(doc, child, ns)
      );
    }
  }
  return el as HTMLElement;
}

function templateDocument() {
  return document.createElement("template").content.ownerDocument;
}

// A bare tag has no attributes or descendants to copy. Both factories
// wait for the first render before accessing the document.
export function elementFactory(tag: string) {
  let doc: Document;
  return () => (doc ??= templateDocument()).createElement(tag);
}

export function cloneTemplate(spec: ElementSpec) {
  let prototype: HTMLElement;
  let clone: typeof Node.prototype.cloneNode;
  return () => {
    if (!prototype) {
      prototype = build(templateDocument(), spec);
      clone = Node.prototype.cloneNode;
    }
    return clone.call(prototype, true) as HTMLElement;
  };
}

export function dynamicTemplate([fallback, attrs, children, ns]: ElementSpec) {
  const cache = new Map<string, () => HTMLElement>();
  return (tag: string) => {
    tag ||= fallback;
    let clone = cache.get(tag);
    if (!clone) {
      clone = cloneTemplate([tag, attrs, children, ns]);
      cache.set(tag, clone);
    }
    return clone();
  };
}
