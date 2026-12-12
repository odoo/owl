import {
  getCurrentComputation,
  isAbortError,
  OwlError,
  PluginManager,
  Scope,
  setComputation,
  untrack,
  STATUS,
  useScope,
} from "@odoo/owl-core";
import type { App } from "./app";
import type { ComponentConstructor } from "./component";
import { defaultSlot } from "./rendering/template_helpers";
import {
  Content,
  create,
  getCurrentTransition,
  inTransition,
  markPropsUpdated,
  mountTree,
  Owner,
  Transition,
  transitionForUpdate,
} from "./rendering/content";
import { handleError } from "./rendering/error_handling";

// -----------------------------------------------------------------------------
//  ComponentNode
// -----------------------------------------------------------------------------
//
// A component is rendered once: its template is instantiated in its owner, and
// render effects keep the dom up to date. A component with onWillStart hooks
// renders once they resolve, and its transition (see rendering/content.ts)
// waits for it: the content containing it is inserted in the dom only then.
// Props are updated in place (see updateProps): the component is not
// re-rendered, its render effects re-run if they read a prop that changed.
// -----------------------------------------------------------------------------

type LifecycleHook = Function;

export class ComponentNode extends Scope implements Content {
  component!: object;
  componentName: string;
  props: Record<string, any>;
  defaultProps: Record<string, any> | null = null;
  parent: ComponentNode | null;
  root: ComponentNode;
  children: Set<ComponentNode> = new Set();
  owner!: Owner;
  template!: Function;
  content: Content | null = null;
  placeholder: Text | null = null;
  // waiting for its onWillStart hooks
  pending = false;
  // the transition in which the component was created, and whether it waits
  // for this component
  transition: Transition | null = getCurrentTransition();
  counted = false;
  // the transition the dom of this component waits for: its regions hold new
  // content for it, and its other render effects are deferred
  pendingTransition: Transition | null = null;
  propsVersion = 0;
  // releases the transition waiting for an async onWillUpdateProps
  propsWait: (() => void) | null = null;

  willUpdateProps: LifecycleHook[] = [];
  // Fired right after `props` is applied to `node.props`, so reactive prop
  // notifications happen once the new values are observable.
  propsUpdated: LifecycleHook[] = [];
  willUnmount: LifecycleHook[] = [];
  mounted: LifecycleHook[] = [];

  constructor(
    C: ComponentConstructor,
    props: Record<string, any>,
    app: App,
    pluginManager: PluginManager,
    parent: ComponentNode | null,
    parentOwner: Owner | null
  ) {
    super(app);
    this.parent = parent;
    this.root = parent ? parent.root : this;
    this.pluginManager = pluginManager;
    this.componentName = C.name;
    this.props = props;
    try {
      untrack(() =>
        this.run(() => {
          this.component = new C();
          this.template = C.template === undefined ? defaultSlot : app.getTemplate(C.template);
          (this.component as { setup?(): void }).setup?.();
        })
      );
    } catch (error) {
      this.finalize((e) => console.error(e));
      throw error;
    }
    this.owner = new Owner(this, parentOwner, false);
    parent?.children.add(this);
  }

  decorate(f: Function, hookName: string): Function {
    const component = this.component;
    const scope = this;
    if (this.app.dev) {
      const name = `${this.componentName}.${hookName}`;
      // Create a named wrapper so the name appears in stack traces.
      // V8 uses computed property keys as inferred function names.
      const wrapper = {
        [name](...args: any[]) {
          return f.call(component, scope, ...args);
        },
      };
      return wrapper[name];
    }
    return f.bind(component, scope);
  }

