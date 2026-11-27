import { version } from "./version";
import { ComponentConstructor } from "./component";
import { ComponentNode } from "./component_node";
import { GetProps } from "./props";
import {
  PluginConstructor,
  PluginManager,
  proxy,
  Resource,
  startPlugins,
  STATUS,
  toRaw,
} from "@odoo/owl-core";
import { nodeErrorHandlers } from "./rendering/error_handling";
import { Fiber, MountFiber, MountOptions, RootFiber, subRootHosts } from "./rendering/fibers";
import { componentHelpers } from "./rendering/component_helpers";
import { Scheduler } from "./rendering/scheduler";
import type { Template, TemplateFunction } from "@odoo/owl-compiler";
import { TemplateSet, TemplateSetConfig } from "./template_set";
import { validateTarget } from "./utils";

// reimplement dev mode stuff see last change in 0f7a8289a6fb8387c3c1af41c6664b2a8448758f

type ComponentInstance<C extends ComponentConstructor> = C extends new (...args: any) => infer T
  ? T
  : never;

interface RootConfig<P> {
  props?: P;
}

// Internal-only options threaded into createRoot by Portal/Suspense sub-roots.
// Not part of the public RootConfig — passed via `as any` at those call sites
// and read through a cast inside createRoot.
interface SubRootConfig<P> extends RootConfig<P> {
  // overrides the root node's plugin manager so ancestor `providePlugins`
  // contributions are visible in the subtree. Defaults to app.pluginManager.
  pluginManager?: PluginManager;
  // error handler seeded on the root node so descendant errors route back into
  // the host's parent chain instead of tearing down the whole app.
  onError?: (error: any, finalize: Function) => void;
  // the component node hosting the sub-root, so the scheduler can delay
  // renders inside the sub-root while an ancestor of the host is rendering.
  host?: ComponentNode;
}

export interface AppConfig {
  name?: string;
  dev?: boolean;
  test?: boolean;
  plugins?: PluginConstructor[] | Resource<PluginConstructor>;
  config?: Record<string, any>;
  // options of the app's template set (see TemplateSetConfig)
  templates?: TemplateSetConfig["templates"];
  getTemplate?: TemplateSetConfig["getTemplate"];
  translateFn?: TemplateSetConfig["translateFn"];
  translatableAttributes?: TemplateSetConfig["translatableAttributes"];
  customDirectives?: TemplateSetConfig["customDirectives"];
  globalValues?: TemplateSetConfig["globalValues"];
}

let hasBeenLogged = false;

const apps = new Set<App>();

declare global {
  interface Window {
    __OWL_DEVTOOLS__: {
      apps: Set<App>;
      Fiber: typeof Fiber;
      RootFiber: typeof RootFiber;
      toRaw: typeof toRaw;
      proxy: typeof proxy;
    };
  }
}

import type { MountTarget } from "@odoo/owl-blockdom";

interface Root<T extends ComponentConstructor> {
  promise: Promise<ComponentInstance<T>>;
  // true once the render phase has finished. Read synchronously right after
  // prepare() to detect a fully-synchronous subtree (Suspense's no-flash fast
  // path). false while the render is still pending or not yet started.
  readonly prepared: boolean;
  // true once destroy() has been called. A destroyed root is inert: prepare()
  // and mount() become no-ops, so a teardown racing with an in-flight
  // prepare-then-mount sequence needs no guard at the call site.
  readonly destroyed: boolean;
  // Kick off rendering without a DOM target. Descendants' onWillStart fires
  // immediately and the bdom is built in memory. Idempotent — second call
  // returns the same promise. Resolves when the render phase finishes, or as
  // soon as the root is destroyed (the render phase will then never complete).
  prepare(): Promise<void>;
  // Mount the (possibly already-prepared) bdom into target, then fire
  // onMounted hooks. If prepare() was not called, mount() prepares first.
  // On a destroyed root this does nothing and the returned promise stays
  // pending: the mount was cancelled, not completed.
  mount(target: MountTarget, options?: MountOptions): Promise<ComponentInstance<T>>;
  destroy(): void;
}

