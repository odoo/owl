import { OwlError } from "./owl_error";
import { PluginConstructor, PluginManager } from "./plugin_manager";
import { Scope, useScope } from "./scope";
import { getDefault, types, type Optional, type StripBrands, type WithDefault } from "./types";
import { assertType } from "./validation";

// `usePlugin` returns what the plugin's `scoped` factory returns. When the
// plugin itself fits that type, the factory returns a view of the plugin (as
// `Object.create(self)` does), so the plugin's own type is used instead: it
// has the members of a subclass inheriting the factory, and is not `any` for
// an untyped `Object.create(self)` in plain JS.
export type PluginInstance<T extends PluginConstructor> = T extends {
  scoped(plugin: any, scope: Scope): infer R;
}
  ? InstanceType<T> extends R
    ? Omit<InstanceType<T>, "setup">
    : R
  : Omit<InstanceType<T>, "setup">;

export function usePlugin<T extends PluginConstructor>(pluginType: T): PluginInstance<T> {
  const scope = useScope();

  // a plugin may start a dependency given in the same list (see getDependency)
  const plugin =
    scope instanceof PluginManager
      ? scope.getDependency(pluginType)
      : scope.pluginManager.getPlugin(pluginType);
  if (!plugin) {
    throw new OwlError(`Unknown plugin "${pluginType.id}"`);
  }

  // A plugin can define a specialized, per-consumer view of itself (see
  // PluginConstructor.scoped); the view is bound to the calling scope.
  const scoped = pluginType.scoped;
  return (scoped ? scoped(plugin, scope) : plugin) as PluginInstance<T>;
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
