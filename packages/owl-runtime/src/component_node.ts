import { type Atom, OwlError, Scope, useScope } from "@odoo/owl-core";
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
  componentName!: string;
  props!: Record<string, any>;
  parent: ComponentNode | null;
  declare children?: RenderOwner | Set<RenderOwner>;
  depth = 0;
  mounted = false;
  boundary?: LoadingRegion;
  template!: Function & { isTemplate?: boolean };
  content: Content | null = null;
  declare pending?: (() => void)[];

  constructor(
    C: ComponentConstructor | null,
    props: Record<string, any> | null,
    app: App,
    outer: Scope,
    parentOwner: RenderOwner | null = null
  ) {
    super(app, outer);
    this.parent = parentOwner?.node ?? null;
    if (C) this.startComponent(C, props!);
    if (parentOwner) attach(parentOwner, this);
  }

  startComponent(C: ComponentConstructor, props: Record<string, any>) {
    this.componentName = C.name;
    this.props = props;
    this.initialize(C);
  }

  get root(): ComponentNode {
    let node: ComponentNode = this;
    while (node.parent) node = node.parent;
    return node;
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
    const template = C.template;
    this.template = template === undefined ? defaultSlot : this.app.getTemplate(template, C.name);
    super.setupInstance(instance, C);
  }

  renderContent(): Content {
    // Compiled templates request locals only when needed. Handwritten
    // templates still receive their usual context and node.
    const ctx = this.template.isTemplate ? null : { this: this.instance, __owl__: this };
    const content = create(this, () => this.template.call(this.instance, ctx, this));
    this.content = content;
    return content;
  }

  destroy() {
    if (this.content) remove(this.content);
    disposeTree(this);
  }
}

export class ComponentRow extends ComponentNode {
  declare content: Content;
  observers?: Atom["observers"];
  isNew = false;
  key: any;
  value: any;

  // Readers in props and setup need the row atom before initialization.
  constructor(host: ComponentNode, owner: RenderOwner) {
    super(null, null, host.app, host, owner);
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
