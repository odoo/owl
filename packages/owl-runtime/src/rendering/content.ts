import {
  ComputationAtom,
  ComputationFlags,
  addCleanup,
  createOwnedEffect,
  getOwner,
  type Owner,
  runCleanups,
  withOwner,
  invalidateComputation,
  isSuspension,
  OwlError,
  signal,
  Signal,
  STATUS,
  untrack,
  updateComputation,
} from "@odoo/owl-core";
import type { ComponentNode } from "../component_node";
import { createEventHandler } from "../blockdom/events";
import { toText } from "../blockdom/text";
import { Markup } from "../utils";
import { handleError } from "./error_handling";

// -----------------------------------------------------------------------------
// Render-once rendering
// -----------------------------------------------------------------------------
//
// A template is instantiated once, and produces a Content: a range of sibling
// DOM nodes. What changes afterwards is handled by render effects:
//
// - a block (cloned static DOM) has one render effect, which keeps its
//   attributes and properties up to date;
// - a structural node (t-if, t-foreach, t-out, a component, ...) is a region:
//   its render effect decides which sub-contents exist, creates the missing
//   ones and disposes the others.
//
// A component or branch owns its bindings, refs and nested DOM ranges.
// Depth orders the flush of render effects. A region runs before what it
// contains, so a child never reads state its parent is about to discard.
//
// See README.md (in this folder) for the whole design.
// -----------------------------------------------------------------------------

export interface Content {
  /** Inserts (or moves) the nodes of the content before `ref`, in `parent`. */
  mount(parent: Node, ref: Node | null): void;
  /** Detaches the nodes of the content. */
  remove(): void;
  firstNode(): Node;
  lastNode(): Node;
}

// -----------------------------------------------------------------------------
// Ownership
// -----------------------------------------------------------------------------

// A component owns its template directly. Only independently replaceable
// DOM ranges (branches, rows and portals) need a separate lifetime.
export type RenderOwner = ComponentNode | Branch;

export function attach(parent: RenderOwner, child: RenderOwner) {
  child.depth = parent.depth + 1;
  child.boundary = parent.boundary;
  (parent.children ??= new Set()).add(child);
}

export class Branch implements Owner {
  boundary?: LoadingRegion;
  depth = 0;
  children?: Set<RenderOwner>;
  cleanups?: Owner["cleanups"];
  pending?: (() => void)[];
  get errorTarget() {
    return this.node ?? undefined;
  }
  // A portal is outside the DOM range removed by its parent.
  declare remote?: Content;

  constructor(
    readonly parent: RenderOwner | null,
    readonly node: ComponentNode | null = parent?.node ?? null
  ) {
    if (parent) attach(parent, this);
  }
}

export function onInsertion(owner: RenderOwner, fn: () => void) {
  (owner.pending ??= []).push(fn);
}

/** Publish a ref only on first visible insertion. A prepared tree can be
 * discarded without ever exposing its DOM to an effect. */
export function bindRef(
  el: HTMLElement,
  fn: (el: HTMLElement | null, old: HTMLElement | null) => void
) {
  const owner = getCurrentOwner();
  const publish = () => {
    addCleanup(owner, () => fn(null, el));
    fn(el, null);
  };
  // Standalone compiled templates have no managed insertion phase.
  if (owner.node) onInsertion(owner, publish);
  else publish();
}

function getCurrentOwner(): RenderOwner {
  const owner = getOwner();
  // Standalone compiled templates have no parent to retain their effects.
  return owner && "node" in owner ? (owner as RenderOwner) : new Branch(null);
}

export function create<T>(owner: RenderOwner, fn: () => T): T {
  return withOwner(owner, untrack, fn);
}

// Structural changes run before props and leaf bindings. Boundaries decide
// visibility last, inside out, after every binding has had a chance to suspend.
export const enum EffectKind {
  LEAF = 0,
  STRUCTURAL = 1,
  PROPS = 2,
  // Decide visibility after all bindings have had a chance to suspend.
  BOUNDARY = 3,
}

const KIND_DEPTH = 1 << 20;
const kindDepth = [2 * KIND_DEPTH, 0, KIND_DEPTH];

/**
 * Creates a render effect in the current owner, and runs it. It re-runs (in
 * the effect flush, parents first) when something it read changes. An error
 * is routed to the component hosting it.
 */
