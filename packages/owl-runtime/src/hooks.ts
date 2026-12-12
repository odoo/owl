import { getComponentScope } from "./component_node";
import { nodeErrorHandlers } from "./rendering/error_handling";
import { App } from "./app";
import { useApp as useCoreApp } from "@odoo/owl-core";

export { useListener, useOnChange } from "@odoo/owl-core";

export function useApp(): App {
  return useCoreApp() as App;
}

type OnErrorCallback = (error: any) => void | any;
export function onError(callback: OnErrorCallback) {
  const scope = getComponentScope();
  let handlers = nodeErrorHandlers.get(scope);
  if (!handlers) {
    handlers = [];
    nodeErrorHandlers.set(scope, handlers);
  }
  handlers.push((error) => callback.call(scope.instance, error));
}
