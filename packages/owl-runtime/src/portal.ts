import { onCleanup, Signal } from "@odoo/owl-core";
import { getComponentScope } from "./component_node";
import { useEffect } from "./hooks";
import { onMounted, onWillDestroy } from "./lifecycle_hooks";
import { useProps } from "./props";
import {
  Branch,
  Content,
  create,
  disposeTree,
  mountBranch,
  renderEffect,
  unmountTree,
} from "./rendering/content";
import { helpers } from "./rendering/template_helpers";
import { xml } from "./template_set";
import { types as t } from "./types";

export type PortalTarget = string | HTMLElement | Signal<HTMLElement | null> | null | undefined;

/**
 * Renders its default slot in another element. The slot content belongs to
 * the portal (its components are children of the portal, and its errors go to
 * the portal's parents), it is only inserted elsewhere.
 */
export class Portal {
  static template = xml``;

  props = useProps({
    slots: t.object(["default"]),
    target: t.or([t.string(), t.signal(t.instanceOf(HTMLElement)), t.instanceOf(HTMLElement)]),
    position: t.number().optional(),
  });

  setup() {
    const node = getComponentScope();
    let current: { owner: Branch; content: Content } | null = null;

    const tearDown = () => {
      if (current) {
        const { owner, content } = current;
        current = null;
        unmountTree(owner);
        content.remove();
        disposeTree(owner);
      }
    };

    // Resolve selector and ref targets after the portal mounts.
    let isMounted = false;
    const render = () => {
      const target = resolveTarget(this.props.target);
      if (!target) {
        return;
      }
      const ctx = { this: this, __owl__: node };
      const owner = new Branch(node);
      const content = create(owner, () => helpers.callSlot(ctx, node, "default", null, null, null));
      current = { owner, content };
      const boundary = owner.boundary;
      if (boundary) {
        create(owner, () => {
          const anchor = target.appendChild(document.createTextNode(""));
          onCleanup(() => anchor.remove());
          renderEffect(() => {
            if (boundary.isLoading()) content.remove();
            else content.mount(target, anchor);
          });
        });
      } else {
        content.mount(target, null);
      }
      mountBranch(owner);
    };

    onMounted(() => {
      isMounted = true;
      render();
    });

    useEffect(() => {
      // tracks the target
      resolveTarget(this.props.target);
      if (isMounted) {
        tearDown();
        render();
      }
    });

    onWillDestroy(tearDown);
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
