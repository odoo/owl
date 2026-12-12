import { OwlError, Scope, useScope } from "@odoo/owl-core";
import type { App } from "./app";
import type { ComponentConstructor } from "./component";
import { handleError } from "./rendering/error_handling";
import { defaultSlot } from "./rendering/template_helpers";
import {
  attach,
  Content,
  create,
  disposeTree,
  remove,
  LoadingRegion,
  RenderOwner,
} from "./rendering/content";

export class ComponentNode extends Scope {
  declare instance: object;
  componentName: string;
  props: Record<string, any>;
  parent: ComponentNode | null;
  root: ComponentNode;
  children?: RenderOwner | Set<RenderOwner>;
  depth = 0;
  mounted = false;
  boundary?: LoadingRegion;
  template!: Function;
  content: Content | null = null;
  validateProps?: ((props: Record<string, any>) => void)[];
  propsUpdated?: (() => void) | (() => void)[];
  pending?: (() => void)[];

  constructor(
    C: ComponentConstructor,
    props: Record<string, any>,
    app: App,
    outer: Scope,
    parentOwner: RenderOwner | null = null
  ) {
    super(app, outer);
    const parent = parentOwner?.node ?? null;
    this.parent = parent;
    this.root = parent ? parent.root : this;
    this.componentName = C.name;
    this.props = props;
    this.initialize(C);
    if (parentOwner) attach(parentOwner, this);
  }

  // The host of a component's own template is the component itself.
  get node() {
    return this;
  }

  get errorTarget() {
    return this;
  }

  reportError(error: unknown) {
    // Construction failures unwind through initialize() to release the partial instance.
    if (!this.content) throw error;
    handleError({ node: this, error });
  }

  protected setupInstance(instance: object, C: ComponentConstructor) {
    this.template =
      C.template === undefined ? defaultSlot : this.app.getTemplate(C.template, C.name);
    super.setupInstance(instance, C);
  }

  renderContent(): Content {
    const ctx = { this: this.instance, __owl__: this };
    const content = create(this, () => this.template.call(this.instance, ctx, this));
    this.content = content;
    return content;
  }

  /** Validate before publishing. Even synchronous readers see the whole new snapshot. */
  updateProps(props: Record<string, any>) {
    if (this.validateProps) {
      for (const validate of this.validateProps) validate(props);
    }
    this.props = props;
    const updates = this.propsUpdated;
    if (typeof updates === "function") updates();
    else if (updates) for (const update of updates) update();
  }

  destroy() {
    if (this.content) remove(this.content);
    disposeTree(this);
  }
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
