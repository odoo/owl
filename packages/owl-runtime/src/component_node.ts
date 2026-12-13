import type { Template } from "@odoo/owl-compiler";
import {
  addCleanup,
  initialize,
  readOwner,
  OwlError,
  Scope,
  useScope,
  untrack,
  withOwner,
} from "@odoo/owl-core";
import { resolveInline } from "./template_set";
import type { App } from "./app";
import type { ComponentConstructor } from "./component";
import { handleError } from "./rendering/error_handling";
import { defaultSlot } from "./rendering/template_helpers";
import {
  attach,
  Branch,
  getRenderContext,
  text,
  Content,
  create,
  disposeTree,
  remove,
  LoadingRegion,
  RenderOwner,
} from "./rendering/content";

function resolveTemplate(node: { app: App }, C: ComponentConstructor): Template {
  const template = C.template;
  return template === undefined ? defaultSlot : node.app.getTemplate(template, C.name);
}

const enum NodeFlags {
  CAPTURED = 1,
  RETAINED = 2,
  INSERTED = 4,
}

export class ComponentNode extends Scope {
  declare readonly app: App;
  declare instance: object;
  componentName!: string;
  props!: Record<string, any>;
  declare private renderParent?: ComponentNode | null;
  declare children?: RenderOwner | Set<RenderOwner>;
  depth = 0;
  flags = 0;
  // Until something captures its lifetime a component is only a call frame.
  shared?: RenderOwner;
  declare boundary?: LoadingRegion;
  content: Content | null = null;
  declare pending?: (() => void)[];

  constructor(app: App, outer: Scope, parent: ComponentNode | null = null) {
    super(app, outer);
    // A subroot or projected content can have a different injection parent.
    if (parent !== outer) this.renderParent = parent;
  }

  initComponent(C: ComponentConstructor, props: Record<string, any>): Template {
    this.componentName = C.name;
    this.props = props;
    return initialize(this, C, resolveTemplate)!;
  }

  capture() {
    // A caller can keep scope.outer and register work there much later.
    for (let p = this.outer; p instanceof ComponentNode && p.shared; p = p.outer) {
      p.retain();
    }
    this.flags |= NodeFlags.CAPTURED;
    // A descendant can re-enter an already mounted outer scope. Its render
    // owner is fixed by then, and capture must preserve its mounted state.
    if (this.shared && !this.content) this.attach();
    return this;
  }

  get mounted(): boolean {
    const owner = this.shared;
    return owner
      ? !!owner.node?.mounted && !this.isDestroyed()
      : !!(this.flags & NodeFlags.INSERTED);
  }

  set mounted(value: boolean) {
    if (value) this.flags |= NodeFlags.INSERTED;
    else this.flags &= ~NodeFlags.INSERTED;
  }

  isDestroyed(): boolean {
    const owner = this.shared;
    if (!owner || this.flags & NodeFlags.RETAINED) return super.isDestroyed();
    return (owner instanceof Branch && !!owner.disposed) || !!owner.node?.isDestroyed();
  }

  retain() {
    if (!this.shared || this.flags & NodeFlags.RETAINED) return;
    this.flags |= NodeFlags.RETAINED;
    addCleanup(this.shared, () => {
      if (this.shared) this.finalize((error) => handleError({ node: this, error }));
    });
  }

  attach() {
    attach(this.shared!, this, this.depth);
    this.shared = undefined;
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

  renderContent(template: Template): Content {
    // Compiled templates request locals only when needed. Handwritten
    // templates still receive their usual context and node.
    const ctx = template.isTemplate ? null : { this: this.instance, __owl__: this };
    try {
      this.content = create<Content>(this, () => template.call(this.instance, ctx, this));
      return this.content;
    } finally {
      // Template expressions (for example t-set) can also create resources.
      if (this.cleanups) this.retain();
    }
  }

  destroy() {
    if (this.content) remove(this.content);
    disposeTree(this);
  }
}

// A call only lives on the synchronous construction stack. Never publish it to
// user code or a template. A hook asking for an owner gets a stable node instead.
class ChildCall {
  outer!: ComponentNode;
  shared!: RenderOwner;
  depth = 0;
  props!: Record<string, any>;
  componentName!: string;
  child?: ComponentNode;
  private value!: object;
  rendering = false;

  get app(): App {
    return this.outer.app;
  }

  get instance() {
    return this.value;
  }

  set instance(value: object) {
    this.value = value;
    if (this.child) this.child.instance = value;
  }

  materialize() {
    if (this.child) return this.child;
    const node = (this.child = new ComponentNode(this.app, this.outer, this.shared.node));
    node.instance = this.value;
    node.componentName = this.componentName;
    node.props = this.props;
    node.depth = this.depth;
    if (this.rendering) node.shared = this.shared;
    return node;
  }

  finalize(report: (error: unknown) => void) {
    this.child?.finalize(report);
  }

  render(template: Template): Content {
    this.rendering = true;
    if (this.child) {
      this.child.shared = this.shared;
      if (this.child.flags & NodeFlags.CAPTURED) this.child.attach();
      if (this.child.cleanups) this.child.retain();
    }
    template = resolveInline(template, this.app);
    if (!this.child && template.nodeFree) return this.renderLeaf(template);
    const child = this.materialize();
    if (!template.isTemplate && template !== defaultSlot) child.capture();
    return child.renderContent(template);
  }

  private renderLeaf(template: Template): Content {
    try {
      const content = template.call(this.value, null, undefined);
      // A template expression can still call a hook.
      if (this.child) this.child.content = content;
      return content;
    } finally {
      if (this.child?.cleanups) this.child.retain();
    }
  }
}

// Reentrant calls check out a separate frame. Keep just one empty frame between calls.
let spare: ChildCall | undefined;

export function createChild(
  C: ComponentConstructor,
  outer: ComponentNode,
  props: Record<string, any>
): Content {
  const context = getRenderContext();
  const owner = context.shared ?? context;
  const call = spare ?? new ChildCall();
  spare = undefined;
  call.shared = owner;
  call.depth = context.depth + 1;
  call.outer = outer;
  call.props = props;
  call.componentName = C.name;
  try {
    const template = initialize(call, C, resolveTemplate)!;
    return withOwner(call, untrack, () => call.render(template));
  } catch (error) {
    handleError({ node: call.rendering && call.child ? call.child : owner.node, error });
    return text("");
  } finally {
    call.child = undefined;
    call.instance = call.props = call.outer = call.shared = null!;
    call.rendering = false;
    spare = call;
  }
}

export function getPropsContext() {
  const owner = readOwner();
  return owner instanceof ChildCall || owner instanceof ComponentNode ? owner : getComponentScope();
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
