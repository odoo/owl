import {
  ComputationAtom,
  ComputationFlags,
  createComputation,
  flushRenderEffects,
  getCurrentComputation,
  invalidateComputation,
  isSuspension,
  OwlError,
  disposeComputation,
  setComputation,
  signal,
  Signal,
  STATUS,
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
// Everything created while instantiating a content belongs to an Owner: render
// effects, components, cleanups (refs) and nested owners. Disposing an owner
// disposes all of it. Owners have a depth, which orders the flush of render
// effects: a region runs before what it contains, so a child never updates
// from a state its parent is about to discard.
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
// Transitions
// -----------------------------------------------------------------------------
//
// As with the vdom runtime, new content is inserted in the dom only once the
// onWillStart hooks of all the components it contains are resolved, and an
// update waits for the async onWillUpdateProps of the components it updates.
// Until then, the dom of the components involved does not change.
//
// A transition counts what it waits for: the components created in it waiting
// for onWillStart (such a component renders its content in the same
// transition once its hooks resolve, so its own children are waited for too),
// and the components waiting for onWillUpdateProps. When the count drops to
// zero, the transition commits: the regions and lists holding new content for
// it insert it, and the render effects it deferred run.
//
// - The initial mount of a root is a transition, committed when the root is
//   inserted in its target.
// - A region (or list) builds a new content in a transition. If nothing waits,
//   it inserts it right away. Otherwise it holds it, and its component waits
//   for the transition (`pendingTransition`): its other regions changing in
//   the meantime join it, so that all its new content appears at once.
// - A region whose own content is not inserted yet (it was created in a
//   transition that did not commit) does not hold anything: it replaces its
//   content right away, in the transition it was created in.
// - While a component waits for a transition, its dom does not change: its
//   render effects are deferred until the commit, except the ones of its
//   regions and lists (which decide what to hold) and the ones computing the
//   props of its children (which get their new props, and wait for the
//   transition too). The render effects of a content to remove at the commit
//   are all deferred (they are disposed with it), and so are the ones of its
//   descendants that do not wait for the transition (as the vdom runtime
//   delayed a rendering while an ancestor was rendering).
// - At the commit, the whole update is applied before the new components are
//   mounted.
// - A transition started in a component whose props were updated in the
//   current flush is the one of the component that updated them (and so on):
//   the components in between wait for it too, so that an update appears at
//   once, as with the vdom runtime.
// - Two transitions that a component would wait for are merged.
// -----------------------------------------------------------------------------

interface Holder {
  /** Inserts the content held for the transition. */
  commit(): void;
}

export class Transition {
  // what this transition waits for
  count = 0;
  // whether the content created in this transition is in the dom
  committed = false;
  // the component that waits for this transition, and the other ones (see
  // join)
  host: ComponentNode | null;
  joined: ComponentNode[] | null = null;
  holders: Set<Holder> | null = null;
  // render effects deferred until the commit
  deferred: ComputationAtom[] | null = null;
  callbacks: (() => void)[] | null = null;
  // the transition this one was merged into (which does its work), and the
  // ones merged into this one
  target: Transition | null = null;
  merged: Transition[] | null = null;

  constructor(host: ComponentNode | null = null) {
    this.host = host;
  }

  /** The transition doing the work of this one: itself, unless merged. */
  resolve(): Transition {
    let transition: Transition = this;
    while (transition.target) {
      transition = transition.target;
    }
    return transition;
  }

  add() {
    this.resolve().count++;
  }

  decrement() {
    const transition = this.resolve();
    if (--transition.count === 0) {
      if (transition.host || transition.holders) {
        transition.commit();
      }
      const callbacks = transition.callbacks;
      if (callbacks) {
        transition.callbacks = null;
        for (const cb of callbacks) {
          cb();
        }
      }
    }
  }

  /** Calls `cb` once nothing waits anymore (right away if nothing waits). */
  onReady(cb: () => void) {
    if (this.count) {
      (this.callbacks ||= []).push(cb);
    } else {
      cb();
    }
  }

  /** `holder`, a region or list of `node`, holds content for this transition. */
  hold(holder: Holder, node: ComponentNode | null) {
    const transition = this.resolve();
    (transition.holders ||= new Set()).add(holder);
    if (node) {
      transition.waitFrom(node);
    }
  }

  /**
   * `node` waits for this transition, and so do the components that updated
   * its props in the current flush (and so on, up to the host).
   */
  waitFrom(node: ComponentNode) {
    for (let n: ComponentNode | null = node; n; n = n.parent) {
      this.join(n);
      if (n === this.host || !updatedInFlush || !updatedInFlush.has(n)) {
        break;
      }
    }
  }

  /** The dom of `node` waits for this transition. */
  join(node: ComponentNode) {
    const transition = this.resolve();
    const other = node.pendingTransition && node.pendingTransition.resolve();
    if (other === transition) {
      return;
    }
    if (other) {
      transition.merge(other);
    } else {
      node.pendingTransition = transition;
      waitingNodes++;
      (transition.joined ||= []).push(node);
    }
  }

  /** `other` becomes part of this transition. */
  merge(other: Transition) {
    other.target = this;
    this.count += other.count;
    other.count = 0;
    if (other.holders) {
      for (const holder of other.holders) {
        (this.holders ||= new Set()).add(holder);
      }
    }
    const nodes = other.joined ? other.joined.slice() : [];
    if (other.host) {
      nodes.push(other.host);
    }
    for (const node of nodes) {
      if (node.pendingTransition && node.pendingTransition.resolve() === this) {
        node.pendingTransition = this;
        (this.joined ||= []).push(node);
      }
    }
    if (other.deferred) {
      this.deferred = (this.deferred || []).concat(other.deferred);
    }
    (this.merged ||= []).push(other);
    if (other.merged) {
      this.merged.push(...other.merged);
    }
    other.holders = other.joined = other.deferred = other.merged = null;
  }

  commit() {
    this.committed = true;
    if (this.merged) {
      for (const transition of this.merged) {
        transition.committed = true;
      }
    }
    const nodes = this.joined || [];
    if (this.host) {
      nodes.push(this.host);
    }
    this.joined = null;
    for (const node of nodes) {
      if (node.pendingTransition && node.pendingTransition.resolve() === this) {
        node.pendingTransition = null;
        waitingNodes--;
      }
    }
    // the whole update is applied (new contents inserted, deferred render
    // effects and the ones they cause run), then the new components are mounted
    const previousBatch = mountBatch;
    const batch: Owner[] = (mountBatch = []);
    try {
      const holders = this.holders;
      if (holders) {
        this.holders = null;
        for (const holder of holders) {
          holder.commit();
        }
      }
      const deferred = this.deferred;
      if (deferred) {
        this.deferred = null;
        for (const effect of deferred) {
          // the ones of a removed content are disposed
          if (!(effect.flags & ComputationFlags.DISPOSED)) {
            invalidateComputation(effect);
          }
        }
      }
      flushRenderEffects();
    } finally {
      mountBatch = previousBatch;
    }
    for (const owner of batch) {
      if (!owner.disposed) {
        mountOwner(owner);
      }
    }
  }
}

// owners whose content was inserted during a commit, mounted at its end
let mountBatch: Owner[] | null = null;

// components whose props were updated in the current flush
let updatedInFlush: Set<ComponentNode> | null = null;

export function markPropsUpdated(node: ComponentNode) {
  if (!updatedInFlush) {
    updatedInFlush = new Set();
    // after the flush
    Promise.resolve().then(() => (updatedInFlush = null));
  }
  updatedInFlush.add(node);
}

/**
 * The component an update of `node` belongs to: `node`, or if its props were
 * updated in the current flush, the component that updated them (and so on),
 * unless one of them already waits for a transition.
 */
function updateRoot(node: ComponentNode): ComponentNode {
  while (!node.pendingTransition && node.parent && updatedInFlush && updatedInFlush.has(node)) {
    node = node.parent;
  }
  return node;
}

/**
 * The transition an update of `node` waits for (created if needed), see
 * updateRoot.
 */
export function transitionForUpdate(node: ComponentNode): Transition {
  const root = updateRoot(node);
  if (root.pendingTransition) {
    return root.pendingTransition.resolve();
  }
  waitingNodes++;
  return (root.pendingTransition = new Transition(root));
}

// number of components waiting for a transition
let waitingNodes = 0;

/**
 * The transition for which a render effect of `kind`, created in `owner`, is
 * deferred (null if it can run):
 * - if its component waits for a transition, its LEAF effects, and all the
 *   effects of a content to remove;
 * - otherwise, if an ancestor waits for a transition, all its effects (as the
 *   vdom runtime delayed a rendering while an ancestor was rendering).
 */
function deferringTransition(owner: Owner, kind: EffectKind): Transition | null {
  const node = owner.node;
  if (!node || !isCommitted(owner)) {
    return null;
  }
  const pending = node.pendingTransition;
  if (pending) {
    return kind === EffectKind.LEAF || isDoomed(owner) ? pending.resolve() : null;
  }
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.pendingTransition) {
      return parent.pendingTransition.resolve();
    }
  }
  return null;
}

