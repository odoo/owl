import { onCleanup, Signal } from "@odoo/owl-core";
import { type ComponentNode, getComponentScope } from "./component_node";
import { useProps } from "./props";
import {
  Branch,
  Content,
  insert,
  remove,
  firstNode,
  lastNode,
  onInsertion,
  create,
  disposeTree,
  mountBranch,
  renderEffect,
  text,
} from "./rendering/content";
import { defaultSlot } from "./rendering/template_helpers";
import { types as t } from "./types";

export type PortalTarget = string | HTMLElement | Signal<HTMLElement | null> | null | undefined;

/**
 * Renders its default slot in another element. The slot content belongs to
 * the portal (its components are children of the portal, and its errors go to
 * the portal's parents), it is only inserted elsewhere.
 */
export class Portal {
  static template = () => text("");

  props = useProps({
    slots: t.object(["default"]),
    target: t.or([t.string(), t.signal(t.instanceOf(HTMLElement)), t.instanceOf(HTMLElement)]),
    position: t.function<[], number>().optional(),
  });

  setup() {
    const node = getComponentScope();
    // A selector may point at a sibling in the same root. Wait until the
    // root has been inserted before resolving it or mounting outside it.
    onInsertion(node, () => node.run(() => this.render(node)));
  }

  private render(node: ComponentNode) {
    renderEffect(() => {
      const target = resolveTarget(this.props.target);
      if (!target) return;
      const ctx = { this: this, __owl__: node };
      const owner = new Branch(node);
      onCleanup(() => {
        const children = node.children;
        if (children === owner || (children instanceof Set && children.has(owner))) {
          disposeTree(owner);
        }
      });
      create(owner, () => {
        const content = defaultSlot(ctx, node);
        owner.remote = content;
        const boundary = owner.boundary;
        const anchor = boundary ? target.appendChild(document.createTextNode("")) : null;
        if (anchor) onCleanup(() => anchor.remove());
        renderEffect(() => {
          if (boundary?.isLoading()) {
            remove(content);
            return;
          }
          const position = this.props.position?.();
          if (position === undefined) insert(content, target, anchor);
          else PortalGroup.place(target, content, position);
        });
      });
      mountBranch(owner);
    });
  }
}

// Only positioned portals need to find their next sibling. A change of
// position moves the existing range without restarting its slot or refs.
type Entry = { content: Content; position: number };
export class PortalGroup {
  static groups = new WeakMap<HTMLElement, PortalGroup>();
  entries = new Set<Entry>();

  static place(target: HTMLElement, content: Content, position: number) {
    let group = this.groups.get(target);
    if (!group) {
      group = new PortalGroup();
      this.groups.set(target, group);
    }
    const entries = group.entries;
    let next: Entry | undefined;
    for (const other of entries) {
      if (other.position > position && (!next || other.position < next.position)) next = other;
    }
    const before = next ? firstNode(next.content) : null;
    const last = lastNode(content);
    if (last.parentNode !== target || last.nextSibling !== before) insert(content, target, before);
    const entry = { content, position };
    entries.add(entry);
    onCleanup(() => entries.delete(entry));
  }
}

function resolveTarget(target: PortalTarget): HTMLElement | null {
  if (typeof target === "function") {
    target = (target as () => HTMLElement | null)();
  }
  if (typeof target === "string") {
    return document.querySelector<HTMLElement>(target);
  }
  if (target instanceof HTMLElement) {
    return target;
  }
  return null;
}
