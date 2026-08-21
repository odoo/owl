import {
  ComputationFlags,
  getCurrentComputation,
  OwlError,
  removeSources,
  setComputation,
  STATUS,
} from "@odoo/owl-core";
import { BDom, mount, type MountTarget } from "@odoo/owl-blockdom";
import type { ComponentNode } from "../component_node";
import { fibersInError, handleError } from "./error_handling";

// Bit 0 of Fiber.renderState: whether the fiber's result was applied to the
// DOM (the other bits hold the recycle count, see the renderState declaration).
export const APPLIED_TO_DOM = 1;

export function makeChildFiber(node: ComponentNode, parent: Fiber): Fiber {
  let current = node.fiber;
  if (current) {
    cancelFibers(current.children);
    current.root = null;
  }
  return new Fiber(node, parent);
}

export function makeRootFiber(node: ComponentNode): Fiber {
  let current = node.fiber;
  if (current) {
    let root = current.root!;
    // This fiber is being re-rendered before it was ever committed to the DOM.
    // Within a single task, this only climbs without bound in a render loop
    // (#1968); the scheduler resets the count at the next task if the render
    // is then only waiting to be committed (#2062).
    // The count is per fiber, NOT on the root: under a long-lived uncommitted
    // root, many sibling subtrees may legitimately re-render once each, and a
    // shared counter would add those up and flag a loop where there is none.
    current.renderState += 2; // bump the recycle count held in bits 1+
    node.app.scheduler.trackRecycle(current);
    // lock root fiber because canceling children fibers may destroy components,
    // which means any arbitrary code can be run in onWillDestroy, which may
    // trigger new renderings
    root.locked = true;
    root.setCounter(root.counter + 1 - cancelFibers(current.children));
    root.locked = false;
    current.children = [];
    current.childrenMap = {};
    current.reachedComputedKeys = null;
    current.bdom = null;
    if (fibersInError.has(current)) {
      fibersInError.delete(current);
      fibersInError.delete(root);
      current.renderState &= ~APPLIED_TO_DOM;
      if (current instanceof RootFiber) {
        // it is possible that this fiber is a fiber that crashed while being
        // mounted, so the mounted list is possibly corrupted. We restore it to
        // its normal initial state (which is empty list or a list with a mount
        // fiber.
        current.mounted = current instanceof MountFiber ? [current] : [];
      }
    }
    return current;
  }
  const fiber = new RootFiber(node, null);
  if (node.willPatch.length) {
    fiber.willPatch.push(fiber);
  }
  if (node.patched.length) {
    fiber.patched.push(fiber);
  }
  return fiber;
}

function throwOnRender() {
  throw new OwlError("Attempted to render cancelled fiber");
}

// Host component node of each sub-root node (Portal/Suspense content), seeded
// by createRoot. Sparse metadata kept out of ComponentNode itself (same
// pattern as nodeErrorHandlers): only sub-roots have entries, and they are
// GC'd with their node.
export const subRootHosts = new WeakMap<ComponentNode, ComponentNode>();

/**
 * The node whose in-flight render this node's own render must yield to.
 * Usually the parent; for a mounted sub-root node (Portal/Suspense content),
 * its host, so renders inside the sub-root still yield to an ancestor render
 * that may be about to remove the host. An unmounted sub-root deliberately
 * stays unlinked: its initial render must proceed in parallel with the host's
 * own mount (Suspense renders its default slot while the outer tree is still
 * rendering).
 */
function above(node: ComponentNode): ComponentNode | null {
  return node.parent || (node.status === STATUS.MOUNTED ? subRootHosts.get(node) || null : null);
}

/**
 * @returns number of not-yet rendered fibers cancelled
 */
function cancelFibers(fibers: Fiber[]): number {
  let result = 0;
  for (let fiber of fibers) {
    let node = fiber.node;
    fiber.render = throwOnRender;
    if (node.status === STATUS.NEW) {
      node.cancel();
    }
    node.fiber = null;
    if (fiber.bdom) {
      // if fiber has been rendered, this means that the component props have
      // been updated. however, this fiber will not be patched to the dom, so
      // it could happen that the next render compare the current props with
      // the same props, and skip the render completely. With the next line,
      // we kindly request the component code to force a render, so it works as
      // expected.
      node.forceNextRender = true;
    } else {
      result++;
      // The fiber has no bdom yet, but a mounted node still needs to be
      // re-rendered: this fiber represents an in-progress update that was
      // cancelled, which may have come from the node's own render() (whose
      // makeRootFiber recycled the existing child fiber and reset its bdom
      // to null). If the parent then skips the child because props are
      // unchanged, the child's reactive update would be lost.
      if (node.bdom) {
        node.forceNextRender = true;
      }
    }
    result += cancelFibers(fiber.children);
  }
  return result;
}