  /**
   * Renders the component: right away, or once its onWillStart hooks resolve.
   * Its transition waits for it (if it did not commit, otherwise the component
   * shows a placeholder until then).
   */
  start() {
    if (!this.willStart.length) {
      this.renderContent();
      return;
    }
    const component = this.component;
    let promises: Promise<any>[] | null = null;
    let error: any = null;
    const previousComputation = getCurrentComputation();
    setComputation(undefined);
    try {
      for (const f of this.willStart) {
        const result = f.call(component);
        if (result && typeof result.then === "function") {
          (promises ||= []).push(result);
        }
      }
    } catch (e) {
      error = e;
    } finally {
      setComputation(previousComputation);
    }
    if (!promises && !error) {
      // nothing to wait for
      this.renderContent();
      return;
    }
    this.pending = true;
    this.placeholder = document.createTextNode("");
    const transition = this.transition;
    if (transition && !transition.committed) {
      this.counted = true;
      transition.add();
    }
    const promise = error ? Promise.reject(error) : Promise.all(promises!);
    promise
      .then(() => {
        if (this.status >= STATUS.DESTROYED) {
          return;
        }
        this.pending = false;
        const placeholder = this.placeholder!;
        this.renderContent();
        this.placeholder = null;
        const parentEl = placeholder.parentNode;
        if (parentEl) {
          this.content!.mount(parentEl, placeholder);
          placeholder.remove();
        }
        // otherwise, the commit of the transition mounts it
        if (!this.counted && this.parent?.status === STATUS.MOUNTED) {
          mountTree(this);
        }
      })
      .catch((error) => {
        if (isAbortError(error) && this.status > STATUS.MOUNTED) {
          return;
        }
        if (this.status < STATUS.DESTROYED) {
          handleError({ node: this, error });
        }
      })
      .finally(() => this.releasePending());
  }

  /** The transition no longer waits for this component (may commit it). */
  releasePending() {
    if (this.counted) {
      this.counted = false;
      this.transition!.decrement();
    }
  }

  renderContent() {
    const ctx = { this: this.component, __owl__: this };
    // the components it creates belong to the same transition
    this.content = inTransition(this.transition, () =>
      create(this.owner, () => this.template.call(this.component, ctx, this))
    );
  }

  /**
   * Called by the props effect of the parent. The component is not
   * re-rendered: the props signals (see useProps) notify what read them.
   * An async onWillUpdateProps delays the transition of the parent (see
   * rendering/content.ts), and the new props are applied when it resolves.
   */
  updateProps(props: Record<string, any>) {
    if (!propsChanged(this.props, props)) {
      return;
    }
    const version = ++this.propsVersion;
    const hooks = this.willUpdateProps;
    let promises: Promise<any>[] | undefined;
    if (hooks.length) {
      // Defaults must reach the hooks but must NOT be stored on node.props
      let nextProps = props;
      const defaultProps = this.defaultProps;
      if (defaultProps) {
        nextProps = Object.assign({}, props);
        for (const k in defaultProps) {
          if (nextProps[k] === undefined) {
            nextProps[k] = defaultProps[k];
          }
        }
      }
      const component = this.component;
      const previousComputation = getCurrentComputation();
      setComputation(undefined);
      try {
        for (const f of hooks) {
          const r = f.call(component, nextProps);
          if (r && typeof r.then === "function") {
            (promises ||= []).push(r);
          }
        }
      } finally {
        setComputation(previousComputation);
      }
    }
    if (promises) {
      // the transition the update of the parent waits for (which this
      // component waits for too), or the one this component was created in if
      // its content is not in the dom yet
      const created = this.transition;
      let transition: Transition;
      if (created && !created.committed) {
        transition = created;
      } else {
        transition = transitionForUpdate(this.parent!);
        transition.join(this);
        transition.waitFrom(this.parent!);
      }
      transition.add();
      const release = () => {
        if (this.propsWait === release) {
          this.propsWait = null;
          transition.decrement();
        }
      };
      // a previous update still waiting is superseded
      this.propsWait?.();
      this.propsWait = release;
      Promise.all(promises)
        .then(
          () => {
            if (version === this.propsVersion && this.status < STATUS.DESTROYED) {
              this.applyPropsInTransition(props);
            }
          },
          (error) => handleError({ node: this, error })
        )
        .finally(release);
    } else {
      this.propsWait?.();
      this.applyPropsInTransition(props);
    }
  }