export function renderEffect(fn: () => void, kind: EffectKind = EffectKind.LEAF) {
  const owner = getCurrentOwner();
  const effect = createOwnedEffect(owner, fn, ComputationFlags.RENDER, renderError);
  // Nested boundaries settle first, since their fallback may suspend too.
  effect.depth =
    kind === EffectKind.BOUNDARY ? 4 * KIND_DEPTH - owner.depth : owner.depth + kindDepth[kind];
  updateComputation(effect);
  return effect;
}

function renderError(owner: RenderOwner, effect: ComputationAtom, error: unknown) {
  if (isSuspension(error)) {
    if (owner.boundary) {
      owner.boundary.wait(effect);
      return;
    }
    error = new OwlError("This template has no loading boundary for a pending computed");
  }
  handleError({ node: owner.node, error });
}

// -----------------------------------------------------------------------------
// DOM lifecycle
// -----------------------------------------------------------------------------

/** Activate children first, preserving registration order for multi-element refs. */
export function mountTree(owner: RenderOwner, reveal = false) {
  const node = owner instanceof Branch ? null : owner;
  if (
    owner.boundary?.hidden ||
    node?.status === STATUS.DESTROYED ||
    (node?.status === STATUS.MOUNTED && !reveal)
  ) {
    return;
  }
  if (owner.children) {
    for (const child of owner.children) mountTree(child, reveal);
  }
  if (owner.node?.isDestroyed()) return;
  if (node) node.status = STATUS.MOUNTED;
  const pending = owner.pending;
  if (pending) {
    owner.pending = undefined;
    for (const publish of pending) {
      if (owner.node?.isDestroyed()) return;
      try {
        publish();
      } catch (error) {
        handleError({ node: owner.node, error });
      }
    }
  }
}

/** Release children first, even if an earlier sibling failed to clean up. */
export function disposeTree(owner: RenderOwner) {
  if (owner instanceof Branch) owner.remote?.remove();
  const children = owner.children;
  owner.children = undefined;
  owner.pending = undefined;
  let errors: unknown[] | undefined;
  if (children) {
    for (const child of children) {
      try {
        disposeTree(child);
      } catch (error) {
        (errors ??= []).push(error);
      }
    }
  }
  if (owner instanceof Branch) {
    owner.parent?.children?.delete(owner);
    try {
      runCleanups(owner);
    } catch (error) {
      handleError({ node: owner.node, error });
    }
  } else {
    owner.finalize((error) => handleError({ node: owner, error }));
  }
  if (errors) throw errors.length === 1 ? errors[0] : new AggregateError(errors);
}

/** Mount newly inserted content. A detached host mounts its own children later. */
export function mountBranch(owner: Branch) {
  if ((!owner.pending && !owner.children) || owner.node?.status !== STATUS.MOUNTED) return;
  if (owner.boundary) owner.boundary.insert(owner);
  else mountTree(owner);
}

// -----------------------------------------------------------------------------
// Static contents
// -----------------------------------------------------------------------------

export class TextContent implements Content {
  node: Text;

  constructor(value: string) {
    this.node = document.createTextNode(value);
  }

  mount(parent: Node, ref: Node | null) {
    parent.insertBefore(this.node, ref);
  }

  remove() {
    this.node.remove();
  }

  firstNode(): Node {
    return this.node;
  }

  lastNode(): Node {
    return this.node;
  }
}

export function text(value: string): Content {
  return new TextContent(value);
}

export class Multi implements Content {
  contents: Content[];

  constructor(contents: Content[]) {
    this.contents = contents;
  }

  mount(parent: Node, ref: Node | null) {
    for (const content of this.contents) {
      content.mount(parent, ref);
    }
  }

  remove() {
    for (const content of this.contents) {
      content.remove();
    }
  }

  firstNode(): Node {
    return this.contents[0].firstNode();
  }

  lastNode(): Node {
    return this.contents[this.contents.length - 1].lastNode();
  }
}

export function multi(contents: Content[]): Content {
  return new Multi(contents);
}

export class HtmlContent implements Content {
  nodes: ChildNode[];

  constructor(html: string) {
    const template = document.createElement("template");
    template.innerHTML = html;
    const nodes = [...(template.content.childNodes as any)] as ChildNode[];
    if (!nodes.length) {
      nodes.push(document.createTextNode(""));
    }
    this.nodes = nodes;
  }

  mount(parent: Node, ref: Node | null) {
    for (const node of this.nodes) {
      parent.insertBefore(node, ref);
    }
  }