/** Whether the content of `owner` is in the dom (or not held by anything). */
export function isCommitted(owner: Owner): boolean {
  const transition = owner.transition;
  return !transition || transition.committed;
}

/**
 * Marks the content of `owner` as to be removed when the transition commits:
 * the components in it waiting for onWillUpdateProps no longer delay anything.
 */
function doom(owner: Owner) {
  owner.doomed = true;
  releaseWaits(owner);
}

function releaseWaits(owner: Owner) {
  for (const component of owner.components) {
    component.propsWait?.();
    if (component.owner) {
      releaseWaits(component.owner);
    }
  }
  if (owner.children) {
    for (const child of owner.children) {
      releaseWaits(child);
    }
  }
}

/** Whether the content of `owner` is in a content to remove (in its component). */
function isDoomed(owner: Owner | null): boolean {
  for (; owner; owner = owner.parent) {
    if (owner.doomed) {
      return true;
    }
  }
  return false;
}

// the transition in which contents are being created
let currentTransition: Transition | null = null;

export function getCurrentTransition(): Transition | null {
  return currentTransition;
}

/** Runs `fn` with `transition` as the current transition. */
export function inTransition<T>(transition: Transition | null, fn: () => T): T {
  const previous = currentTransition;
  currentTransition = transition;
  try {
    return fn();
  } finally {
    currentTransition = previous;
  }
}

