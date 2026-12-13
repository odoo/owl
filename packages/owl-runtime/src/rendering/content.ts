import {
  ComputationAtom,
  ComputationFlags,
  addCleanup,
  createOwnedEffect,
  getOwner,
  readOwner,
  type Owner,
  runCleanups,
  withOwner,
  invalidateComputation,
  isSuspension,
  OwlError,
  signal,
  snapshotArray,
  type Atom,
  createAtom,
  readAtom,
  writeAtom,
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
// - cloned elements and text nodes are their own content. The enclosing
//   owner keeps the effects that update text and attributes;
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

export type Content = ChildNode | ContentRange;

// Call native methods directly since named form controls can shadow them.
// Use nodeType so that a node from a different window works too.
// Resolve lazily so importing the runtime does not require a document.
let insertBefore: typeof Node.prototype.insertBefore;
let removeElement: typeof Element.prototype.remove;
export function insert(content: Content, parent: Node, ref: Node | null = null) {
  if ("nodeType" in content)
    (insertBefore ??= Node.prototype.insertBefore).call(parent, content, ref);
  else content.mount(parent, ref);
}

export function remove(content: Content) {
  if ("nodeType" in content && content.nodeType === 1)
    (removeElement ??= Element.prototype.remove).call(content);
  else content.remove();
}

export function firstNode(content: Content): Node {
  return "nodeType" in content ? content : content.firstNode();
}

export function lastNode(content: Content): Node {
  return "nodeType" in content ? content : content.lastNode();
}

interface ContentRange {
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

// Shared component calls keep their injection context while their bindings
// register on the nearest root, branch or dedicated component owner.
export type RenderOwner = ComponentNode | Branch;

export function attach(parent: RenderOwner, child: RenderOwner, depth = renderDepth(parent) + 1) {
  child.depth = depth;
  if (parent.boundary) child.boundary = parent.boundary;
  const children = parent.children;
  if (!children) parent.children = child;
  else if (children instanceof Set) children.add(child);
  else parent.children = new Set([children, child]);
}

function detach(parent: RenderOwner | null, owner: RenderOwner) {
  if (parent?.children === owner) {
    parent.children = undefined;
  } else if (parent?.children instanceof Set) {
    parent.children.delete(owner);
    if (!parent.children.size) parent.children = undefined;
  }
}

const enum BranchFlags {
  NEW = 1,
  DISPOSED = 2,
}

export class Branch implements Owner {
  declare readonly shared?: never;
  declare boundary?: LoadingRegion;
  depth = 0;
  // Plain rows need neither child registration nor insertion callbacks.
  declare children?: RenderOwner | Set<RenderOwner>;
  cleanups?: Owner["cleanups"];
  declare pending?: (() => void)[];
  get errorTarget() {
    return this.node ?? undefined;
  }
  // A portal is outside the DOM range removed by its parent.
  declare remote?: Content;
  flags = 0;
  get disposed() {
    return !!(this.flags & BranchFlags.DISPOSED);
  }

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
  // Give refs an insertion boundary so children publish before parents.
  const active = getRenderContext(getOwner());
  const owner = active.shared ? active.capture() : active;
  const publish = () => {
    addCleanup(owner, () => fn(null, el));
    fn(el, null);
  };
  // Standalone compiled templates have no managed insertion phase.
  if (owner.node) onInsertion(owner, publish);
  else publish();
}

export function getRenderContext(owner = readOwner()): RenderOwner {
  // Standalone compiled templates have no parent to retain their effects.
  return owner && ("node" in owner || "shared" in owner)
    ? (owner as RenderOwner)
    : new Branch(null);
}

export function getCurrentOwner(): RenderOwner {
  const context = getRenderContext();
  return context.shared ?? context;
}

// Components can share a lifetime while keeping parent-before-child reads.
export function renderDepth(owner: RenderOwner): number {
  const active = readOwner() as RenderOwner | undefined;
  return active?.shared === owner ? active.depth : owner.depth;
}

export function create<T>(owner: RenderOwner, fn: () => T): T {
  return withOwner(owner, untrack, fn);
}

// Structural changes run before leaf bindings. Boundaries decide
// visibility last, inside out, after every binding has had a chance to suspend.
export const enum EffectKind {
  LEAF = 0,
  STRUCTURAL = 1,
  // Decide visibility after all bindings have had a chance to suspend.
  BOUNDARY = 2,
}

const KIND_DEPTH = 1 << 20;

/**
 * Creates a render effect in the current owner, and runs it. It re-runs (in
 * the effect flush, parents first) when something it read changes. An error
 * is routed to the component hosting it.
 */
export function renderEffect(
  fn: () => void,
  kind: EffectKind = EffectKind.LEAF,
  context = getRenderContext()
) {
  const effect = createOwnedEffect(
    context.shared ?? context,
    fn,
    ComputationFlags.RENDER,
    renderError
  );
  // Nested boundaries settle first, since their fallback may suspend too.
  const depth = context.depth;
  effect.depth =
    kind === EffectKind.BOUNDARY
      ? 3 * KIND_DEPTH - depth
      : depth + (kind === EffectKind.LEAF ? KIND_DEPTH : 0);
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
  if (owner.boundary?.hidden || node?.isDestroyed() || (node?.mounted && !reveal)) {
    return;
  }
  const first = owner.children;
  if (first && !(first instanceof Set)) mountTree(first, reveal);
  // An insertion callback can attach siblings while the first child mounts.
  if (owner.children instanceof Set) {
    for (const child of owner.children) {
      if (child !== first) mountTree(child, reveal);
    }
  }
  if (owner.node?.isDestroyed()) return;
  if (node) node.mounted = true;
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

function disposeChild(child: RenderOwner, errors?: unknown[]) {
  try {
    disposeTree(child);
  } catch (error) {
    (errors ??= []).push(error);
  }
  return errors;
}

/** Release children first, even if an earlier sibling failed to clean up. */
export function disposeTree(owner: RenderOwner) {
  if (owner instanceof Branch && owner.remote) remove(owner.remote);
  const children = owner.children;
  if (owner.pending) owner.pending = undefined;
  let errors: unknown[] | undefined;
  if (children) {
    owner.children = undefined;
    if (children instanceof Set) {
      for (const child of children) errors = disposeChild(child, errors);
    } else errors = disposeChild(children);
  }
  if (owner instanceof Branch) {
    owner.flags |= BranchFlags.DISPOSED;
    detach(owner.parent, owner);
    try {
      runCleanups(owner);
    } catch (error) {
      handleError({ node: owner.node, error });
    }
  } else {
    try {
      owner.finalize((error) => handleError({ node: owner, error }));
    } finally {
      owner.mounted = false;
    }
  }
  if (errors) throw errors.length === 1 ? errors[0] : new AggregateError(errors);
}

/** Mount newly inserted content. A detached host mounts its own children later. */
export function mountBranch(owner: RenderOwner, host = owner.node) {
  if (!host?.mounted || (!owner.pending && !owner.children && owner instanceof Branch)) return;
  if (owner.boundary) owner.boundary.insert(owner);
  else mountTree(owner);
}

// -----------------------------------------------------------------------------
// Static contents
// -----------------------------------------------------------------------------

export function text(value: string): Text {
  return document.createTextNode(value);
}

export class Multi implements ContentRange {
  contents: Content[];

  constructor(contents: Content[]) {
    this.contents = contents;
  }

  mount(parent: Node, ref: Node | null) {
    for (const content of this.contents) {
      insert(content, parent, ref);
    }
  }

  remove() {
    for (const content of this.contents) {
      remove(content);
    }
  }

  firstNode(): Node {
    return firstNode(this.contents[0]);
  }

  lastNode(): Node {
    return lastNode(this.contents[this.contents.length - 1]);
  }
}

export function multi(contents: Content[]): Multi {
  return new Multi(contents);
}

export class HtmlContent implements ContentRange {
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
      insert(content, div, null);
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
export abstract class Region implements ContentRange {
  owner: RenderOwner;
  content: Content = null as any;
  contentOwner: Branch | null = null;
  key: any = NO_KEY;

  constructor(owner = getCurrentOwner()) {
    this.owner = owner;
  }

  /** Runs the render effect of the region (which sets its content). */
  init(fn: () => void, kind = EffectKind.STRUCTURAL) {
    const effect = renderEffect(fn, kind);
    // A suspended or failed first read still needs a position in the DOM.
    this.content ||= text("");
    return effect;
  }

  mount(parent: Node, ref: Node | null) {
    insert(this.content, parent, ref);
  }

  remove() {
    remove(this.content);
  }

  firstNode(): Node {
    return firstNode(this.content);
  }

  lastNode(): Node {
    return lastNode(this.content);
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
      const first = firstNode(previous);
      const parent = first.parentNode;
      if (parent) {
        insert(content, parent, first);
      }
      remove(previous);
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
  private insertions?: RenderOwner[];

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
  insert(branch: RenderOwner) {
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
      const active = firstNode(this.content).ownerDocument?.activeElement;
      if (active instanceof HTMLElement && contains(this.content, active)) this.focused = active;
    }
    const revealing = this.key === true && !loading;
    super.show(loading, content, owner);
    // Children created while detached get their first mount on reveal.
    if (revealing && this.owner.node?.mounted) {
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

  update(value: any, defaultContent?: () => Content) {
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
          (this.content as Text).data = str;
        }
      } else {
        this.text = str;
        this.replace(OUT_TEXT, () => text(str), false);
      }
    }
  }
}

export function out(valueFn: () => any, defaultContent?: () => Content): Content {
  const region = new Out();
  region.init(() => region.update(valueFn(), defaultContent), EffectKind.LEAF);
  return region;
}

/** The clone already has a text node. Only rich output needs a replaceable range. */
export function updateOutput(node: Text, previous: any, value: any, owner?: RenderOwner) {
  // After its first render a plain output keeps the last string.
  if (typeof value === "string" && typeof previous === "string") {
    if (previous !== value) node.data = value;
    return value;
  }
  if (previous instanceof Out) {
    previous.update(value);
    return previous;
  }
  if (value instanceof Markup || value instanceof LazyValue) {
    const region = new Out(owner);
    region.update(value);
    region.mount(node.parentNode!, node);
    node.remove();
    return region;
  }
  const text = toText(value);
  if (text !== previous) node.data = text;
  return text;
}

// -----------------------------------------------------------------------------
// List (t-foreach)
// -----------------------------------------------------------------------------

function prepareList(collection: unknown): [unknown[], unknown[]] | undefined {
  let keys: unknown[];
  let values: unknown[];

  if (Array.isArray(collection)) {
    // Snapshot reactive arrays while tracking, before building any rows.
    const items = snapshotArray(collection);
    return items && [items, items];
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
  return keys.length ? [keys, values] : undefined;
}

// A row's owner doubles as the atom for its loop variable. Extra loop locals
// only need storage when the compiler sees a read.
class Row extends Branch implements Atom {
  content!: Content;
  observers?: Atom["observers"];
  key: any;
  value: any;
  declare entry?: Atom;
  declare index?: Atom<number>;
  declare last?: Atom<boolean>;
}

type KeyFn = (item: any, index?: number, value?: unknown, last?: boolean) => any;
type RowRenderer = (ctx: any) => Content;

function updateRow(row: Row, item: any, entry: any, index: number, n: number) {
  writeAtom(row, item);
  if (row.entry) writeAtom(row.entry, entry);
  if (row.index) writeAtom(row.index, index);
  if (row.last) writeAtom(row.last, index === n - 1);
}

// same flags as ForEachNoFlag in the compiler
const NO_FIRST = 1;
const NO_LAST = 2;
const NO_INDEX = 4;
const NO_VALUE = 8;

const EMPTY_ROWS: readonly Row[] = [];

/**
 * A keyed list. Its render effect reads the collection and the keys only:
 * rows are created once, and their loop variables are reactive, so a kept row
 * only updates what depends on a changed variable.
 */
class List implements ContentRange {
  anchor: Text = document.createTextNode("");
  owner: RenderOwner;
  ctx: any;
  rowKey?: symbol;
  noFlags: number;
  rowFn: RowRenderer;
  rows = EMPTY_ROWS;

  constructor(
    collectionFn: () => any,
    ctx: any,
    elem: string | null,
    keyFn: KeyFn,
    noFlags: number,
    rowFn: RowRenderer,
    dev: boolean
  ) {
    this.owner = getCurrentOwner();
    this.noFlags = noFlags;
    this.rowFn = rowFn;
    let indexName: string, valueName: string, firstName: string, lastName: string;
    let keyCtx: any;
    renderEffect(() => {
      const entries = prepareList(collectionFn());
      if (!entries) {
        if (this.rows.length) untrack(() => this.clear());
        keyCtx = this.ctx = this.rowKey = undefined;
        return;
      }
      // A null loop name means the compiler takes the item and row directly.
      if (elem !== null && !keyCtx) {
        indexName = `${elem}_index`;
        valueName = `${elem}_value`;
        firstName = `${elem}_first`;
        lastName = `${elem}_last`;
        // One set of getters per list. Nested loops inherit the outer getters,
        // so each list needs its own symbol to find the corresponding row.
        const key = Symbol();
        this.rowKey = key;
        this.ctx = Object.create(ctx);
        const local = (name: string, get: (row: Row) => any) => {
          Object.defineProperty(this.ctx, name, {
            enumerable: true,
            get() {
              return get(this[key]);
            },
          });
        };
        local(elem, (row) => readAtom(row));
        if (!(noFlags & NO_VALUE)) local(valueName, (row) => readAtom(row.entry!));
        if (!(noFlags & NO_INDEX)) local(indexName, (row) => readAtom(row.index!));
        if (!(noFlags & NO_FIRST)) local(firstName, (row) => readAtom(row.index!) === 0);
        if (!(noFlags & NO_LAST)) local(lastName, (row) => readAtom(row.last!));

        // A key can shadow a getter of an outer row with the same loop name.
        keyCtx = Object.create(ctx);
        for (const name of [elem, indexName, valueName, firstName, lastName]) {
          Object.defineProperty(keyCtx, name, { value: undefined, writable: true });
        }
      }
      const [keys, values] = entries;
      const n = keys.length;
      const rowKeys = new Array(n);
      const seen = dev ? new Set<string>() : null;
      for (let i = 0; i < n; i++) {
        if (keyCtx) {
          keyCtx[elem!] = keys[i];
          if (!(noFlags & NO_INDEX)) keyCtx[indexName] = i;
          if (!(noFlags & NO_VALUE)) keyCtx[valueName] = values[i];
          if (!(noFlags & NO_FIRST)) keyCtx[firstName] = i === 0;
          if (!(noFlags & NO_LAST)) keyCtx[lastName] = i === n - 1;
          rowKeys[i] = keyFn(keyCtx);
        } else rowKeys[i] = keyFn(keys[i], i, values[i], i === n - 1);
        if (seen) {
          const key = String(rowKeys[i]);
          if (seen.has(key)) throw new OwlError(`Got duplicate key in t-foreach: ${key}`);
          seen.add(key);
        }
      }
      untrack(() => this.update(keys, values, rowKeys));
    }, EffectKind.STRUCTURAL);
  }

  createRow(key: any, item: any, value: any, index: number, n: number): Row {
    const row = new Row(this.owner);
    row.key = key;
    row.value = item;
    const flags = this.noFlags;
    if (!(flags & NO_VALUE)) row.entry = createAtom(value);
    if ((flags & (NO_INDEX | NO_FIRST)) !== (NO_INDEX | NO_FIRST)) row.index = createAtom(index);
    if (!(flags & NO_LAST)) row.last = createAtom(index === n - 1);
    let ctx: any = row;
    if (this.rowKey) {
      ctx = Object.create(this.ctx);
      ctx[this.rowKey] = row;
    }
    // The entire reconciliation already runs untracked.
    row.content = withOwner(row, this.rowFn, ctx);
    return row;
  }

  clear() {
    const parent = this.anchor.parentNode;
    const rows = this.rows;
    const n = rows.length;
    if (parent && this.isAlone(parent)) {
      parent.textContent = "";
      parent.appendChild(this.anchor);
    } else {
      for (let i = 0; i < n; i++) remove(rows[i].content);
    }
    for (let i = 0; i < n; i++) disposeTree(rows[i]);
    this.rows = EMPTY_ROWS;
  }

  update(keys: any[], values: any[], rowKeys: any[]) {
    const n = rowKeys.length;
    const previous = this.rows;
    const direct = this.noFlags === (NO_FIRST | NO_LAST | NO_INDEX | NO_VALUE);
    let start = 0;
    while (start < n && start < previous.length && rowKeys[start] === previous[start].key) start++;
    if (start === n && n === previous.length) {
      if (direct) {
        for (let i = 0; i < n; i++) writeAtom(previous[i], keys[i]);
      } else {
        for (let i = 0; i < n; i++) updateRow(previous[i], keys[i], values[i], i, n);
      }
      return;
    }
    const rows = new Array<Row>(n);
    const parent = this.anchor.parentNode;
    if (!previous.length) {
      // Insert the entire range before publishing refs.
      for (let i = 0; i < n; i++) {
        rows[i] = this.createRow(rowKeys[i], keys[i], values[i], i, n);
      }
      this.rows = rows;
      if (parent) {
        const anchor = this.anchor;
        for (let i = 0; i < n; i++) insert(rows[i].content, parent, anchor);
        const host = this.owner.node;
        for (let i = 0; i < n; i++) {
          const row = rows[i];
          if (row.pending || row.children) mountBranch(row, host);
        }
      }
      return;
    }

    // Keep the common ends. A deletion indexes only removed rows. A
    // distant swap indexes only the two displaced rows.
    for (let i = 0; i < start; i++) rows[i] = previous[i];
    let end = n;
    let oldEnd = previous.length;
    while (end > start && oldEnd > start && rowKeys[end - 1] === previous[oldEnd - 1].key) {
      rows[--end] = previous[--oldEnd];
    }
    let unmatched: Map<any, Row> | undefined;
    for (let i = start; i < oldEnd; i++) {
      const row = previous[i];
      if (i < end && row.key === rowKeys[i]) rows[i] = row;
      else (unmatched ??= new Map()).set(row.key, row);
    }
    for (let i = start; i < end; i++) {
      if (rows[i]) continue;
      const key = rowKeys[i];
      const row = unmatched?.get(key);
      if (row) {
        unmatched!.delete(key);
        rows[i] = row;
      } else {
        const created = this.createRow(key, keys[i], values[i], i, n);
        created.flags |= BranchFlags.NEW;
        rows[i] = created;
      }
    }
    for (let i = 0; i < n; i++) {
      const row = rows[i];
      if (row.flags & BranchFlags.NEW) continue;
      if (direct) writeAtom(row, keys[i]);
      else updateRow(row, keys[i], values[i], i, n);
    }
    if (unmatched) {
      for (const row of unmatched.values()) remove(row.content);
      for (const row of unmatched.values()) disposeTree(row);
    }
    this.rows = rows;

    if (parent) {
      // Rows at unchanged indices are already in relative order. Leave them
      // in place even if a row that still needs to move separates them.
      let next: Node = end < n ? firstNode(rows[end].content) : this.anchor;
      for (let i = end - 1; i >= start; i--) {
        const row = rows[i];
        if (
          row !== previous[i] &&
          (row.flags & BranchFlags.NEW || lastNode(row.content).nextSibling !== next)
        ) {
          insert(row.content, parent, next);
        }
        next = firstNode(row.content);
      }
    }
    for (let i = start; i < end; i++) {
      const row = rows[i];
      if (row.flags & BranchFlags.NEW) {
        row.flags &= ~BranchFlags.NEW;
        if (parent) {
          mountBranch(row, this.owner.node);
        }
      }
    }
  }

  /** whether the (current) rows and the anchor are all that `parent` contains */
  isAlone(parent: Node): boolean {
    return parent.lastChild === this.anchor && parent.firstChild === this.firstNode();
  }

  mount(parent: Node, ref: Node | null) {
    const rows = this.rows;
    for (let i = 0; i < rows.length; i++) insert(rows[i].content, parent, ref);
    parent.insertBefore(this.anchor, ref);
  }

  remove() {
    const rows = this.rows;
    for (let i = 0; i < rows.length; i++) remove(rows[i].content);
    this.anchor.remove();
  }

  firstNode(): Node {
    return this.rows.length ? firstNode(this.rows[0].content) : this.anchor;
  }

  lastNode(): Node {
    return this.anchor;
  }
}

export function list(
  collectionFn: () => any,
  ctx: any,
  elem: string | null,
  keyFn: KeyFn,
  noFlags: number,
  rowFn: RowRenderer,
  dev: boolean
): Content {
  return new List(collectionFn, ctx, elem, keyFn, noFlags, rowFn, dev);
}

// -----------------------------------------------------------------------------
// Event catcher (t-on on a component or a slot)
// -----------------------------------------------------------------------------

function contains(content: Content, target: Node) {
  const last = lastNode(content);
  let current: Node | null = firstNode(content);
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
class Catcher implements ContentRange {
  child: Content;
  handlers: { [event: string]: any[] };
  parentEl: Node | null = null;

  constructor(child: Content, handlers: { [event: string]: any[] }) {
    this.child = child;
    this.handlers = handlers;
    for (const event in handlers) {
      const data = handlers[event];
      // data = [...modifiers, fn, input, host]
      let idx = 0;
      while (typeof data[idx] === "string") idx++;
      if (!Object.hasOwn(data, idx)) continue;
      const fn = data[idx];
      data[idx] = (ctx: any, ev: Event) => {
        if (contains(child, ev.target as Node)) return fn(ctx, ev);
      };
    }
  }

  mount(parent: Node, ref: Node | null) {
    insert(this.child, parent, ref);
    if (parent !== this.parentEl) {
      this.parentEl = parent;
      for (const event in this.handlers) {
        createEventHandler(event).setup.call(parent as HTMLElement, this.handlers[event]);
      }
    }
  }

  remove() {
    remove(this.child);
  }

  firstNode(): Node {
    return firstNode(this.child);
  }

  lastNode(): Node {
    return lastNode(this.child);
  }
}

export function catcher(child: Content, handlers: { [event: string]: any[] }): Content {
  return new Catcher(child, handlers);
}