  remove() {
    for (const node of this.nodes) {
      node.remove();
    }
  }

  firstNode(): Node {
    return this.nodes[0];
  }

  lastNode(): Node {
    return this.nodes[this.nodes.length - 1];
  }
}

/** The body of a t-set, instantiated where it is output. */
export class LazyValue {
  fn: () => Content;

  constructor(fn: () => Content) {
    this.fn = fn;
  }

  evaluate(): Content {
    return this.fn();
  }

  toString() {
    const owner = new Branch(null, getCurrentOwner().node);
    try {
      const content = create(owner, this.fn);
      const div = document.createElement("div");
      content.mount(div, null);
      return div.innerHTML;
    } finally {
      disposeTree(owner);
    }
  }
}

// -----------------------------------------------------------------------------
// Regions
// -----------------------------------------------------------------------------

const NO_KEY = {};

/** A region replaces its current DOM range in place, without a separate anchor. */
export abstract class Region implements Content {
  owner: RenderOwner;
  content: Content = null as any;
  contentOwner: Branch | null = null;
  key: any = NO_KEY;

  constructor() {
    this.owner = getCurrentOwner();
  }

  /** Runs the render effect of the region (which sets its content). */
  init(fn: () => void, kind = EffectKind.STRUCTURAL) {
    const effect = renderEffect(fn, kind);
    // A suspended or failed first read still needs a position in the DOM.
    this.content ||= new TextContent("");
    return effect;
  }

  mount(parent: Node, ref: Node | null) {
    this.content.mount(parent, ref);
  }

  remove() {
    this.content.remove();
  }

  firstNode(): Node {
    return this.content.firstNode();
  }

  lastNode(): Node {
    return this.content.lastNode();
  }

  replace(key: any, build: (() => Content) | null, withOwner = true) {
    untrack(() => {
      if (!build || !withOwner) {
        this.show(key, build ? build() : text(""), null);
        return;
      }
      const owner = new Branch(this.owner);
      let content: Content;
      try {
        content = create(owner, build);
      } catch (error) {
        disposeTree(owner);
        throw error;
      }
      this.show(key, content, owner);
    });
  }

  /** Replaces the current sub-content by `content`. */
  show(key: any, content: Content, owner: Branch | null) {
    const previous = this.content;
    const previousOwner = this.contentOwner;
    this.key = key;
    this.content = content;
    this.contentOwner = owner;
    if (previous) {
      const first = previous.firstNode();
      const parent = first.parentNode;
      if (parent) {
        content.mount(parent, first);
      }
      previous.remove();
      if (previousOwner) disposeTree(previousOwner);
      if (parent && owner) {
        mountBranch(owner);
      }
    }
  }
}

/**
 * The body has one lifetime, independent of which branch is visible.
 * Region.show detaches its DOM but only owns and disposes the fallback.
 */
export class LoadingRegion extends Region {
  private readers = 0;
  private loading = signal(false);
  private focused?: HTMLElement;
  private visibility: ComputationAtom;
  private insertions?: Branch[];

  constructor(build: () => Content, fallback: () => Content) {
    super();
    const owner = new Branch(this.owner);
    owner.boundary = this;
    const body = create(owner, build);
    this.visibility = this.init(() => {
      const insertions = this.insertions;
      this.insertions = undefined;
      const loading = this.loading();
      if (loading !== this.key) {
        this.replace(loading, loading ? fallback : () => body, loading);
      } else if (insertions && !loading) {
        for (const branch of insertions) mountTree(branch);
      }
    }, EffectKind.BOUNDARY);
  }

  // A sibling may still suspend later in this flush. Publish new refs only
  // once the boundary has decided what is visible. Reveal handles hidden rows.
  insert(branch: Branch) {
    if (this.key === true) return;
    if (this.insertions) this.insertions.push(branch);
    else {
      this.insertions = [branch];
      invalidateComputation(this.visibility);
    }
  }

  get hidden(): boolean {
    return this.key === true || this.readers > 0 || !!this.owner.boundary?.hidden;
  }

  // A portal lives outside the default slot's DOM range. Its render effect
  // follows the same visibility decision, including any enclosing boundaries.
  isLoading(): boolean {
    return this.loading() || !!this.owner.boundary?.isLoading();
  }

  // A pending binding is a resource of this run. Retrying or disposing the
  // binding releases it, including when a keyed row disappears while waiting.
  wait(effect: ComputationAtom) {
    addCleanup(effect, this.release);
    if (++this.readers === 1) this.loading.set(true);
  }