if (typeof window !== "undefined") {
  window.__OWL_DEVTOOLS__ ||= { apps, Fiber, RootFiber, toRaw, proxy };
}

export class App {
  static validateTarget = validateTarget;
  static apps = apps;
  static version = version;

  /**
   * @deprecated use `TemplateSet.registerTemplate`
   */
  static registerTemplate(name: string, fn: TemplateFunction) {
    TemplateSet.registerTemplate(name, fn);
  }

  name: string;
  dev: boolean;
  templates: TemplateSet;
  scheduler = new Scheduler();
  roots: Set<Root<any>> = new Set();
  pluginManager: PluginManager;
  destroyed = false;

  constructor(config: AppConfig = {}) {
    this.name = config.name || "";
    this.dev = Boolean(config.dev || config.test);
    this.templates = new TemplateSet({
      dev: this.dev,
      templates: config.templates,
      getTemplate: config.getTemplate,
      translateFn: config.translateFn,
      translatableAttributes: config.translatableAttributes,
      customDirectives: config.customDirectives,
      globalValues: config.globalValues,
      componentHelpers,
    });
    apps.add(this);
    this.pluginManager = new PluginManager(this, { config: config.config });
    if (config.plugins) {
      startPlugins(this.pluginManager, config.plugins);
    } else {
      // No plugins provided: nothing to await, mark as MOUNTED so mount()
      // takes the sync fast path.
      this.pluginManager.status = STATUS.MOUNTED;
    }
    if (this.dev && !config.test && !hasBeenLogged) {
      console.info(`Owl is running in 'dev' mode.`);
      hasBeenLogged = true;
    }
  }

  /**
   * @deprecated use `app.templates.getTemplate`
   */
  getTemplate(name: string): Template {
    return this.templates.getTemplate(name);
  }

  /**
   * @deprecated use `app.templates.addTemplate`
   */
  addTemplate(name: string, template: string | Element | TemplateFunction) {
    this.templates.addTemplate(name, template);
  }

  /**
   * @deprecated use `app.templates.addTemplates`
   */
  addTemplates(xml: string | Document) {
    this.templates.addTemplates(xml);
  }