/**
 * Starts replacing the content of a holder (a region or a list, created in
 * `owner`). Returns the transition in which to build the new content, and
 * whether to insert it right away: when the holder's own content is not in the
 * dom yet. Otherwise, the transition cannot commit until `canInsertNow` or
 * `transition.decrement()` is called (so that the holder can drop the content
 * it held before building the new one).
 */
function beginReplace(owner: Owner): [Transition | null, boolean] {
  const outer = owner.transition;
  if (outer && !outer.committed) {
    return [outer, true];
  }
  const host = owner.node;
  let transition: Transition;
  if (host) {
    const root = updateRoot(host);
    transition = root.pendingTransition ? root.pendingTransition.resolve() : new Transition(root);
  } else {
    transition = new Transition();
  }
  transition.count++;
  return [transition, false];
}

/**
 * Whether the content just built in `transition` (see beginReplace) can be
 * inserted right away: nothing waits, and its host holds nothing else.
 */
function canInsertNow(transition: Transition): boolean {
  const host = transition.host;
  if (transition.count === 1 && !(host && host.pendingTransition === transition)) {
    transition.count = 0;
    transition.committed = true;
    return true;
  }
  return false;
}

// -----------------------------------------------------------------------------
// Owner
// -----------------------------------------------------------------------------