export class Fiber {
  // Max times a given fiber may be recycled before being committed to the DOM
  // before we treat it as an infinite render loop. Only a self-retriggering
  // loop ever approaches this (#1968). Recycles spread over separate tasks
  // while the render is complete and only waiting to be committed do not count
  // (see Scheduler.trackRecycle): commits may legitimately be on hold for a
  // long time, e.g. in a hidden tab where rAF does not run (#2062). Static so
  // that tests can lower it.
  static maxRenderIterations = 1000;

  node: ComponentNode;
  bdom: BDom | null = null;
  root: RootFiber | null; // A Fiber that has been replaced by another has no root
  parent: Fiber | null;
  children: Fiber[] = [];
  // Packs the "applied to DOM" flag (bit 0, see APPLIED_TO_DOM) together with
  // the number of times this uncommitted fiber has been recycled by
  // makeRootFiber since the scheduler last cleared it (bits 1 and up). The recycle
  // count climbs without bound only in a render loop (#1968); it shares a slot
  // with the flag so the many fibers that are never recycled don't pay for a
  // dedicated field.
  renderState = 0;
  deep: boolean = false;
  childrenMap: ComponentNode["children"] = {};
  reachedComputedKeys: Set<string> | null = null;

  constructor(node: ComponentNode, parent: Fiber | null) {
    this.node = node;
    this.parent = parent;
    if (parent) {
      this.deep = parent.deep;
      const root = parent.root!;
      root.setCounter(root.counter + 1);
      this.root = root;
      parent.children.push(this);
    } else {
      this.root = this as any;
    }
  }

  render() {
    const scheduler = this.root!.node.app.scheduler;
    // If more than one root fiber is in flight, an ancestor may be rendering —
    // walk up to detect it and delay if needed. Otherwise no ancestor can have
    // a fiber (every in-progress root lives in scheduler.tasks), so skip the
    // walk.
    if (scheduler.tasks.size > 1) {
      let prev = this.root!.node;
      let current = above(prev);
      while (current) {
        if (current.fiber) {
          let root = current.fiber.root!;
          // `!prev.parent` means we crossed a sub-root boundary: the content
          // never appears in the host's childrenMap, but it is retained as
          // long as the host node survives — and a node holding a fiber of a
          // finished (counter 0) render pass survives that pass.
          if (
            root.counter === 0 &&
            (!prev.parent || prev.parentKey! in current.fiber.childrenMap)
          ) {
            current = root.node;
          } else {
            scheduler.delayedRenders.push(this);
            return;
          }
        }
        prev = current;
        current = above(current);
      }
    }

    // there are no current rendering from above => we can render
    const node = this.node;
    const root = this.root;
    if (root) {
      // Bail before touching the computation tracking pointer (below) so a
      // detected loop never leaves currentComputation pinned to a signalComputation
      // that app.destroy is about to dispose. The looping node's own fiber is
      // the one makeRootFiber keeps recycling, so the reported component is
      // the one actually stuck in the loop.
      if (this.renderState >> 1 > Fiber.maxRenderIterations) {
        handleError({
          node,
          error: new OwlError(
            `Maximum render iterations (${Fiber.maxRenderIterations}) exceeded. ` +
              `Component "${node.componentName}" is stuck in a render loop: rendering it ` +
              `keeps triggering another render before the DOM is updated. A common cause is ` +
              `updating reactive state during render or setup() — e.g. calling a parent's ` +
              `state setter from a child's setup().`
          ),
        });
        return;
      }
      const c = getCurrentComputation();
      removeSources(node.signalComputation);
      setComputation(node.signalComputation);
      node.signalComputation.flags &= ~ComputationFlags.STATE_MASK; // EXECUTED
      try {
        (this.bdom as any) = true;
        this.bdom = node.renderFn();
      } catch (e) {
        handleError({ node, error: e });
      } finally {
        setComputation(c);
      }
      const newCounter = root.counter - 1;
      root.counter = newCounter;
      if (newCounter === 0) {
        scheduler.flush();
      }
    }
  }
}

export class RootFiber extends Fiber {
  counter: number = 1;

  // only add stuff in this if they have registered some hooks
  willPatch: Fiber[] = [];
  patched: Fiber[] = [];
  mounted: Fiber[] = [];
  // A fiber is typically locked when it is completing and the patch has not, or is being applied.
  // i.e.: render triggered in onWillUnmount or in willPatch will be delayed
  locked: boolean = false;

