import type { Template } from "@odoo/owl-compiler";
import { version } from "./version";
import { ComponentConstructor } from "./component";
import { ComponentNode } from "./component_node";
import { GetProps } from "./props";
import { makeAbortError, provide, Providers, proxy, Scope, toRaw } from "@odoo/owl-core";
import { insert, mountTree } from "./rendering/content";
import { nodeErrorHandlers } from "./rendering/error_handling";
import { TemplateSet, TemplateSetConfig } from "./template_set";
import { validateTarget } from "./utils";

type ComponentInstance<C extends ComponentConstructor> = C extends new (...args: any) => infer T
  ? T
  : never;

export type MountTarget = HTMLElement | ShadowRoot;

type Position = "first-child" | "last-child";

export interface MountOptions {
  position?: Position;
  // If set, the root is inserted immediately before this node inside `target`
  // (ignoring `position`).
  afterNode?: Node | null;
}

interface RootConfig<P> {
  props?: P;
  scope?: Scope;
}

// Internal-only options (e.g. for sub-roots)
interface SubRootConfig<P> extends RootConfig<P> {
  onError?: (error: any, finalize: Function) => void;
}

export interface AppConfig extends TemplateSetConfig {
  name?: string;
  providers?: Providers;
  config?: Record<string, any>;
  test?: boolean;
}

let hasBeenLogged = false;

const apps = new Set<App>();
const prepared = /* @__PURE__ */ Promise.resolve();

declare global {
  interface Window {
    __OWL_DEVTOOLS__: {
      apps: Set<App>;
      toRaw: typeof toRaw;
      proxy: typeof proxy;
    };
  }
}

interface Root<T extends ComponentConstructor> {
  readonly node: ComponentNode | null;
  promise: Promise<ComponentInstance<T>>;
  readonly prepared: boolean;
  readonly destroyed: boolean;
  prepare(): Promise<void>;
  mount(target: MountTarget, options?: MountOptions): Promise<ComponentInstance<T>>;
  destroy(): void;
}

export class App extends TemplateSet {
  static validateTarget = validateTarget;
  static apps = apps;
  static version = version;

  name: string;
  roots: Set<Root<any>> = new Set();
  scope: Scope;
  destroyed = false;

  constructor(config: AppConfig = {}) {
    super(config);
    if (typeof window !== "undefined") {
      window.__OWL_DEVTOOLS__ ||= { apps, toRaw, proxy };
    }
    this.name = config.name || "";
    if (config.test) this.dev = true;
    this.scope = new Scope(this, undefined, config.config);
    try {
      if (config.providers) this.scope.run(provide, config.providers);
    } catch (error) {
      this.destroy();
      throw error;
    }
    apps.add(this);
    if (this.dev && !config.test && !hasBeenLogged) {
      console.info(`Owl is running in 'dev' mode.`);
      hasBeenLogged = true;
    }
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
    const subConfig = config as SubRootConfig<any>;
    let node: ComponentNode | null = null;
    let template: Template | undefined;
    let failed = false;
    let mounted = false;
    try {
      const root = new ComponentNode(this, subConfig.scope ?? this.scope);
      template = root.initComponent(Root, props);
      node = root;
    } catch (e) {
      failed = true;
      reject(e);
    }

    // During initial insertion an unhandled render error rejects the root.
    if (node) {
      const handlers = nodeErrorHandlers.get(node) ?? [];
      if (subConfig.onError) handlers.unshift(subConfig.onError);
      handlers.unshift((_, finalize) => {
        // Finalization can report a second failure from a cleanup before
        // reject() gets the original error. Only the first handler wins.
        if (failed) return;
        failed = true;
        reject(finalize());
      });
      nodeErrorHandlers.set(node, handlers);
    }

    let destroyed = false;
    const prepare = (): Promise<void> => {
      if (failed) return promise;
      if (!destroyed && template) {
        try {
          const render = template;
          template = undefined;
          node!.renderContent(render);
        } catch (e) {
          failed = true;
          reject(e);
          return promise;
        }
      }
      return failed ? promise : prepared;
    };

    const mount = (target: MountTarget, options: MountOptions = {}): Promise<any> => {
      if (destroyed || failed) {
        return promise;
      }
      App.validateTarget(target);
      const insertRoot = () => {
        const n = node!;
        if (destroyed || this.destroyed || n.mounted || n.isDestroyed()) {
          return;
        }
        App.validateTarget(target);
        let ref: Node | null = null;
        if (options.afterNode !== undefined) {
          ref = options.afterNode;
        } else if (options.position === "first-child") {
          ref = target.firstChild;
        }
        insert(n.content!, target, ref);
        mountTree(n);
        nodeErrorHandlers.get(n)!.shift(); // Drop the temporary mount rejection handler.
        mounted = true;
        resolve(n.instance as ComponentInstance<T>);
      };
      prepare().then(insertRoot).catch(reject);
      return promise;
    };

    const root = {
      node,
      get prepared() {
        return !!node?.content;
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
        template = undefined;
        this.roots.delete(root);
        if (!mounted && !failed) {
          // A root can be prepared and discarded without anyone awaiting mount.
          promise.catch(() => {});
          reject(makeAbortError());
        }
        node?.destroy();
      },
    };
    this.roots.add(root);
    return root;
  }

  destroy() {
    for (let root of this.roots) {
      root.destroy();
    }
    this.scope.destroy();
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
  try {
    const root = app.createRoot(C, config);
    return await root.mount(target, config);
  } catch (error) {
    app.destroy();
    throw error;
  }
}
