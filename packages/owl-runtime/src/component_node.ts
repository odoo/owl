import { OwlError, Scope, STATUS, useScope } from "@odoo/owl-core";
import type { App } from "./app";
import type { ComponentConstructor } from "./component";
import { defaultSlot } from "./rendering/template_helpers";
import { Content, create, Owner } from "./rendering/content";
import { handleError } from "./rendering/error_handling";

type LifecycleHook = Function;

export class ComponentNode extends Scope {
  declare instance: object;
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
    outer: Scope,
    parentOwner: Owner | null = null
  ) {
    super(app, outer);
    const parent = parentOwner?.node ?? null;
    this.parent = parent;
    this.root = parent ? parent.root : this;
    this.componentName = C.name;
    this.props = props;
    this.initialize(C);
    this.owner = new Owner(this, parentOwner, false);
    parent?.children.add(this);
  }

  protected setupInstance(instance: object, C: ComponentConstructor) {
    this.template =
      C.template === undefined ? defaultSlot : this.app.getTemplate(C.template, C.name);
    super.setupInstance(instance, C);
  }

  renderContent(): Content {
    const ctx = { this: this.instance, __owl__: this };
    const content = create(this.owner, () => this.template.call(this.instance, ctx, this));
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
