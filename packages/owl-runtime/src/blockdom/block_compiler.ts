import { OwlError } from "@odoo/owl-core";
import {
  attrsSetter,
  attrsUpdater,
  createAttrUpdater,
  setClass,
  setStyle,
  updateClass,
  updateStyle,
} from "./attributes";
import { config } from "./config";
import { createEventHandler } from "./events";
import {
  bindRef,
  type Content,
  getCurrentOwner,
  type RenderOwner,
  renderEffect,
  updateOutput,
} from "../rendering/content";

const getDescriptor = (o: any, p: any) => Object.getOwnPropertyDescriptor(o, p)!;
let nodeProto: Node;
let elementProto: Element;
let nodeGetFirstChild: () => ChildNode | null;
let nodeGetNextSibling: () => ChildNode | null;
if (typeof Node !== "undefined") {
  nodeProto = Node.prototype;
  elementProto = Element.prototype;
  nodeGetFirstChild = getDescriptor(nodeProto, "firstChild").get!;
  nodeGetNextSibling = getDescriptor(nodeProto, "nextSibling").get!;
}

const NO_OP = () => {};

function makePropSetter(name: string): Setter<HTMLElement> {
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

const cache: { [key: string]: BlockType } = {};

/**
 * Compiling blocks is a multi-step process:
 *
 * 1. build an IntermediateTree from the HTML element. This intermediate tree
 *    is a binary tree structure that encode dynamic info sub nodes, and the
 *    path required to reach them
 * 2. process the tree to build a block context, which is an object that aggregate
 *    all dynamic info in a list, and also, all ref indexes.
 * 3. process the context to build appropriate builder/setter functions
 * 4. make a dynamic block class, which will efficiently collect references and
 *    create/update dynamic locations/children
 *
 * @param str
 * @returns a new block type, that can build concrete blocks
 */
export function createBlock(str: string): BlockType {
  if (str in cache) {
    return cache[str];
  }

  // step 0: prepare html base element
  const doc = new DOMParser().parseFromString(`<t>${str}</t>`, "text/xml");
  const node = doc.firstChild!.firstChild!;
  if (config.shouldNormalizeDom) {
    normalizeNode(node as any);
  }

  // step 1: prepare intermediate tree
  const tree = buildTree(node);

  // step 2: prepare block context
  const context = buildContext(tree);

  // step 3: build the final block class
  const template = tree.el as HTMLElement;
  const Block = buildBlock(template, context);
  cache[str] = Block;
  return Block;
}

// -----------------------------------------------------------------------------
// Helper
// -----------------------------------------------------------------------------

function normalizeNode(node: HTMLElement | Text) {
  if (node.nodeType === Node.TEXT_NODE) {
    if (!/\S/.test((node as Text).textContent!)) {
      (node as Text).remove();
      return;
    }
  }
  if (node.nodeType === Node.ELEMENT_NODE) {
    if ((node as HTMLElement).tagName === "pre") {
      return;
    }
  }
  for (let i = node.childNodes.length - 1; i >= 0; --i) {
    normalizeNode(node.childNodes.item(i) as any);
  }
}

// -----------------------------------------------------------------------------
// building a intermediate tree
// -----------------------------------------------------------------------------

interface DynamicInfo {
  idx: number;
  refIdx?: number;
  type: "text" | "child" | "handler" | "attribute" | "attributes" | "property" | "ref";
  isOnlyChild?: boolean;
  name?: string;
  tag?: string;
  event?: string;
}

interface IntermediateTree {
  parent: IntermediateTree | null;
  firstChild: IntermediateTree | null;
  nextSibling: IntermediateTree | null;
  el: Node;
  info: DynamicInfo[];
  isRef?: boolean;
  refIdx?: number;
  refN: number;
  currentNS: string | null;
}

function buildTree(
  node: Node,
  parent: IntermediateTree | null = null,
  domParentTree: IntermediateTree | null = null
): IntermediateTree {
  switch (node.nodeType) {
    case Node.ELEMENT_NODE: {
      // HTMLElement
      let currentNS = domParentTree && domParentTree.currentNS;
      const tagName = (node as Element).tagName;
      let el: Node | undefined = undefined;
      const info: DynamicInfo[] = [];
      if (tagName.startsWith("block-text-")) {
        const index = parseInt(tagName.slice(11), 10);
        info.push({ type: "text", idx: index });
        el = document.createTextNode("");
      }
      if (tagName.startsWith("block-child-")) {
        if (!domParentTree!.isRef) {
          addRef(domParentTree!);
        }
        const index = parseInt(tagName.slice(12), 10);
        info.push({ type: "child", idx: index });
        el = document.createTextNode("");
      }
      currentNS ||= (node as Element).namespaceURI;
      if (!el) {
        el = currentNS
          ? document.createElementNS(currentNS, tagName)
          : document.createElement(tagName);
      }
      if (el instanceof Element) {
        if (!domParentTree) {
          // some html elements may have side effects when setting their attributes.
          // For example, setting the src attribute of an <img/> will trigger a
          // request to get the corresponding image. This is something that we
          // don't want at compile time. We avoid that by putting the content of
          // the block in a <template/> element
          const fragment = document.createElement("template").content;
          fragment.appendChild(el);
        }
        const attrs = (node as Element).attributes;
        for (let i = 0; i < attrs.length; i++) {
          const attrName = attrs[i].name;
          const attrValue = attrs[i].value;
          if (attrName.startsWith("block-handler-")) {
            const idx = parseInt(attrName.slice(14), 10);
            info.push({
              type: "handler",
              idx,
              event: attrValue,
            });
          } else if (attrName.startsWith("block-attribute-")) {
            const idx = parseInt(attrName.slice(16), 10);
            info.push({
              type: "attribute",
              idx,
              name: attrValue,
              tag: tagName,
            });
          } else if (attrName.startsWith("block-property-")) {
            const idx = parseInt(attrName.slice(15), 10);
            info.push({
              type: "property",
              idx,
              name: attrValue,
              tag: tagName,
            });
          } else if (attrName === "block-attributes") {
            info.push({
              type: "attributes",
              idx: parseInt(attrValue, 10),
            });
          } else if (attrName === "block-ref") {
            info.push({
              type: "ref",
              idx: parseInt(attrValue, 10),
            });
          } else {
            el.setAttribute(attrs[i].name, attrValue);
          }
        }
      }

      const tree: IntermediateTree = {
        parent,
        firstChild: null,
        nextSibling: null,
        el,
        info,
        refN: 0,
        currentNS,
      };

      if (node.firstChild) {
        const childNode = node.childNodes[0];
        if (
          node.childNodes.length === 1 &&
          childNode.nodeType === Node.ELEMENT_NODE &&
          (childNode as Element).tagName.startsWith("block-child-")
        ) {
          const tagName = (childNode as Element).tagName;
          const index = parseInt(tagName.slice(12), 10);
          info.push({ idx: index, type: "child", isOnlyChild: true });
        } else {
          tree.firstChild = buildTree(node.firstChild, tree, tree);
          el.appendChild(tree.firstChild.el);
          let curNode: Node | null = node.firstChild;
          let curTree: IntermediateTree | null = tree.firstChild;
          while ((curNode = curNode.nextSibling)) {
            curTree.nextSibling = buildTree(curNode, curTree, tree);
            el.appendChild(curTree.nextSibling.el);
            curTree = curTree.nextSibling;
          }
        }
      }
      if (tree.info.length) {
        addRef(tree);
      }
      return tree;
    }
    case Node.TEXT_NODE: {
      return {
        parent: parent,
        firstChild: null,
        nextSibling: null,
        el: document.createTextNode(node.textContent!),
        info: [],
        refN: 0,
        currentNS: null,
      };
    }
  }
  throw new OwlError("boom");
}

function addRef(tree: IntermediateTree) {
  tree.isRef = true;
  do {
    tree.refN++;
  } while ((tree = tree.parent as any));
}

function parentTree(tree: IntermediateTree): IntermediateTree | null {
  let parent = tree.parent;
  while (parent && parent.nextSibling === tree) {
    tree = parent;
    parent = parent.parent;
  }
  return parent;
}

// -----------------------------------------------------------------------------
// Building a block context
// -----------------------------------------------------------------------------

interface RefCollector {
  idx: number;
  prevIdx: number;
  getVal: Function;
}

export type Setter<T = any> = (this: T, value: any) => void;
type Updater<T = any> = (this: T, value: any, oldVal: any) => void;

interface Location {
  refIdx: number;
  setData: Setter | null; // text locations can switch to rich content
  updateData: Updater;
}

interface IndexedLocation extends Location {
  idx: number;
}

interface Child {
  parentRefIdx: number;
  afterRefIdx?: number;
  isOnlyChild?: boolean;
}

interface BlockCtx {
  refN: number;
  collectors: RefCollector[];
  locations: IndexedLocation[];
  children: Child[];
  cbRefs: number[];
}

function buildContext(tree: IntermediateTree, ctx?: BlockCtx, fromIdx?: number): BlockCtx {
  if (!ctx) {
    const children = new Array(tree.info.filter((v) => v.type === "child").length);
    ctx = { collectors: [], locations: [], children, cbRefs: [], refN: tree.refN };
    fromIdx = 0;
  }
  if (tree.refN) {
    const initialIdx = fromIdx!;
    const isRef = tree.isRef;
    const firstChild = tree.firstChild ? tree.firstChild.refN : 0;
    const nextSibling = tree.nextSibling ? tree.nextSibling.refN : 0;

    //node
    if (isRef) {
      for (let info of tree.info) {
        info.refIdx = initialIdx!;
      }
      tree.refIdx = initialIdx!;
      updateCtx(ctx, tree);
      fromIdx!++;
    }

    // right
    if (nextSibling) {
      const idx = fromIdx! + firstChild;
      ctx.collectors.push({ idx, prevIdx: initialIdx, getVal: nodeGetNextSibling });
      buildContext(tree.nextSibling!, ctx, idx);
    }

    // left
    if (firstChild) {
      ctx.collectors.push({ idx: fromIdx!, prevIdx: initialIdx, getVal: nodeGetFirstChild });
      buildContext(tree.firstChild!, ctx, fromIdx!);
    }
  }

  return ctx;
}

function updateCtx(ctx: BlockCtx, tree: IntermediateTree) {
  for (let info of tree.info) {
    switch (info.type) {
      case "text":
        ctx.locations.push({
          idx: info.idx,
          refIdx: info.refIdx!,
          setData: null,
          updateData: NO_OP,
        });
        break;
      case "child":
        if (info.isOnlyChild) {
          // tree is the parentnode here
          ctx.children[info.idx] = {
            parentRefIdx: info.refIdx!,
            isOnlyChild: true,
          };
        } else {
          // tree is the anchor text node
          ctx.children[info.idx] = {
            parentRefIdx: parentTree(tree)!.refIdx!,
            afterRefIdx: info.refIdx!,
          };
        }
        break;
      case "property": {
        const refIdx = info.refIdx!;
        const setProp = makePropSetter(info.name!);
        ctx.locations.push({
          idx: info.idx,
          refIdx,
          setData: setProp,
          updateData: setProp,
        });
        break;
      }
      case "attribute": {
        const refIdx = info.refIdx!;
        let updater: any;
        let setter: any;
        if (info.name === "class") {
          setter = setClass;
          updater = updateClass;
        } else if (info.name === "style") {
          setter = setStyle;
          updater = updateStyle;
        } else {
          setter = createAttrUpdater(info.name!);
          updater = setter;
        }
        ctx.locations.push({
          idx: info.idx,
          refIdx,
          setData: setter,
          updateData: updater,
        });
        break;
      }
      case "attributes":
        ctx.locations.push({
          idx: info.idx,
          refIdx: info.refIdx!,
          setData: attrsSetter,
          updateData: attrsUpdater,
        });
        break;
      case "handler": {
        const { setup, update } = createEventHandler(info.event!);
        ctx.locations.push({
          idx: info.idx,
          refIdx: info.refIdx!,
          setData: setup,
          updateData: update,
        });
        break;
      }
      case "ref": {
        ctx.locations.push({
          idx: info.idx,
          refIdx: info.refIdx!,
          setData: NO_OP,
          updateData: NO_OP,
        });
        ctx.cbRefs.push(info.idx);
        break;
      }
    }
  }
}
// -----------------------------------------------------------------------------
// building the concrete block class
// -----------------------------------------------------------------------------

function buildBlock(template: HTMLElement, ctx: BlockCtx): BlockType {
  const B = createBlockClass(template, ctx);
  return () => new B();
}

type BlockClass = new () => Block;

// marks a location that was never set
const NOT_SET = {};

function createBlockClass(template: HTMLElement, ctx: BlockCtx): BlockClass {
  const { refN, collectors, children, locations } = ctx;
  locations.sort((a, b) => a.idx - b.idx);
  const locN = locations.length;
  const isDynamic = refN > 0;

  // Flatten locations into parallel arrays (hot path optimization)
  const locRefIdxs: number[] = locations.map((l) => l.refIdx);
  const locSetters = locations.map((l) => l.setData);
  const locUpdaters: Updater[] = locations.map((l) => l.updateData);

  // Bitpack collectors into uint32 array
  // Layout: bits 0-14: idx, bits 15-29: prevIdx, bit 30: isFirstChild
  const GETTERS = [nodeGetNextSibling, nodeGetFirstChild];
  const colN = collectors.length;
  const colPacked: number[] = collectors.map(
    (c) =>
      (c.idx & 0x7fff) |
      ((c.prevIdx & 0x7fff) << 15) |
      ((c.getVal === nodeGetFirstChild ? 1 : 0) << 30)
  );

  // Bitpack children locations into uint32 array
  // Layout: bits 0-14: parentRefIdx, bit 15: isOnlyChild, bits 16-30: afterRefIdx
  const childInfos: number[] = children.map(
    (c) =>
      (c.parentRefIdx & 0x7fff) |
      ((c.isOnlyChild ? 1 : 0) << 15) |
      (((c.afterRefIdx ?? 0) & 0x7fff) << 16)
  );

  // these values are defined here to make them faster to lookup in the class
  // block scope
  const nodeCloneNode = nodeProto.cloneNode;
  const nodeInsertBefore = nodeProto.insertBefore;
  const elementRemove = elementProto.remove;

  class BlockInstance implements Block {
    el: HTMLElement;
    // Node references first, then the previous value of each dynamic location.
    slots!: any[];
    owner?: RenderOwner;

    constructor() {
      const el = nodeCloneNode.call(template, true) as HTMLElement;
      this.el = el;
      if (isDynamic) {
        // collecting references
        const refs = new Array(refN + locN);
        refs[0] = el;
        for (let i = 0; i < colN; i++) {
          const packed = colPacked[i];
          refs[packed & 0x7fff] = GETTERS[(packed >> 30) & 1].call(refs[(packed >> 15) & 0x7fff])!;
        }
        if (locN) refs.fill(NOT_SET, refN);
        this.slots = refs;
      }
    }

    set(i: number, value: any) {
      const slots = this.slots;
      const slot = refN + i;
      const node = slots[locRefIdxs[i]];
      const previous = slots[slot];
      const setter = locSetters[i];
      if (!setter) {
        slots[slot] = updateOutput(node, previous, value, this.owner);
      } else if (previous === NOT_SET) {
        slots[slot] = value;
        setter.call(node, value);
      } else if (previous !== value) {
        slots[slot] = value;
        locUpdaters[i].call(node, value, previous);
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
      const el = this.slots[locRefIdxs[i]] as HTMLElement;
      bindRef(el, fn);
    }

    insert(i: number, content: Content) {
      const info = childInfos[i];
      const refs = this.slots;
      const afterRefIdx = (info >> 16) & 0x7fff;
      content.mount(refs[info & 0x7fff], afterRefIdx ? refs[afterRefIdx] : null);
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