  /**
   * Applies new props. If the dom of the parent waits for a transition, so
   * does the dom of this component: it joins it (its render effects computing
   * props still run, so its children get their new props too).
   */
  applyPropsInTransition(props: Record<string, any>) {
    const pending = this.parent && this.parent.pendingTransition;
    const created = this.transition;
    if (pending && (!created || created.committed)) {
      pending.join(this);
    }
    markPropsUpdated(this);
    this.applyProps(props);
  }

  applyProps(props: Record<string, any>) {
    this.props = props;
    const previousComputation = getCurrentComputation();
    setComputation(undefined);
    try {
      for (const f of this.propsUpdated) {
        f();
      }
    } finally {
      setComputation(previousComputation);
    }
  }

  // ---------------------------------------------------------------------------
  // lifecycle
  // ---------------------------------------------------------------------------

  /** Calls the willUnmount hooks of this subtree, parents first. */
  unmount() {
    if (this.status === STATUS.MOUNTED) {
      for (const cb of this.willUnmount) {
        try {
          cb();
        } catch (error) {
          handleError({ node: this, error });
        }
      }
    }
    this.owner?.unmount();
  }

  /** Disposes the render effects and destroys this subtree, children first. */
  dispose() {
    if (this.status >= STATUS.DESTROYED) {
      return;
    }
    this.owner?.dispose();
    this.finalize((e) => handleError({ error: e, node: this }));
    this.parent?.children.delete(this);
    // destroyed while waiting: its transition goes on
    this.releasePending();
    this.propsWait?.();
  }

  /** Unmounts, removes and disposes this component. */
  destroy() {
    this.unmount();
    this.remove();
    this.dispose();
  }

  // ---------------------------------------------------------------------------
  // Content
  // ---------------------------------------------------------------------------

  mount(parent: Node, ref: Node | null) {
    if (this.content) {
      this.content.mount(parent, ref);
    } else {
      parent.insertBefore((this.placeholder ||= document.createTextNode("")), ref);
    }
  }

  remove() {
    if (this.content) {
      this.content.remove();
    } else {
      this.placeholder?.remove();
    }
  }

  firstNode(): Node {
    return this.content
      ? this.content.firstNode()
      : (this.placeholder ||= document.createTextNode(""));
  }

  lastNode(): Node {
    return this.content
      ? this.content.lastNode()
      : (this.placeholder ||= document.createTextNode(""));
  }
}

export function propsChanged(props1: Record<string, any>, props2: Record<string, any>): boolean {
  for (const k in props2) {
    if (props1[k] !== props2[k]) {
      return true;
    }
  }
  for (const k in props1) {
    if (!(k in props2)) {
      return true;
    }
  }
  return false;
}

/**
 * Returns the active scope narrowed to a ComponentNode, or throws.
 */
export function getComponentScope(): ComponentNode {
  const scope = useScope();
  if (!(scope instanceof ComponentNode)) {
    throw new OwlError("Expected to be in a component scope");
  }
  return scope;
}

/** A view sees its insertion site. During construction only ancestors exist. */
export function resolveInstance<C extends ComponentConstructor>(
  C: C,
  scope: Scope,
  includeSelf: boolean
): InstanceType<C> {
  if (scope instanceof ComponentNode) {
    for (let node = includeSelf ? scope : scope.parent; node; node = node.parent) {
      if (node.component instanceof C) return node.component as InstanceType<C>;
    }
  }
  const instance = scope.pluginManager.findInstance(C);
  if (!instance) throw new OwlError(`No provider for ${C.name}`);
  return instance;
}

export function use<C extends ComponentConstructor>(C: C): InstanceType<C> {
  return resolveInstance(C, useScope(), false);
}
