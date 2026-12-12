import { createEventHandler } from "./events";
import {
  bindRef,
  type Content,
  getCurrentOwner,
  type RenderOwner,
  renderEffect,
  updateOutput,
} from "../rendering/content";

export type Setter<T = any> = (this: T, value: any) => void;
type Updater = (this: any, value: any, oldVal: any) => void;
type Binding = [number, Setter?, Updater?];
type Child = [number, number?];
type ElementSpec = [string, string[]?, (string | ElementSpec)[]?, string?];

export function eventSetters(name: string): [Setter, Updater] {
  const { setup, update } = createEventHandler(name);
  return [setup, update];
}

export function makePropSetter(name: string): Setter<HTMLElement> {
  return function setProp(this: HTMLElement, value: any) {
    // support 0, fallback to empty string for other falsy values
    (this as any)[name] = value === 0 ? 0 : value ? value.valueOf() : "";
  };
}

// -----------------------------------------------------------------------------
// Main compiler code
// -----------------------------------------------------------------------------

/**
 * An instance of a block template: a cloned element, whose dynamic locations
 * (attributes, properties, handlers, refs) are set through `set` and `ref`,
 * and whose child slots receive contents through `insert`.
 */
export interface Block extends Content {
  el: HTMLElement;
  /** sets the value of location `i`, if it changed */
  set(i: number, value: any): void;
  /** track text locations independently from the attributes */
  bindText(ctx: any, reads: TextRead[]): void;
  /** binds a t-ref callback to the element of location `i` */
  ref(i: number, fn: (el: HTMLElement | null, previousEl: HTMLElement | null) => void): void;
  /** inserts a content at child slot `i` */
  insert(i: number, content: Content): void;
}

type TextRead = (block: Block, ctx: any) => void;

function updateText(this: Block, ctx: any, reads: TextRead[]) {
  for (const read of reads) read(this, ctx);
}

type BlockType = () => Block;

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
      el.appendChild(typeof child === "string" ? doc.createTextNode(child) : build(doc, child, ns));
    }
  }
  return el as HTMLElement;
}

export function dynamicBlock(spec: ElementSpec, ...bindings: Bindings) {
  const cache = new Map<string, BlockType>();
  return (tag: string) => {
    tag ||= spec[0];
    let factory = cache.get(tag);
    if (!factory) {
      const [, attrs, children, ns] = spec;
      factory = createBlock([tag, attrs, children, ns], ...bindings);
      cache.set(tag, factory);
    }
    return factory;
  };
}

const NOT_SET = {};

type Bindings = [
  refCount?: number,
  collect?: (el: HTMLElement, refs: any[]) => void,
  locations?: Binding[],
  children?: Child[],
];

export function createBlock(spec: ElementSpec, ...bindings: Bindings): BlockType {
  // A precompiled catalog can contain thousands of unused views.
  let Factory: (new () => Block) | undefined;
  return () => new (Factory ??= blockClass(spec, ...bindings))();
}

function blockClass(
  spec: ElementSpec,
  refN = 0,
  collect?: (el: HTMLElement, refs: any[]) => void,
  locations: Binding[] = [],
  children: Child[] = []
) {
  const template = build(document.createElement("template").content.ownerDocument, spec);
  const locN = locations.length;
  const nodeCloneNode = Node.prototype.cloneNode;
  const nodeInsertBefore = Node.prototype.insertBefore;
  const elementRemove = Element.prototype.remove;

  class BlockInstance implements Block {
    el: HTMLElement;
    // Node references first, then the previous value of each dynamic location.
    slots!: any[];
    owner?: RenderOwner;

    constructor() {
      const el = nodeCloneNode.call(template, true) as HTMLElement;
      this.el = el;
      if (collect) {
        // collecting references
        const refs = new Array(refN + locN);
        collect(el, refs);
        if (locN) refs.fill(NOT_SET, refN);
        this.slots = refs;
      }
    }

    set(i: number, value: any) {
      const slots = this.slots;
      const slot = refN + i;
      const node = slots[locations[i][0]];
      const previous = slots[slot];
      const setter = locations[i][1];
      if (!setter) {
        slots[slot] = updateOutput(node, previous, value, this.owner);
      } else if (previous === NOT_SET) {
        slots[slot] = value;
        setter.call(node, value);
      } else if (previous !== value) {
        slots[slot] = value;
        (locations[i][2] ?? setter).call(node, value, previous);
      }
    }

    bindText(ctx: any, reads: TextRead[]) {
      this.owner = getCurrentOwner();
      // A suspended read must not prevent sibling requests from starting.
      if (reads.length === 1 || this.owner.boundary) {
        for (const read of reads) renderEffect(read.bind(null, this, ctx));
      } else {
        renderEffect(updateText.bind(this, ctx, reads));
      }
    }

    ref(i: number, fn: (el: HTMLElement | null, previousEl: HTMLElement | null) => void) {
      const el = this.slots[locations[i][0]] as HTMLElement;
      bindRef(el, fn);
    }

    insert(i: number, content: Content) {
      const child = children[i];
      const refs = this.slots;
      content.mount(refs[child[0]], child[1] === undefined ? null : refs[child[1]]);
    }

    mount(parent: Node, ref: Node | null) {
      nodeInsertBefore.call(parent, this.el, ref);
    }

    remove() {
      elementRemove.call(this.el);
    }

    firstNode(): Node {
      return this.el;
    }

    lastNode(): Node {
      return this.el;
    }
  }
  return BlockInstance;
}
