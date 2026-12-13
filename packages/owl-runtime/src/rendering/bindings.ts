import type { Setter } from "../blockdom/attributes";
import { getCurrentOwner, type RenderOwner, renderEffect, updateOutput } from "./content";

type Binding = (node: any, ctx: any, previous: any, owner: RenderOwner) => any;
type Read = (ctx: any) => any;
type Updater = (this: HTMLElement, value: any, previous: any) => void;

const UNSET = Symbol();

// The compiler shares these functions across all clones of a template.
export function attribute(read: Read, set: Setter, update: Updater = set): Binding {
  return (el, ctx, previous) => {
    const value = read(ctx);
    if (previous === UNSET) set.call(el, value);
    else if (previous !== value) update.call(el, value, previous);
    return value;
  };
}

export function output(read: Read): Binding {
  return (node, ctx, previous, owner) => updateOutput(node, previous, read(ctx), owner);
}

export function bind(node: Node, ctx: any, apply: Binding) {
  const owner = getCurrentOwner();
  let previous: any = UNSET;
  renderEffect(() => {
    previous = apply(node, ctx, previous, owner);
  });
}

// The whole element is available for the first output. Keep the text node
// for subsequent writes, even if a ref later adds other children.
export function bindContent(el: Element, ctx: any, read: Read) {
  const owner = getCurrentOwner();
  let node: Text;
  let previous: any = UNSET;
  renderEffect(() => {
    const value = read(ctx);
    if (!node) {
      if (typeof value === "number" || (typeof value === "string" && value)) {
        el.textContent = previous = String(value);
        node = el.firstChild as Text;
        return;
      }
      // Empty textContent creates no node. Rich output also needs an anchor.
      node = el.appendChild(el.ownerDocument.createTextNode(""));
    }
    previous = updateOutput(node, previous, value, owner);
  });
}

export function bindGroup(nodes: Node[], ctx: any, bindings: Binding[]) {
  const owner = getCurrentOwner();
  // Suspension must only interrupt the binding that read the pending value.
  if (owner.boundary) {
    for (let i = 0; i < bindings.length; i++) bind(nodes[i], ctx, bindings[i]);
    return;
  }
  const previous = new Array(bindings.length).fill(UNSET);
  renderEffect(updateGroup.bind(owner, nodes, ctx, bindings, previous));
}

function updateGroup(
  this: RenderOwner,
  nodes: Node[],
  ctx: any,
  bindings: Binding[],
  previous: any[]
) {
  for (let i = 0; i < bindings.length; i++) {
    previous[i] = bindings[i](nodes[i], ctx, previous[i], this);
  }
}
