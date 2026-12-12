import { OwlError } from "./owl_error";
import { addCleanup, currentOwner, getOwner, Owner, runCleanups, withOwner } from "./ownership";
import { STATUS, StatusValue } from "./status";
import { isPromise } from "./utils";
import type { PluginManager } from "./plugin_manager";

/** An instance lifetime is also an owner for effects created during setup. */
export function getScope(): Scope | null {
  return currentOwner instanceof Scope ? currentOwner : null;
}

/**
 * Returns the active scope. Throws if no scope is active — use this inside
 * hooks and setup functions where the caller is expected to be in a scope.
 */
export function useScope(): Scope {
  const scope = getOwner();
  if (!(scope instanceof Scope)) {
    throw new OwlError("No active scope");
  }
  return scope;
}

/**
 * What core needs from the application a scope belongs to.
 */
export interface ScopeApp {
  // undefined while the app creates its own plugin manager, which then
  // becomes its own `pluginManager` (see PluginManager)
  readonly pluginManager?: PluginManager;
  readonly dev?: boolean;
}

export abstract class Scope {
  app: ScopeApp;
  pluginManager: PluginManager;
  status: StatusValue = STATUS.NEW;
  private _controller: AbortController | null = null;
  cleanups?: Owner["cleanups"];
  private finalizing = false;

  constructor(app: ScopeApp) {
    this.app = app;
    this.pluginManager = app.pluginManager!;
  }

  protected setupInstance(instance: object) {
    const result = (instance as { setup?(): unknown }).setup?.();
    if (isPromise(result)) {
      // The returned promise may still reject after setup has failed.
      Promise.resolve(result).catch(() => {});
      throw new OwlError(
        `${instance.constructor.name}.setup() must be synchronous. Use an async computed for data loading.`
      );
    }
  }

  /**
   * Activates this scope for the duration of `fn`, invoking it with
   * the given arguments. Any code executed synchronously inside `fn` can reach
   * this scope via `useScope()`.
   *
   * If the scope is already dead when `run` is called, it throws an
   * `OwlError` (a programming error — nothing should schedule work in a
   * destroyed scope). This is deliberately *not* an AbortError.
   *
   * If `fn` returns a promise, `run` guards the await with the scope's
   * lifetime: the returned promise rejects with an AbortError if the scope
   * dies during the await. AbortError is part of the normal async workflow,
   * unlike the up-front OwlError above. This does not allocate an
   * AbortController — status checks are sufficient for guarding between awaits.
   */
  run<Args extends any[], T>(fn: (...args: Args) => T, ...args: Args): T {
    if (this.finalizing || this.status > STATUS.MOUNTED) {
      throw new OwlError("Cannot run a callback in a destroyed scope");
    }
    getOwner(); // A computed getter cannot enter a resource-owning scope.
    const result = withOwner(this, fn, ...args);
    if (isPromise(result)) {
      return this._guard(result) as T;
    }
    return result;
  }

  private async _guard<T>(p: PromiseLike<T>): Promise<T> {
    const result = await p;
    if (this.status > STATUS.MOUNTED) {
      throw makeAbortError();
    }
    return result;
  }

  /**
   * An AbortSignal tied to this scope's lifetime. If the scope is already
   * dead, returns a pre-aborted signal. Lazily allocates an AbortController
   * on first access.
   */
  get abortSignal(): AbortSignal {
    if (this.status > STATUS.MOUNTED) {
      if (!this._controller) {
        this._controller = new AbortController();
        this._controller.abort();
      }
      return this._controller.signal;
    }
    return (this._controller ??= new AbortController()).signal;
  }

  /**
   * Returns true once the scope has been destroyed, i.e. `finalize` has run:
   * the abort signal is aborted, onDestroy callbacks have executed and
   * computations are disposed.
   */
  isDestroyed(): boolean {
    return this.status >= STATUS.DESTROYED;
  }

  /**
   * Registers a callback to run when the scope is destroyed. If the scope is
   * already destroyed, the callback is invoked immediately.
   */
  onDestroy(cb: () => void): void {
    if (this.finalizing || this.isDestroyed()) {
      cb();
      return;
    }
    getOwner();
    addCleanup(this, cb);
  }

  finalize(reportError: (e: unknown) => void): void {
    if (this.finalizing || this.isDestroyed()) return;
    // onWillDestroy still sees the previous status. Guard reentrant disposal.
    this.finalizing = true;
    this._controller?.abort();
    try {
      runCleanups(this);
    } catch (e) {
      reportError(e);
    } finally {
      this.status = STATUS.DESTROYED;
    }
  }

  /**
   * Wrapper applied to lifecycle callbacks before they are stored. The base
   * implementation prepends the scope as the first argument, so every
   * lifecycle callback receives the scope it was registered in.
   * ComponentNode overrides to additionally bind `this` to the component and,
   * in dev mode, to rename the bound function so the hook shows up as
   * `ComponentName.hookName` in stack traces.
   */
  decorate(fn: Function, _hookName: string): Function {
    return fn.bind(undefined, this);
  }
}

export function isAbortError(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { name?: string }).name === "AbortError";
}

function makeAbortError(): Error {
  const err = new Error("The operation was aborted");
  err.name = "AbortError";
  return err;
}
