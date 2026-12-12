import { OwlError, PluginManager, Scope, untrack, STATUS, useScope } from "@odoo/owl-core";
import type { App } from "./app";
import type { ComponentConstructor } from "./component";
import { defaultSlot } from "./rendering/template_helpers";
import { Content, create, Owner } from "./rendering/content";
import { handleError } from "./rendering/error_handling";

type LifecycleHook = Function;

export class ComponentNode extends Scope {
  component!: object;
  componentName: string;
  props: Record<string, any>;
  parent: ComponentNode | null;
  root: ComponentNode;
  children: Set<ComponentNode> = new Set();
  owner!: Owner;
  template!: Function;
  content: Content | null = null;
  validateProps?: ((props: Record<string, any>) => void)[];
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
          this.setupInstance(this.component);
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

  renderContent(): Content {
    const ctx = { this: this.component, __owl__: this };
    const content = create(this.owner, () => this.template.call(this.component, ctx, this));
    this.content = content;
    return content;
  }

  /** Props are applied once, then their signals notify the affected bindings. */
  updateProps(props: Record<string, any>) {
    if (!propsChanged(this.props, props)) return;
    if (this.validateProps) {
      for (const validate of this.validateProps) validate(props);
    }
    this.props = props;
    for (const update of this.propsUpdated) update();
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
  }

  /** Unmounts, removes and disposes this component. */
  destroy() {
    this.unmount();
    this.content?.remove();
    this.dispose();
  }
}

function propsChanged(props1: Record<string, any>, props2: Record<string, any>): boolean {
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
