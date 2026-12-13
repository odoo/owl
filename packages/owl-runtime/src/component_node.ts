import type { Template } from "@odoo/owl-compiler";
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

function resolveTemplate(node: ComponentNode, C: ComponentConstructor): Template {
  const template = C.template;
  return template === undefined ? defaultSlot : node.app.getTemplate(template, C.name);
}

export class ComponentNode extends Scope {
  declare instance: object;
  componentName!: string;
  props!: Record<string, any>;
  declare private renderParent?: ComponentNode | null;
  declare children?: RenderOwner | Set<RenderOwner>;
  depth = 0;
  mounted = false;
  declare boundary?: LoadingRegion;
  content: Content | null = null;
  declare pending?: (() => void)[];

  constructor(app: App, outer: Scope, parent: ComponentNode | null = null) {
    super(app, outer);
    // A subroot or projected content can have a different injection parent.
    if (parent !== outer) this.renderParent = parent;
  }

  initComponent(C: ComponentConstructor, props: Record<string, any>) {
    this.componentName = C.name;
    this.props = props;
    return this.initialize(C, resolveTemplate)!;
  }

  get parent(): ComponentNode | null {
    return this.renderParent === undefined ? (this.outer as ComponentNode) : this.renderParent;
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

  renderContent(template: Template & { isTemplate?: boolean }): Content {
    // Compiled templates request locals only when needed. Handwritten
    // templates still receive their usual context and node.
    const ctx = template.isTemplate ? null : { this: this.instance, __owl__: this };
    this.content = create<Content>(this, () => template.call(this.instance, ctx, this));
    return this.content;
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
    super(host.app, host, owner.node);
    attach(owner, this);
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