  createRoot<T extends ComponentConstructor>(
    Root: T,
    config: RootConfig<GetProps<ComponentInstance<T>>> = {}
  ): Root<T> {
    const props = config.props || ({} as any);
    let resolve!: (value: any) => void;
    let reject!: (reason?: any) => void;
    const promise = new Promise<any>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    let node: ComponentNode;
    let error: any = null;
    try {
      // Sub-roots (Portal/Suspense) thread their host's scope and error routing
      // in through internal config, applied before the render phase begins.
      const subConfig = config as SubRootConfig<any>;
      let pluginManager = this.pluginManager;
      if (subConfig.pluginManager) {
        pluginManager = subConfig.pluginManager;
      }
      node = new ComponentNode(Root, props, this, pluginManager, null, null);
      if (subConfig.onError) {
        nodeErrorHandlers.set(node, [subConfig.onError]);
      }
      if (subConfig.host) {
        subRootHosts.set(node, subConfig.host);
      }
    } catch (e) {
      error = e;
      reject(e);
    }

    let fiber: MountFiber | null = null;
    // Dropped once mounted: it keeps the components of the first render alive.
    let isMounted = false;
    let preparedPromise: Promise<void> | null = null;
    let resolvePrepared: (() => void) | null = null;
    let destroyed = false;

    const prepare = (): Promise<void> => {
      if (preparedPromise) {
        return preparedPromise;
      }
      if (destroyed) {
        // Destroyed before the render phase started: no fiber, and no
        // onWillStart on an already finalized component.
        return (preparedPromise = Promise.resolve());
      }
      if (error) {
        return Promise.reject(error);
      }
      fiber = new MountFiber(node, null);

      // Set up error handler. We install it at prepare() time so that errors
      // during the render phase (e.g. a descendant's onWillStart rejecting)
      // reject both `promise` (the mount result) and the prepared promise.
      let handlers = nodeErrorHandlers.get(node);
      if (!handlers) {
        handlers = [];
        nodeErrorHandlers.set(node, handlers);
      }
      handlers.unshift((_, finalize) => {
        const finalError = finalize();
        reject(finalError);
      });

      const ready = new Promise<void>((res) => {
        resolvePrepared = res;
        fiber!.onPrepared = () => res();
      });
      preparedPromise = ready;

      // Install the mount-resolve callback up front so the sync render path's
      // `if (node.mounted.length)` check sees it and registers the fiber in
      // root.mounted. Without this ordering the callback would never fire for
      // the commit-after-prepare sequence.
      node.mounted.push(() => {
        isMounted = true;
        fiber = null;
        resolve(node.component);
        handlers!.shift();
      });

      this.scheduler.addFiber(fiber);
      if (this.pluginManager.status < STATUS.MOUNTED) {
        // Plugins have pending onWillStart callbacks — await them before the
        // root renders, so plugin state is populated during first render.
        node.willStart.unshift(() => this.pluginManager.ready);
      }
      if (node.willStart.length) {
        node.initiateRender(fiber);
      } else {
        node.fiber = fiber;
        if (node.mounted.length) {
          fiber.root!.mounted.push(fiber);
        }
        try {
          fiber.render();
        } catch (e) {
          reject(e);
        }
      }
      return preparedPromise;
    };

    const mount = (target: MountTarget, options?: MountOptions): Promise<ComponentInstance<T>> => {
      if (destroyed) {
        // Inert: no target validation, no dom insertion. Committing here would
        // insert a finalized subtree into the document and flip it back to
        // MOUNTED, with nothing left to ever clean it up.
        return promise;
      }
      if (error || isMounted) {
        return promise;
      }
      App.validateTarget(target);
      prepare();
      fiber!.commit(target, options);
      return promise;
    };

    const root = {
      get prepared() {
        // counter === 0 means every descendant has rendered — the synchronous
        // signal that the render phase is done. (MountFiber.prepared is only
        // set later, when the scheduler runs complete() in the next frame.)
        return isMounted || (fiber ? fiber.counter === 0 : false);
      },
      get destroyed() {
        return destroyed;
      },
      promise,
      prepare,
      mount,
      destroy: () => {
        if (destroyed) {
          return;
        }
        destroyed = true;
        this.roots.delete(root);
        node?.destroy();
        // The scheduler drops fibers whose node is destroyed, so complete()
        // (and with it onPrepared) will never run. Resolve here instead, so
        // `await root.prepare()` does not hang forever.
        resolvePrepared?.();
      },
    };
    this.roots.add(root);
    return root;
  }

  destroy() {
    for (let root of this.roots) {
      root.destroy();
    }
    this.pluginManager.destroy();
    this.scheduler.tasks.clear();
    this.scheduler.delayedRenders = [];
    apps.delete(this);
    this.destroyed = true;
  }

  _handleError(error: any) {
    throw error;
  }
}

export async function mount<T extends ComponentConstructor>(
  C: T,
  target: MountTarget,
  config: AppConfig & RootConfig<GetProps<ComponentInstance<T>>> & MountOptions = {}
): Promise<ComponentInstance<T>> {
  const app = new App(config);
  if (app.pluginManager.status < STATUS.MOUNTED) {
    // Plugins are still starting: wait for them before building the root, so
    // the root's setup/field initializers can safely call usePlugin() — including
    // plugins that only start in a later sequence batch.
    await app.pluginManager.ready;
  }
  const root = app.createRoot(C, config);
  return root.mount(target, config) as any;
}