export class Owner {
  // the component hosting what this owner owns (null for some test helpers)
  node: ComponentNode;
  parent: Owner | null;
  boundary?: LoadingRegion;
  depth: number;
  effects: ComputationAtom[] = [];
  // components created directly in this owner
  components: ComponentNode[] = [];
  children: Set<Owner> | null = null;
  cleanups: (() => void)[] | null = null;
  disposed = false;
  // the transition in which this owner was created
  transition: Transition | null = currentTransition;
  // whether its content is to be removed when a transition commits
  doomed = false;

  /**
   * `register` is false for the owner of a component's content: it gets its
   * depth from the owner where the component was created, but it is not one of
   * its children (the component, listed in `components`, manages it).
   */
  constructor(node: ComponentNode, parent: Owner | null, register = true) {
    this.node = node;
    this.parent = register ? parent : null;
    this.boundary = parent?.boundary;
    this.depth = parent ? parent.depth + 1 : 0;
    if (parent && register) {
      (parent.children ||= new Set()).add(this);
    }
  }

  /** Calls the willUnmount hooks of the mounted components (parents first). */
  unmount() {
    for (const component of this.components) {
      component.unmount();
    }
    if (this.children) {
      for (const child of this.children) {
        child.unmount();
      }
    }
  }

  dispose() {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    if (this.children) {
      for (const child of this.children) {
        child.dispose();
      }
      this.children = null;
    }
    for (const component of this.components) {
      component.dispose();
    }
    for (const effect of this.effects) {
      // executed and disposed: a queued run is skipped
      disposeComputation(effect);
      this.boundary?.release(effect);
      effect.flags = ComputationFlags.DISPOSED;
    }
    if (this.cleanups) {
      for (const cleanup of this.cleanups) {
        cleanup();
      }
    }
    if (this.parent && !this.parent.disposed) {
      this.parent.children!.delete(this);
    }
  }
}

let currentOwner: Owner | null = null;
// used when a template is instantiated outside of any owner (never disposed)
let detachedOwner: Owner | null = null;

export function getCurrentOwner(): Owner {
  return currentOwner || (detachedOwner ||= new Owner(null as any, null));
}

/**
 * Runs `fn` with `owner` as the current owner, without tracking: what `fn`
 * reads does not subscribe the computation currently running (e.g. a region
 * creating a branch from its render effect).
 */
export function create<T>(owner: Owner, fn: () => T): T {
  const previousOwner = currentOwner;
  const previousComputation = getCurrentComputation();
  currentOwner = owner;
  setComputation(undefined);
  try {
    return fn();
  } finally {
    currentOwner = previousOwner;
    setComputation(previousComputation);
  }
}

function untracked<T>(fn: () => T): T {
  const previousComputation = getCurrentComputation();
  setComputation(undefined);
  try {
    return fn();
  } finally {
    setComputation(previousComputation);
  }
}

/** Registers a function to call when the current owner is disposed. */
export function addCleanup(fn: () => void) {
  (getCurrentOwner().cleanups ||= []).push(fn);
}

/**
 * The kinds of render effects:
 * - LEAF: updates the dom of a block (or a text). Deferred while the component
 *   holds new content (see Transitions).
 * - STRUCTURAL: the effect of a region or a list, which decides which contents
 *   exist (and holds new ones). Runs before the other kinds in a flush, so
 *   that they know whether the component holds new content.
 * - PROPS: computes the props of a child component (whose updateProps waits
 *   for the transition of its parent). Runs before the LEAF ones, as an async
 *   onWillUpdateProps starts a transition.
 * These run parents first. BOUNDARY effects decide visibility last, inside out.
 */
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
  let created = false;
  const effect = createComputation(() => {
    if (created && waitingNodes) {
      const transition = deferringTransition(owner, kind);
      if (transition) {
        (transition.deferred ||= []).push(effect);
        return;
      }
    }
    try {
      fn();
    } catch (error) {
      if (isSuspension(error)) {
        if (owner.boundary) {
          owner.boundary.wait(effect);
          return;
        }
        error = new OwlError("This template has no loading boundary for a pending computed");
      }
      handleError({ node: owner.node, error });
    }
    owner.boundary?.release(effect);
  }, ComputationFlags.RENDER | ComputationFlags.STALE);
  // Nested boundaries settle first, since their fallback may suspend too.
  effect.depth =
    kind === EffectKind.BOUNDARY ? 4 * KIND_DEPTH - owner.depth : owner.depth + kindDepth[kind];
  owner.effects.push(effect);
  updateComputation(effect);
  created = true;
}