  private release = () => {
    if (--this.readers === 0) this.loading.set(false);
  };

  show(loading: boolean, content: Content, owner: Branch | null) {
    if (loading && this.content) {
      const active = this.content.firstNode().ownerDocument?.activeElement;
      if (active instanceof HTMLElement && contains(this.content, active)) this.focused = active;
    }
    const revealing = this.key === true && !loading;
    super.show(loading, content, owner);
    // Children created while detached get their first mount on reveal.
    if (revealing && this.owner.node?.status === STATUS.MOUNTED) {
      mountTree(this.owner.node, true);
      const el = this.focused;
      this.focused = undefined;
      if (el?.isConnected && el.ownerDocument.activeElement === el.ownerDocument.body) {
        el.focus({ preventScroll: true });
      }
    }
  }
}

/** t-if/t-elif/t-else: `select` returns the index of the branch to show. */
class Toggle extends Region {
  constructor(select: () => number, branches: (() => Content)[]) {
    super();
    this.init(() => {
      const index = select();
      if (index !== this.key) {
        this.replace(index, index >= 0 ? branches[index] : null);
      }
    });
  }
}

export function toggle(select: () => number, branches: (() => Content)[]): Content {
  return new Toggle(select, branches);
}

/** Re-creates its content when its key changes (t-key, dynamic tags, ...). */
class Keyed extends Region {
  constructor(keyFn: () => any, build: (key: any) => Content) {
    super();
    this.init(() => {
      const key = keyFn();
      if (key !== this.key) {
        this.replace(key, () => build(key));
      }
    });
  }
}

export function keyed(keyFn: () => any, build: (key: any) => Content): Content {
  return new Keyed(keyFn, build);
}

// keys of the contents of a t-out (a markup is keyed by its html, a t-set
// body by itself)
const OUT_EMPTY = {};
const OUT_TEXT = {};

/** t-out: a text, some markup, a t-set body, or the default content. */
class Out extends Region {
  // the text to show, if the content to show is a text
  text = "";

  constructor(valueFn: () => any, defaultContent?: () => Content) {
    super();
    this.init(() => {
      const value = valueFn();
      if (value === undefined || value === null) {
        if (this.key !== OUT_EMPTY) {
          this.replace(OUT_EMPTY, defaultContent || null);
        }
      } else if (value instanceof Markup) {
        const html = value.toString();
        if (this.key !== html) {
          this.replace(html, () => new HtmlContent(html), false);
        }
      } else if (value instanceof LazyValue) {
        if (this.key !== value) {
          this.replace(value, () => value.evaluate());
        }
      } else {
        const str = toText(value);
        if (this.key === OUT_TEXT) {
          if (this.text !== str) {
            this.text = str;
            (this.content as TextContent).node.data = str;
          }
        } else {
          this.text = str;
          this.replace(OUT_TEXT, () => new TextContent(str), false);
        }
      }
    }, EffectKind.LEAF);
  }
}

export function out(valueFn: () => any, defaultContent?: () => Content): Content {
  return new Out(valueFn, defaultContent);
}

// -----------------------------------------------------------------------------
// List (t-foreach)
// -----------------------------------------------------------------------------

export function prepareList(collection: unknown): [unknown[], unknown[], number] {
  let keys: unknown[];
  let values: unknown[];

  if (Array.isArray(collection)) {
    keys = collection;
    values = collection;
  } else if (collection instanceof Map) {
    keys = [...collection.keys()];
    values = [...collection.values()];
  } else if (Symbol.iterator in Object(collection)) {
    keys = [...(<Iterable<unknown>>collection)];
    values = keys;
  } else if (collection && typeof collection === "object") {
    values = Object.values(collection);
    keys = Object.keys(collection);
  } else {
    throw new OwlError(`Invalid loop expression: "${collection}" is not iterable`);
  }
  return [keys, values, values.length];
}

interface Row {
  owner: Branch;
  content: Content;
  item: Signal<any>;
  // only for the loop variables that the body uses
  value: Signal<any> | null;
  index: Signal<number> | null;
  last: Signal<boolean> | null;
  isNew: boolean;
}

function setRow(row: Row, item: any, value: any, index: number, n: number) {
  row.item.set(item);
  row.value?.set(value);
  row.index?.set(index);
  row.last?.set(index === n - 1);
}

