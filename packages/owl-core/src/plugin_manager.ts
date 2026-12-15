import { effect } from "./effect";
import { OwlError } from "./owl_error";
import { Resource } from "./resource";
import { Scope, ScopeApp, scopeStack } from "./scope";
import { STATUS } from "./status";
import { untrack } from "./computations";
import { types, type ResolveOptionalEntries, type Type } from "./types";

export interface PluginConstructor {
  new (...args: any[]): Plugin;
  id: string;
  sequence: number;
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

// An interface describes what the consumer gets, which may be a scoped view.
type PluginImplementation<T> = PluginConstructor &
  ({ scoped(plugin: any, scope: Scope): T } | { new (...args: any[]): T; scoped?: never });

export interface PluginInterface<T = any> {
  readonly key: symbol;
  readonly name: string;
  readonly validation?: Type<T>;
  provide(implementation: PluginImplementation<T>): PluginBinding;
}

export interface PluginBinding {
  readonly token: PluginInterface;
  readonly implementation: PluginConstructor;
}

export type PluginProvider = PluginConstructor | PluginBinding;

export class Plugin {
  /**
   * Declare a dependency whose implementation is chosen by the application.
   * Each call creates a distinct key, even when the names match.
   */
  static interface<T = any>(name: string): PluginInterface<T>;
  static interface<S extends object>(
    name: string,
    shape: S
  ): PluginInterface<ResolveOptionalEntries<S>>;
  static interface(name: string, shape?: object): PluginInterface {
    const token: PluginInterface = {
      key: Symbol(name),
      name,
      validation: shape && types.object(shape),
      provide: (implementation) => ({ token, implementation }),
    };
    return token;
  }

  private static _shadowId: string;
  static get id(): string {
    return this._shadowId ?? this.name;
  }
  static set id(shadowId: string) {
    this._shadowId = shadowId;
  }

  // Plugins passed to `startPlugins` are started in batches of equal sequence,
  // ascending (lower first), like Resource/Registry. Each batch's onWillStart
  // callbacks fully settle before the next batch is instantiated, so
  // foundational plugins (low sequence) are ready before later plugins even
  // run their setup. Explicit `usePlugin(X)` dependencies bypass batching and
  // start immediately.
  static sequence = 50;

  setup() {}
}

interface PluginManagerOptions {
  parent?: PluginManager | null;
  config?: Record<string, any>;
}

export class PluginManager extends Scope {
  config: Record<string, any>;
  plugins: Record<string, Plugin>;
  // An inherited binding belongs to the manager that registered it, even
  // when a child shadows the implementation's concrete id.
  private bindings: Record<symbol, { manager: PluginManager; implementation: PluginConstructor }>;

  // Resolves once all batches of plugins have started and their willStart
  // callbacks have settled. The scope transitions to MOUNTED as the last step
  // of this chain. Consumers (the root's mount(), providePlugins) await this
  // before treating the manager as ready. `willStart` itself is inherited
  // from Scope.
  ready: Promise<void> = Promise.resolve();
  private hasPendingReady = false;
  // Plugins given to `startPlugins` that are not started yet, by id (see
  // getDependency).
  private pendingPlugins = new Map<string, PluginConstructor>();
  // The plugin being started, to name it in errors.
  private startingPlugin: PluginConstructor | null = null;

  constructor(app: ScopeApp, options: PluginManagerOptions = {}) {
    super(app);
    this.config = options.config ?? {};
    this.pluginManager = this;
    this.bindings = Object.create(options.parent?.bindings ?? null);

    if (options.parent) {
      // The parent deliberately keeps NO reference to this sub manager: an
      // onDestroy callback on the parent is never removed, so a long-lived
      // parent would retain every destroyed sub manager (and all its plugin
      // instances). Whoever creates a sub manager is responsible for
      // destroying it — providePlugins ties it to its host component's
      // lifetime, and the app destroys its own manager.
      this.plugins = Object.create(options.parent.plugins);
    } else {
      this.plugins = {};
    }
  }

  destroy() {
    this.finalize((e) => console.error(e));
  }

  getPluginById<T extends Plugin>(id: string): T | null {
    return (this.plugins[id] as T) || null;
  }

  getPlugin<T extends PluginConstructor>(pluginConstructor: T): InstanceType<T> | null {
    return this.getPluginById<InstanceType<T>>(pluginConstructor.id);
  }

  private registerBinding(provider: PluginBinding | PluginInterface) {
    if (!("token" in provider)) {
      throw new OwlError(
        `Plugin interface "${provider.name}" needs an implementation. Use .provide(PluginClass).`
      );
    }
    const { token, implementation } = provider;
    const existing = this.bindings[token.key];
    if (existing?.manager === this) {
      if (existing.implementation !== implementation) {
        throw new OwlError(
          `Conflicting implementations for plugin interface "${token.name}": "${existing.implementation.id}" and "${implementation.id}"`
        );
      }
    } else {
      this.bindings[token.key] = { manager: this, implementation };
    }
    return implementation;
  }

  getBinding(token: PluginInterface) {
    const binding = this.bindings[token.key];
    if (!binding) {
      const user = this.startingPlugin ? ` (used by plugin "${this.startingPlugin.id}")` : "";
      throw new OwlError(`No implementation provided for plugin interface "${token.name}"${user}`);
    }
    return binding;
  }

