import { OwlError } from "./owl_error";
import { addCleanup, currentOwner, getOwner, Owner, runCleanups, withOwner } from "./ownership";
import { STATUS, StatusValue } from "./status";
import { isPromise } from "./utils";
import { untrack } from "./computations";

export interface Provider {
  new (): object;
  scoped?: string | ((instance: any, consumer: Scope) => object);
}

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

export interface ScopeApp {
  readonly dev?: boolean;
}

export class Scope {
  // A registered class starts undefined. Null marks a constructor on the stack.
  instance?: object | null;
  private providers?: Map<Provider, Scope>;
  status: StatusValue = STATUS.NEW;
  private _controller: AbortController | null = null;
  cleanups?: Owner["cleanups"];
  private finalizing = false;

  constructor(
    readonly app: ScopeApp,
    readonly outer?: Scope,
    readonly config: Record<string, any> = outer?.config ?? {}
  ) {}

  /** One construction path for rendered instances and explicitly provided ones. */
  protected initialize(C: Provider) {
    this.instance = null;
    try {
      untrack(() =>
        this.run(() => {
          // Publish before setup so a dependency can refer back to this instance.
          this.instance = new C();
          this.setupInstance(this.instance, C);
        })
      );
    } catch (error) {
      this.finalize((e) => console.error(e));
      throw error;
    }
  }

  protected setupInstance(instance: object, C: Provider) {
    const result = (instance as { setup?(): unknown }).setup?.();
    if (isPromise(result)) {
      Promise.resolve(result).catch(() => {});
      throw new OwlError(
        `${C.name}.setup() must be synchronous. Use an async computed for data loading.`
      );
    }
  }

  /** Declare the whole group before running any field initializers. */
  provide(classes: readonly Provider[], config = this.config) {
    if (this.finalizing) throw new OwlError("Cannot provide in a destroyed scope");
    getOwner();
    const providers = (this.providers ??= new Map());
    for (const C of classes) {
      if (!providers.has(C)) providers.set(C, new Scope(this.app, this, config));
    }
    for (const C of classes) this.start(C, providers.get(C)!);
  }

  private start(C: Provider, scope: Scope) {
    if (scope.instance === null) throw new OwlError(`Circular dependency constructing ${C.name}`);
    if (!scope.instance) {
      try {
        scope.initialize(C);
        if (scope.isDestroyed()) throw new OwlError(`${C.name} was destroyed during setup`);
      } catch (error) {
        this.providers?.delete(C);
        throw error;
      }
      scope.status = STATUS.MOUNTED;
      // Register in actual construction order. Consumers release dependencies last.
      this.onDestroy(() => scope.destroy());
    }
    return scope.instance!;
  }

  /** Templates include their host. Constructors and setup look outwards. */
  resolve<C extends Provider>(C: C, includeSelf = false): InstanceType<C> {
    if (this.finalizing) throw new OwlError("Cannot resolve in a destroyed scope");
    for (let scope: Scope | undefined = this; scope; scope = scope.outer) {
      if ((scope !== this || includeSelf) && scope.instance instanceof C) {
        return scope.instance as InstanceType<C>;
      }
      if (scope.providers) {
        const exact = scope.providers.get(C);
        if (exact && exact !== this) return scope.start(C, exact) as InstanceType<C>;
        for (const [candidate, provider] of scope.providers) {
          if (provider !== this && candidate.prototype instanceof C) {
            return scope.start(candidate, provider) as InstanceType<C>;
          }
        }
      }
    }
    throw new OwlError(`No provider for ${C.name}`);
  }

  destroy() {
    this.finalize((e) => console.error(e));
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
      this.providers = undefined;
      this.status = STATUS.DESTROYED;
    }
  }

  decorate(fn: Function, hookName: string): Function {
    const instance = this.instance;
    if (this.app.dev && instance) {
      const name = `${instance.constructor.name}.${hookName}`;
      const scope = this;
      return {
        [name](...args: any[]) {
          return fn.call(instance, scope, ...args);
        },
      }[name];
    }
    return fn.bind(instance, this);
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