  complete() {
    const node = this.node;
    this.locked = true;
    let current: Fiber | undefined = undefined;
    let mountedFibers = this.mounted;
    try {
      // Step 1: calling all willPatch lifecycle hooks
      for (current of this.willPatch) {
        // because of the asynchronous nature of the rendering, some parts of the
        // UI may have been rendered, then deleted in a followup rendering, and we
        // do not want to call onWillPatch in that case.
        let node = current.node;
        if (node.fiber === current) {
          const component = node.component;
          for (let cb of node.willPatch) {
            cb.call(component);
          }
        }
      }
      current = undefined;

      // Step 2: patching the dom
      node._patch();
      this.locked = false;

      // Step 4: calling all mounted lifecycle hooks
      while ((current = mountedFibers.pop())) {
        current = current;
        if (current.renderState & APPLIED_TO_DOM) {
          for (let cb of current.node.mounted) {
            cb();
          }
        }
      }

      // Step 5: calling all patched hooks
      let patchedFibers = this.patched;
      while ((current = patchedFibers.pop())) {
        current = current;
        if (current.renderState & APPLIED_TO_DOM) {
          for (let cb of current.node.patched) {
            cb();
          }
        }
      }
    } catch (e) {
      // if mountedFibers is not empty, this means that a crash occured while
      // calling the mounted hooks of some component. So, there may still be
      // some component that have been mounted, but for which the mounted hooks
      // have not been called. Here, we remove the willUnmount hooks for these
      // specific component to prevent a worse situation (willUnmount being
      // called even though mounted has not been called)
      for (let fiber of mountedFibers) {
        fiber.node.willUnmount = [];
      }
      this.locked = false;
      handleError({ fiber: current || this, error: e });
    }
  }

  setCounter(newValue: number) {
    this.counter = newValue;
    if (newValue === 0) {
      this.node.app.scheduler.flush();
    }
  }
}

type Position = "first-child" | "last-child";

export interface MountOptions {
  position?: Position;
  // If set, the bdom is inserted immediately before this node inside `target`
  // (ignoring `position`). Used by Suspense to anchor its sub-root next to
  // an in-template text node instead of requiring a dedicated wrapper.
  afterNode?: Node | null;
}

export class MountFiber extends RootFiber {
  target: MountTarget | null;
  position: Position;
  afterNode: Node | null = null;
  // true once the render phase finishes (counter reaches 0). If target is
  // set at that point, we mount immediately; otherwise we signal readiness
  // via onPrepared and wait for commit() to supply a target.
  prepared = false;
  onPrepared: (() => void) | null = null;

  constructor(node: ComponentNode, target: MountTarget | null, options: MountOptions = {}) {
    super(node, null);
    this.target = target;
    this.position = options.position || "last-child";
    this.afterNode = options.afterNode ?? null;
  }

  complete() {
    this.prepared = true;
    if (this.target) {
      this._mount();
    } else {
      // Prepare-only: the render phase is done, but no target has been
      // supplied yet. Signal readiness and let the scheduler drop this
      // fiber from its tasks — commit() will run _mount() when called.
      this.renderState |= APPLIED_TO_DOM;
      this.onPrepared?.();
    }
  }

  commit(target: MountTarget, options: MountOptions = {}) {
    this.target = target;
    this.position = options.position || "last-child";
    this.afterNode = options.afterNode ?? null;
    if (this.prepared) {
      this._mount();
    }
    // Otherwise the render phase is still in flight. complete() will fire
    // when the counter reaches 0 and pick up the now-set target.
  }

  private _mount() {
    let current: Fiber | undefined = this;
    try {
      const node = this.node;
      node.children = this.childrenMap;
      (node.app.constructor as any).validateTarget(this.target!);
      if (node.bdom) {
        // this is a complicated situation: if we mount a fiber with an existing
        // bdom, this means that this same fiber was already completed, mounted,
        // but a crash occurred in some mounted hook. Then, it was handled and
        // the new rendering is being applied.
        node.updateDom();
      } else {
        node.bdom = this.bdom;
        if (this.afterNode) {
          mount(node.bdom!, this.target!, this.afterNode);
        } else if (this.position === "last-child" || this.target!.childNodes.length === 0) {
          mount(node.bdom!, this.target!);
        } else {
          const firstChild = this.target!.childNodes[0];
          mount(node.bdom!, this.target!, firstChild);
        }
      }

      // unregistering the fiber before mounted since it can do another render
      // and that the current rendering is obviously completed
      node.fiber = null;

      node.status = STATUS.MOUNTED;
      this.renderState |= APPLIED_TO_DOM;
      node.sweepComputedCache(this);
      node.triggerRerunOnPatch();
      let mountedFibers = this.mounted;
      while ((current = mountedFibers.pop())) {
        if (current.renderState & APPLIED_TO_DOM) {
          for (let cb of current.node.mounted) {
            cb();
          }
        }
      }
    } catch (e) {
      handleError({ fiber: current as Fiber, error: e });
    }
  }
}