// -----------------------------------------------------------------------------
// Mounting
// -----------------------------------------------------------------------------

/**
 * Marks a rendered component tree as mounted, in reverse creation order (so
 * children before their parent, and the last sibling first).
 */
export function mountTree(node: ComponentNode, reveal = false) {
  if (
    node.status === STATUS.DESTROYED ||
    (node.status === STATUS.MOUNTED && !reveal) ||
    node.pending ||
    node.owner.boundary?.hidden
  ) {
    return;
  }
  if (node.children.size) {
    const children = [...node.children];
    for (let i = children.length - 1; i >= 0; i--) {
      mountTree(children[i], reveal);
    }
  }
  if (node.status !== STATUS.NEW) return;
  node.status = STATUS.MOUNTED;
  for (const cb of node.mounted) {
    try {
      cb();
    } catch (error) {
      handleError({ node, error });
    }
  }
}

function mountOwnerComponents(owner: Owner) {
  if (owner.children) {
    const children = [...owner.children];
    for (let i = children.length - 1; i >= 0; i--) {
      mountOwnerComponents(children[i]);
    }
  }
  const components = owner.components;
  for (let i = components.length - 1; i >= 0; i--) {
    mountTree(components[i]);
  }
}

/**
 * Called once the content of `owner` is inserted in its parent: its components
 * are mounted if their host is, and if that content is in the dom (it is not
 * if it belongs to a transition that did not commit, which mounts it later).
 * Otherwise, the host mounts them when it is mounted itself.
 */
export function mountOwner(owner: Owner) {
  if (mountBatch) {
    mountBatch.push(owner);
    return;
  }
  if (owner.node && owner.node.status === STATUS.MOUNTED && isCommitted(owner)) {
    mountOwnerComponents(owner);
  }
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
    const owner = new Owner(currentOwner?.node as ComponentNode, null);
    const content = create(owner, this.fn);
    const div = document.createElement("div");
    content.mount(div, null);
    owner.dispose();
    return div.innerHTML;
  }
}

// -----------------------------------------------------------------------------
// Regions
// -----------------------------------------------------------------------------

const NO_KEY = {};

interface PendingContent {
  key: any;
  content: Content;
  owner: Owner | null;
}

/**
 * A region holds one sub-content (an empty text when there is nothing to
 * show), owned by a dedicated owner so that it can be disposed independently.
 * It has no anchor: a new sub-content is inserted before the current one.
 *
 * Each sub-content has a key, which identifies what it shows. A new
 * sub-content may have to wait for a transition (see Transitions above): it is
 * then `pending`, and the current one stays in place until it commits.
 */
abstract class Region implements Content, Holder {
  owner: Owner;
  content: Content = null as any;
  contentOwner: Owner | null = null;
  // key of the content shown
  shownKey: any = NO_KEY;
  // key of the content to show: the pending one if any, or the shown one
  key: any = NO_KEY;
  pending: PendingContent | null = null;

  constructor() {
    this.owner = getCurrentOwner();
  }