// same flags as ForEachNoFlag in the compiler
const NO_FIRST = 1;
const NO_LAST = 2;
const NO_INDEX = 4;
const NO_VALUE = 8;

/**
 * A keyed list. Its render effect reads the collection and the keys only:
 * rows are created once, and their loop variables are signals, so a kept row
 * only updates what depends on a changed variable.
 */
class List implements Content {
  anchor: Text = document.createTextNode("");
  owner: RenderOwner;
  ctx: any;
  elem: string;
  noFlags: number;
  rowFn: (ctx: any) => Content;
  rows: Row[] = [];
  map: Map<any, Row> = new Map();

  constructor(
    collectionFn: () => any,
    ctx: any,
    elem: string,
    keyFn: ((ctx: any) => any) | null,
    noFlags: number,
    rowFn: (ctx: any) => Content,
    dev: boolean
  ) {
    this.owner = getCurrentOwner();
    this.ctx = ctx;
    this.elem = elem;
    this.noFlags = noFlags;
    this.rowFn = rowFn;
    // context used to evaluate the keys, before the rows exist. Its variables
    // are own writable properties: they may shadow getters of an outer row
    // with the same loop variable name.
    const indexName = `${elem}_index`;
    const valueName = `${elem}_value`;
    const firstName = `${elem}_first`;
    const lastName = `${elem}_last`;
    const keyCtx = keyFn ? Object.create(ctx) : null;
    if (keyCtx) {
      for (const name of [elem, indexName, valueName, firstName, lastName]) {
        Object.defineProperty(keyCtx, name, { value: undefined, writable: true });
      }
    }
    renderEffect(() => {
      const [collectionKeys, collectionValues, n] = prepareList(collectionFn());
      // read the collection once (subscribing to it), into plain arrays
      const keys = new Array(n);
      for (let i = 0; i < n; i++) {
        keys[i] = collectionKeys[i];
      }
      let values = keys;
      if (collectionValues !== collectionKeys) {
        values = new Array(n);
        for (let i = 0; i < n; i++) {
          values[i] = collectionValues[i];
        }
      }
      const rowKeys = new Array(n);
      if (keyFn) {
        for (let i = 0; i < n; i++) {
          keyCtx[elem] = keys[i];
          keyCtx[indexName] = i;
          keyCtx[valueName] = values[i];
          keyCtx[firstName] = i === 0;
          keyCtx[lastName] = i === n - 1;
          rowKeys[i] = keyFn(keyCtx);
        }
        if (dev) {
          const seen = new Set();
          for (const key of rowKeys) {
            if (seen.has(String(key))) {
              throw new OwlError(`Got duplicate key in t-foreach: ${key}`);
            }
            seen.add(String(key));
          }
        }
      } else {
        for (let i = 0; i < n; i++) {
          rowKeys[i] = i;
        }
      }
      untrack(() => this.update(keys, values, rowKeys));
    }, EffectKind.STRUCTURAL);
  }

  createRow(item: any, value: any, index: number, n: number): Row {
    const owner = new Branch(this.owner);
    const noFlags = this.noFlags;
    const row: Row = {
      owner,
      content: null as any,
      item: signal(item),
      value: noFlags & NO_VALUE ? null : signal(value),
      index: noFlags & NO_INDEX && noFlags & NO_FIRST ? null : signal(index),
      last: noFlags & NO_LAST ? null : signal(index === n - 1),
      isNew: true,
    };
    const elem = this.elem;
    const ctx = Object.create(this.ctx);
    Object.defineProperty(ctx, elem, { get: row.item, enumerable: true });
    if (row.value) {
      Object.defineProperty(ctx, `${elem}_value`, { get: row.value, enumerable: true });
    }
    if (!(noFlags & NO_INDEX)) {
      Object.defineProperty(ctx, `${elem}_index`, { get: row.index!, enumerable: true });
    }
    if (!(noFlags & NO_FIRST)) {
      Object.defineProperty(ctx, `${elem}_first`, {
        get: () => row.index!() === 0,
        enumerable: true,
      });
    }
    if (row.last) {
      Object.defineProperty(ctx, `${elem}_last`, { get: row.last, enumerable: true });
    }
    row.content = create(owner, () => this.rowFn(ctx));
    return row;
  }

