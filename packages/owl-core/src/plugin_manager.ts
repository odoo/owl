import { effect } from "./effect";
import { OwlError } from "./owl_error";
import { Resource } from "./resource";
import { Scope, ScopeApp } from "./scope";
import { STATUS } from "./status";
import { untrack } from "./computations";

export interface PluginConstructor {
  new (): object;
  id?: string;
  sequence?: number;
  /**
   * Optional factory producing a specialized view of the plugin for a
   * consumer scope. When defined, `usePlugin` returns
   * `scoped(plugin, scope)` instead of the plugin itself, where `scope` is
   * the caller's scope (a component node or a plugin manager). Typical use:
   * wrap async methods with `scope.run` so their results are guarded by the
   * consumer's lifetime, and expose the raw instance as an escape hatch:
   *
   * ```ts
   * class ORM extends Plugin {
   *   static scoped(self: ORM, scope: Scope): ORM {
   *     return Object.assign(Object.create(self), {
   *       read: scope.run.bind(scope, self.read),
   *     });
   *   }
   *   unscoped = this;
   *   read = async (...) => { ... };
   * }
   * ```
   *
   * Called once per `usePlugin` call — the returned view is not cached.
   * It is a static (not an instance method) so the scoped view, usually
   * created with `Object.create(plugin)`, does not inherit it.
   */
  scoped?(plugin: any, scope: Scope): object;
}

export class Plugin {
  private static _shadowId: string;
  static get id(): string {
    return this._shadowId ?? this.name;
  }
  static set id(shadowId: string) {
    this._shadowId = shadowId;
  }

  // Lower sequences start first. Explicit dependencies start on demand.
  static sequence = 50;

  setup() {}
}

interface PluginManagerOptions {
  parent?: PluginManager | null;
  config?: Record<string, any>;
}

export class PluginManager extends Scope {
  config: Record<string, any>;
  private plugins = new Map<string | PluginConstructor, object>();
  private parent?: PluginManager | null;
  private starting?: Set<PluginConstructor>;

  constructor(app: ScopeApp, options: PluginManagerOptions = {}) {
    super(app);
    this.config = options.config ?? {};
    this.pluginManager = this;

    this.parent = options.parent;
  }

  destroy() {
    this.finalize((e) => console.error(e));
  }

  getPluginById<T extends object>(id: string): T | null {
    return (this.plugins.get(id) as T) ?? this.parent?.getPluginById<T>(id) ?? null;
  }

  getPlugin<T extends PluginConstructor>(pluginConstructor: T): InstanceType<T> | null {
    if (pluginConstructor.id !== undefined)
      return this.getPluginById<InstanceType<T>>(pluginConstructor.id);
    return this.findInstance(pluginConstructor);
  }

  findInstance<C extends new () => object>(C: C): InstanceType<C> | null {
    for (const instance of this.plugins.values()) {
      if (instance instanceof C) return instance as InstanceType<C>;
    }
    // A field initializer can depend on a later provider in the same scope.
    if (this.starting) {
      for (const candidate of this.starting) {
        if (candidate === C || candidate.prototype instanceof C) {
          return this.startPlugin(candidate) as InstanceType<C>;
        }
      }
    }
    return this.parent?.findInstance(C) ?? null;
  }

  startPlugin<T extends PluginConstructor>(pluginConstructor: T): InstanceType<T> | null {
    // A plain class is its own key, even after minification. Owl 3 plugins
    // can still deliberately share a string id across scopes.
    const id = pluginConstructor.id ?? pluginConstructor;
    if (!id) {
      throw new OwlError(`Plugin "${pluginConstructor.name}" has no id`);
    }

    const existing = this.plugins.get(id);
    if (existing) {
      const existingPluginType = existing.constructor;
      if (existingPluginType !== pluginConstructor) {
        throw new OwlError(
          `Trying to start a plugin with the same id as an other plugin (id: '${id}', existing plugin: '${existingPluginType.name}', starting plugin: '${pluginConstructor.name}')`
        );
      }
      return null;
    }

    this.starting?.delete(pluginConstructor);
    const plugin = new pluginConstructor();
    this.plugins.set(id, plugin);
    this.setupInstance(plugin);
    return plugin as InstanceType<T>;
  }

  startPlugins(pluginConstructors: PluginConstructor[]): void {
    const previous = this.starting;
    const ordered = pluginConstructors
      .slice()
      .sort((a, b) => (a.sequence ?? 50) - (b.sequence ?? 50));
    this.starting = new Set(ordered);
    try {
      this.run(() => {
        for (const ctor of ordered) this.startPlugin(ctor);
      });
      if (this.status === STATUS.NEW) this.status = STATUS.MOUNTED;
    } catch (error) {
      this.destroy();
      throw error;
    } finally {
      this.starting = previous;
    }
  }
}

export function startPlugins(
  manager: PluginManager,
  plugins: PluginConstructor[] | Resource<PluginConstructor>
) {
  if (Array.isArray(plugins)) {
    manager.startPlugins(plugins);
  } else {
    manager.onDestroy(
      effect(() => {
        const pluginItems = plugins.items();
        untrack(() => manager.startPlugins(pluginItems));
      })
    );
  }
}