  /**
   * Returns the plugin that a plugin of this manager depends on, which this
   * manager or a parent must provide. A plugin that this manager is about to
   * start is started now: otherwise, the lookup would find the one of a parent
   * manager, and the result would depend on the order of the plugins given to
   * `startPlugins`.
   */
  getDependency<T extends PluginConstructor>(pluginConstructor: T): InstanceType<T> {
    const pending = this.pendingPlugins.get(pluginConstructor.id);
    if (pending) {
      return this.startPlugin(pending) as InstanceType<T>;
    }
    const plugin = this.getPlugin(pluginConstructor);
    if (!plugin) {
      const user = this.startingPlugin ? ` (used by plugin "${this.startingPlugin.id}")` : "";
      throw new OwlError(`Unknown plugin "${pluginConstructor.id}"${user}`);
    }
    return plugin;
  }

  startPlugin<T extends PluginConstructor>(pluginConstructor: T): InstanceType<T> | null {
    if (!pluginConstructor.id) {
      throw new OwlError(`Plugin "${pluginConstructor.name}" has no id`);
    }

    if (this.plugins.hasOwnProperty(pluginConstructor.id)) {
      const existingPluginType = this.getPluginById(pluginConstructor.id)!.constructor;
      if (existingPluginType !== pluginConstructor) {
        throw new OwlError(
          `Trying to start a plugin with the same id as an other plugin (id: '${pluginConstructor.id}', existing plugin: '${existingPluginType.name}', starting plugin: '${pluginConstructor.name}')`
        );
      }
      return null;
    }

    this.pendingPlugins.delete(pluginConstructor.id);
    const previous = this.startingPlugin;
    this.startingPlugin = pluginConstructor;
    try {
      const plugin = new pluginConstructor();
      this.plugins[pluginConstructor.id] = plugin;
      plugin.setup();
      return plugin as InstanceType<T>;
    } finally {
      this.startingPlugin = previous;
    }
  }

  startPlugins(providers: PluginProvider[]): void {
    // Register all bindings before any setup can request a dependency.
    const fresh: PluginConstructor[] = [];
    for (const provider of providers) {
      const ctor = typeof provider === "function" ? provider : this.registerBinding(provider);
      if (!ctor.id || this.plugins.hasOwnProperty(ctor.id)) {
        // already started (or invalid): startPlugin throws on missing ids and
        // id conflicts, and is a no-op otherwise
        this.startPlugin(ctor);
      } else {
        fresh.push(ctor);
      }
    }
    if (!fresh.length) {
      return;
    }
    for (const ctor of fresh) {
      this.pendingPlugins.set(ctor.id, ctor);
    }
    // Sort ascending by sequence and group plugins of equal sequence into
    // batches. A batch's willStart callbacks all settle before the next batch
    // is even instantiated, so foundational (low sequence) plugins are fully
    // ready before later plugins run their setup.
    fresh.sort((p1, p2) => p1.sequence - p2.sequence);
    const batches: PluginConstructor[][] = [];
    for (const ctor of fresh) {
      const batch = batches[batches.length - 1];
      if (batch && batch[0].sequence === ctor.sequence) {
        batch.push(ctor);
      } else {
        batches.push([ctor]);
      }
    }

    // Instantiate one batch synchronously (its own scopeStack push/pop, never
    // spanning an await) and return its pending willStart promise, if any.
    const startBatch = (batch: PluginConstructor[]): Promise<unknown> | null => {
      scopeStack.push(this);
      try {
        for (const ctor of batch) {
          this.startPlugin(ctor);
        }
      } finally {
        scopeStack.pop();
      }
      const pending = this.willStart.splice(0);
      return pending.length ? Promise.all(pending.map((fn) => fn())) : null;
    };

    // Chain onto a still-pending `ready` (re-entrant call, e.g. a plugin added
    // to a Resource while startup is in flight) so new plugins wait for the
    // previous batches.
    let chain: Promise<unknown> | null = this.hasPendingReady ? this.ready : null;
    // Publish `ready` before starting anything: the first batch may start
    // synchronously, and its plugins must already see the promise covering all
    // the batches of this call (not a stale, already resolved one).
    let resolveReady!: (value: void | PromiseLike<void>) => void;
    const ready = (this.ready = new Promise<void>((resolve) => (resolveReady = resolve)));
    for (const batch of batches) {
      if (chain) {
        // Later batches are instantiated inside the previous batch's `then` so
        // that a rejection skips them entirely.
        chain = chain.then(() => startBatch(batch));
      } else {
        // No async work pending so far: start the batch synchronously.
        chain = startBatch(batch);
      }
    }
    if (!chain) {
      if (this.status < STATUS.MOUNTED) {
        // Fast path: no async init, transition synchronously so consumers that
        // read `status` right after `startPlugins` see MOUNTED immediately.
        this.status = STATUS.MOUNTED;
      }
      resolveReady();
      return;
    }
    // A nested startPlugins call made by a synchronously started plugin may
    // have replaced `ready`: this call's promise is the one to wait for.
    this.ready = ready;
    this.hasPendingReady = true;
    resolveReady(
      chain.then(() => {
        if (this.status < STATUS.MOUNTED) {
          this.status = STATUS.MOUNTED;
        }
        if (this.ready === ready) {
          this.hasPendingReady = false;
        }
        // Note: no rejection handler here. On failure, `ready` stays rejected
        // and `hasPendingReady` stays true, so later startPlugins calls chain
        // onto the rejected promise and are skipped, and the error surfaces as
        // an unhandled rejection when no consumer awaits `ready`.
      })
    );
  }
}

export function startPlugins(
  manager: PluginManager,
  plugins: PluginProvider[] | Resource<PluginProvider>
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
