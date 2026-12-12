import { ComponentNode, getComponentScope } from "./component_node";
import { nodeErrorHandlers } from "./rendering/error_handling";

// -----------------------------------------------------------------------------
//  hooks
// -----------------------------------------------------------------------------

export { onWillDestroy } from "@odoo/owl-core";

export function onMounted(fn: (scope: ComponentNode) => void | any) {
  const scope = getComponentScope();
  (scope.mounted ??= []).push(scope.decorate(fn, "onMounted"));
}

export function onWillUnmount(fn: (scope: ComponentNode) => void | any) {
  const scope = getComponentScope();
  (scope.willUnmount ??= []).unshift(scope.decorate(fn, "onWillUnmount"));
}

type OnErrorCallback = (error: any) => void | any;
export function onError(callback: OnErrorCallback) {
  const scope = getComponentScope();
  let handlers = nodeErrorHandlers.get(scope);
  if (!handlers) {
    handlers = [];
    nodeErrorHandlers.set(scope, handlers);
  }
  handlers.push(callback.bind(scope.instance));
}