  /** Runs the render effect of the region (which sets its content). */
  init(fn: () => void, kind = EffectKind.STRUCTURAL) {
    renderEffect(fn, kind);
    // the first run failed (and the error was handled): show nothing
    this.content ||= new TextContent("");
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

  /**
   * Shows the sub-content `build` creates for `key` (in a new owner, unless
   * `withOwner` is false: for a content that owns nothing). The new content is
   * created first, then inserted in place of the current one, right away or
   * when its transition commits.
   */
  replace(key: any, build: (() => Content) | null, withOwner = true) {
    this.key = key;
    untracked(() => {
      if (this.content && key === this.shownKey) {
        // back to the content shown: the pending one is dropped
        if (this.contentOwner) {
          this.contentOwner.doomed = false;
        }
        this.dropPending();
        return;
      }
      let transition: Transition | null;
      let now: boolean;
      if (this.content) {
        [transition, now] = beginReplace(this.owner);
        this.dropPending();
      } else {
        // first content: it is part of the content being created
        transition = this.owner.transition;
        now = true;
      }
      let owner: Owner | null = null;
      let content: Content;
      try {
        if (!build) {
          content = new TextContent("");
        } else if (withOwner) {
          content = inTransition(transition, () => {
            owner = new Owner(this.owner.node, this.owner);
            return create(owner, build);
          });
        } else {
          content = build();
        }
      } catch (error) {
        if (!now) {
          transition!.decrement();
        }
        throw error;
      }
      if (now || canInsertNow(transition!)) {
        this.show(key, content, owner);
      } else {
        this.pending = { key, content, owner };
        if (this.contentOwner) {
          doom(this.contentOwner);
        }
        transition!.hold(this, this.owner.node);
        transition!.decrement();
      }
    });
  }

  dropPending() {
    const pending = this.pending;
    if (pending) {
      this.pending = null;
      pending.owner?.dispose();
    }
  }

  commit() {
    const pending = this.pending;
    if (pending && !this.owner.disposed) {
      this.pending = null;
      this.show(pending.key, pending.content, pending.owner);
    }
  }

  /** Replaces the current sub-content by `content`. */
  show(key: any, content: Content, owner: Owner | null) {
    const previous = this.content;
    const previousOwner = this.contentOwner;
    this.shownKey = key;
    this.content = content;
    this.contentOwner = owner;
    if (previous) {
      const first = previous.firstNode();
      const parent = first.parentNode;
      previousOwner?.unmount();
      if (parent) {
        content.mount(parent, first);
      }
      previous.remove();
      previousOwner?.dispose();
      if (parent && owner) {
        mountOwner(owner);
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

  constructor(build: () => Content, fallback: () => Content) {
    super();
    const owner = new Owner(this.owner.node, this.owner);
    owner.boundary = this;
    const body = create(owner, build);
    this.init(() => {
      const loading = this.loading();
      if (loading !== this.key) {
        this.replace(loading, loading ? fallback : () => body, loading);
      }
    }, EffectKind.BOUNDARY);
  }

  get hidden(): boolean {
    return this.shownKey === true || this.readers > 0 || !!this.owner.boundary?.hidden;
  }

  // A portal lives outside the default slot's DOM range. Its render effect
  // follows the same visibility decision, including any enclosing boundaries.
  isLoading(): boolean {
    return this.loading() || !!this.owner.boundary?.isLoading();
  }

  wait(effect: ComputationAtom) {
    // The same binding can retry and suspend on another dependency.
    if (effect.flags & ComputationFlags.BLOCKED) return;
    effect.flags |= ComputationFlags.BLOCKED;
    if (++this.readers === 1) this.loading.set(true);
  }

  release(effect: ComputationAtom) {
    if (!(effect.flags & ComputationFlags.BLOCKED)) return;
    effect.flags &= ~ComputationFlags.BLOCKED;
    if (--this.readers === 0) this.loading.set(false);
  }

  show(loading: boolean, content: Content, owner: Owner | null) {
    if (loading && this.content) {
      const active = this.content.firstNode().ownerDocument?.activeElement;
      if (active instanceof HTMLElement && contains(this.content, active)) this.focused = active;
    }
    super.show(loading, content, owner);
    // Children created while detached get their first mount on reveal.
    if (!loading && this.owner.node.status === STATUS.MOUNTED) {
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
          // a text is shown or pending: it is updated in place
          if (this.text !== str) {
            this.text = str;
            ((this.pending || this).content as TextContent).node.data = str;
          }
        } else if (this.shownKey === OUT_TEXT) {
          // back to the text shown
          this.replace(OUT_TEXT, null);
          if (this.text !== str) {
            this.text = str;
            (this.content as TextContent).node.data = str;
          }
        } else {
          this.text = str;
          this.replace(OUT_TEXT, () => new TextContent(str), false);
        }
      }
      // mostly updates a text, which a transition defers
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
  key: any;
  owner: Owner;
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

/** The rows a list shows (or will show, once its transition commits). */
interface ListState {
  rows: Row[];
  map: Map<any, Row>;
  keys: any[];
  values: any[];
}

/**
 * A keyed list. Its render effect reads the collection and the keys only:
 * rows are created once, and their loop variables are signals, so a kept row
 * only updates what depends on a changed variable.
 *
 * When new rows wait for a transition, the whole update is held (kept rows
 * get their new values when it commits).
 */
class List implements Content, Holder {
  anchor: Text = document.createTextNode("");
  owner: Owner;
  ctx: any;
  elem: string;
  noFlags: number;
  rowFn: (ctx: any) => Content;
  rows: Row[] = [];
  map: Map<any, Row> = new Map();
  pending: ListState | null = null;
  initialized = false;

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
      untracked(() => this.update(keys, values, rowKeys));
    }, EffectKind.STRUCTURAL);
    this.initialized = true;
  }

  createRow(item: any, value: any, index: number, n: number, key: any): Row {
    const owner = new Owner(this.owner.node, this.owner);
    const noFlags = this.noFlags;
    const row: Row = {
      key,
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
    let transition: Transition | null;
    let now: boolean;
    if (this.initialized) {
      [transition, now] = beginReplace(this.owner);
    } else {
      // first rows: they are part of the content being created
      transition = this.owner.transition;
      now = true;
    }
    const shown = this.map;
    const previous = this.pending;
    const map = new Map();
    const rows: Row[] = new Array(n);
    for (let i = 0; i < n; i++) {
      const key = rowKeys[i];
      const row = shown.get(key) || (previous && previous.map.get(key));
      if (row) {
        map.set(key, row);
        rows[i] = row;
      }
    }
    if (previous) {
      // rows created for the previous held update, and no longer needed
      this.pending = null;
      for (const row of previous.rows) {
        if (row.isNew && map.get(row.key) !== row) {
          row.owner.dispose();
        }
      }
    }
    try {
      inTransition(transition, () => {
        for (let i = 0; i < n; i++) {
          let row = rows[i];
          if (!row) {
            const key = rowKeys[i];
            row = this.createRow(keys[i], values[i], i, n, key);
            map.set(key, row);
            rows[i] = row;
          } else if (row.isNew) {
            // created for a held update: not in the dom, updated right away
            setRow(row, keys[i], values[i], i, n);
          }
        }
      });
    } catch (error) {
      if (!now) {
        transition!.decrement();
      }
      throw error;
    }
    const state: ListState = { rows, map, keys, values };
    if (now || canInsertNow(transition!)) {
      this.show(state);
    } else {
      this.pending = state;
      for (const [key, row] of shown) {
        if (map.get(key) === row) {
          row.owner.doomed = false;
        } else {
          doom(row.owner);
        }
      }
      transition!.hold(this, this.owner.node);
      transition!.decrement();
    }
  }

  commit() {
    const pending = this.pending;
    if (pending && !this.owner.disposed) {
      this.pending = null;
      this.show(pending);
    }
  }

  show(state: ListState) {
    const { rows, map, keys, values } = state;
    const n = rows.length;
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
      for (const row of removed) {
        row.owner.unmount();
      }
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
        row.owner.dispose();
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
          mountOwner(row.owner);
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
