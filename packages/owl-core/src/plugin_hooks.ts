import { OwlError } from "./owl_error";
import { PluginConstructor, PluginInterface, PluginManager } from "./plugin_manager";
import { useScope } from "./scope";
import { getDefault, types, type Optional, type StripBrands, type WithDefault } from "./types";
import { assertType } from "./validation";

type PluginKey = PluginConstructor | PluginInterface;
export type PluginInstance<T extends PluginKey> = T extends PluginConstructor
  ? Omit<InstanceType<T>, "setup">
  : T extends PluginInterface<infer API>
    ? API
    : never;

export function usePlugin<T extends PluginKey>(key: T): PluginInstance<T>;
export function usePlugin(key: PluginKey) {
  const scope = useScope();
  let manager = scope.pluginManager;
  let pluginType: PluginConstructor;
  if (typeof key === "function") {
    pluginType = key;
  } else {
    ({ manager, implementation: pluginType } = manager.getBinding(key));
  }

  // a plugin may start a dependency given in the same list (see getDependency)
  const plugin =
    scope === manager ? manager.getDependency(pluginType) : manager.getPlugin(pluginType);
  if (!plugin) {
    throw new OwlError(`Unknown plugin "${pluginType.id}"`);
  }

  // A plugin can define a specialized, per-consumer view of itself (see
  // PluginConstructor.scoped); the view is bound to the calling scope.
  const scoped = (plugin.constructor as PluginConstructor).scoped;
  const view = scoped ? scoped(plugin, scope) : plugin;
  if (scope.app.dev && typeof key !== "function" && key.validation) {
    assertType(
      view,
      key.validation,
      `Plugin "${pluginType.id}" does not match interface "${key.name}"`
    );
  }
  return view;
}

export function useConfig<T = any>(key: string): T;
export function useConfig<T>(key: string, type: WithDefault<T>): T;
export function useConfig<T>(key: string, type: Optional<T>): T | undefined;
export function useConfig<T>(key: string, type: T): StripBrands<T>;
export function useConfig(key: string, type?: any): any {
  const scope = useScope();
  if (!(scope instanceof PluginManager)) {
    throw new OwlError("Expected to be in a plugin scope");
  }
  if (scope.app.dev && type) {
    assertType(scope.config, types.object({ [key]: type }), "Config does not match the type");
  }
  const configValue = scope.config[key];
  return configValue === undefined ? getDefault(type)?.() : configValue;
}
