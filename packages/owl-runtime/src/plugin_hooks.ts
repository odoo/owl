import {
  onWillDestroy,
  PluginConstructor,
  PluginManager,
  Resource,
  startPlugins,
} from "@odoo/owl-core";
import { getComponentScope } from "./component_node";

export { useConfig, usePlugin, type PluginInstance } from "@odoo/owl-core";

export function providePlugins(
  pluginConstructors: PluginConstructor[] | Resource<PluginConstructor>,
  config?: Record<string, any>
) {
  const node = getComponentScope();

  const manager = new PluginManager(node.app, { parent: node.pluginManager, config });
  node.pluginManager = manager;
  onWillDestroy(() => manager.destroy());

  startPlugins(manager, pluginConstructors);
}