  update(keys: any[], values: any[], rowKeys: any[]) {
    const n = rowKeys.length;
    const rows = new Array<Row>(n);
    const map = new Map<any, Row>();
    for (let i = 0; i < n; i++) {
      const key = rowKeys[i];
      const row = this.map.get(key) ?? this.createRow(keys[i], values[i], i, n);
      rows[i] = row;
      map.set(key, row);
    }
    const oldMap = this.map;
    let removed: Row[] | null = null;
    for (const [key, row] of oldMap) {
      if (map.get(key) !== row) {
        (removed ||= []).push(row);
      }
    }
    for (let i = 0; i < n; i++) {
      const row = rows[i];
      if (!row.isNew) {
        setRow(row, keys[i], values[i], i, n);
      }
    }
    const parent = this.anchor.parentNode;
    if (removed) {
      if (n === 0 && parent && this.isAlone(parent)) {
        // the list is all its parent contains: clear it at once
        parent.textContent = "";
        parent.appendChild(this.anchor);
      } else {
        for (const row of removed) {
          row.content.remove();
        }
      }
      for (const row of removed) {
        disposeTree(row.owner);
      }
    }
    this.map = map;
    this.rows = rows;

    if (parent) {
      // place the rows from the end: a kept row only moves if it is not
      // already right before the next one
      let next: Node = this.anchor;
      for (let i = n - 1; i >= 0; i--) {
        const row = rows[i];
        if (row.isNew || row.content.lastNode().nextSibling !== next) {
          row.content.mount(parent, next);
        }
        next = row.content.firstNode();
      }
    }
    for (const row of rows) {
      if (row.isNew) {
        row.isNew = false;
        if (parent) {
          mountBranch(row.owner);
        }
      }
    }
  }

  /** whether the (current) rows and the anchor are all that `parent` contains */
  isAlone(parent: Node): boolean {
    return (
      parent.lastChild === this.anchor &&
      parent.firstChild === (this.rows.length ? this.rows[0].content.firstNode() : this.anchor)
    );
  }

  mount(parent: Node, ref: Node | null) {
    for (const row of this.rows) {
      row.content.mount(parent, ref);
    }
    parent.insertBefore(this.anchor, ref);
  }

  remove() {
    for (const row of this.rows) {
      row.content.remove();
    }
    this.anchor.remove();
  }

  firstNode(): Node {
    return this.rows.length ? this.rows[0].content.firstNode() : this.anchor;
  }

  lastNode(): Node {
    return this.anchor;
  }
}

export function list(
  collectionFn: () => any,
  ctx: any,
  elem: string,
  keyFn: ((ctx: any) => any) | null,
  noFlags: number,
  rowFn: (ctx: any) => Content,
  dev: boolean
): Content {
  return new List(collectionFn, ctx, elem, keyFn, noFlags, rowFn, dev);
}

// -----------------------------------------------------------------------------
// Event catcher (t-on on a component or a slot)
// -----------------------------------------------------------------------------

function contains(content: Content, target: Node) {
  const last = content.lastNode();
  let current: Node | null = content.firstNode();
  while (current) {
    if (current.contains(target)) return true;
    if (current === last) break;
    current = current.nextSibling;
  }
  return false;
}

/**
 * Listens on the parent element, and calls the handlers for events whose
 * target is inside the nodes of its child content (checked when the event
 * happens, so the child content may change).
 */
class Catcher implements Content {
  child: Content;
  handlers: { [event: string]: any[] };
  parentEl: Node | null = null;

  constructor(child: Content, handlers: { [event: string]: any[] }) {
    this.child = child;
    this.handlers = handlers;
    for (const event in handlers) {
      const data = handlers[event];
      // data = [...modifiers, fn, ctx]
      const idx = data.length - 2;
      const fn = data[idx];
      data[idx] = (ctx: any, ev: Event) => {
        if (contains(child, ev.target as Node)) return fn(ctx, ev);
      };
    }
  }

  mount(parent: Node, ref: Node | null) {
    this.child.mount(parent, ref);
    if (parent !== this.parentEl) {
      this.parentEl = parent;
      for (const event in this.handlers) {
        createEventHandler(event).setup.call(parent as HTMLElement, this.handlers[event]);
      }
    }
  }

  remove() {
    this.child.remove();
  }

  firstNode(): Node {
    return this.child.firstNode();
  }

  lastNode(): Node {
    return this.child.lastNode();
  }
}

export function catcher(child: Content, handlers: { [event: string]: any[] }): Content {
  return new Catcher(child, handlers);
}
