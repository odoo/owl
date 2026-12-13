import { OwlError } from "./owl_error";
import {
  addCleanup,
  currentOwner,
  getOwner,
  Owner,
  readOwner,
  runCleanups,
  withOwner,
} from "./ownership";
import { isPromise } from "./utils";
import { untrack } from "./computations";

export interface Provider {
  new (): object;
  scoped?: string | ((instance: any, consumer: Scope) => object);
}

/** An instance lifetime is also an owner for effects created during setup. */
export function getScope(): Scope | null {
  const owner = currentOwner && getOwner();
  return owner instanceof Scope ? owner.capture() : null;
}

/**
 * Returns the active scope. Throws if no scope is active — use this inside
 * hooks and setup functions where the caller is expected to be in a scope.
 */
export function useScope(): Scope {
  return readScope().capture();
}

// Reading injection or configuration does not expose the lifetime itself.
export function readScope(): Scope {
  const scope = getOwner();
  if (!(scope instanceof Scope)) {
    throw new OwlError("No active scope");
  }
  return scope;
}

export interface ScopeApp {
  readonly dev?: boolean;
}

const enum ScopeState {
  Active,
  Closing,
  Destroyed,
}

/** One construction path for rendered instances and explicitly provided ones. */
export function initialize<
  S extends Owner & {
    instance?: object | null;
    finalize(report: (error: unknown) => void): void;
  },
  T,
>(scope: S, C: Provider, beforeSetup?: (scope: S, C: Provider) => T) {
  scope.instance = null;
  try {
    // Construction is synchronous. Only public run() needs to guard promises.
    readOwner();
    return withOwner(scope, untrack, () => {
      // Publish before setup so a dependency can refer back to this instance.
      scope.instance = new C();
      const value = beforeSetup?.(scope, C);
      const result = (scope.instance as { setup?(): unknown }).setup?.();
      if (isPromise(result)) {
        Promise.resolve(result).catch(() => {});
        throw new OwlError(
          `${C.name}.setup() must be synchronous. Use an async computed for data loading.`
        );
      }
      return value;
    });
  } catch (error) {
    scope.finalize((e) => console.error(e));
    throw error;
  }
}

export class Scope {
  // A registered class starts undefined. Null marks a constructor on the stack.
  instance?: object | null;
  declare private providers?: Map<Provider, Scope>;
  declare private _controller?: AbortController;
  cleanups?: Owner["cleanups"];
  // Closing blocks new work immediately. Destruction completes after cleanup.
  private state = ScopeState.Active;

  constructor(
    readonly app: ScopeApp,
    readonly outer?: Scope,
    readonly config: Record<string, any> = outer?.config ?? {}
  ) {}

  // Exposing a lifetime is distinct from simply reading its context.
  capture(): Scope {
    return this;
  }

  // Provided instances inherit the scope that created them.
  get errorTarget(): Owner["errorTarget"] {
    return this.outer?.errorTarget;
  }

  /** Declare the whole group before running any field initializers. */
  provide(classes: readonly Provider[], config = this.config) {
    if (this.state !== ScopeState.Active) throw new OwlError("Cannot provide in a destroyed scope");
    readOwner();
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
        initialize(scope, C);
        if (scope.isDestroyed()) throw new OwlError(`${C.name} was destroyed during setup`);
      } catch (error) {
        this.providers?.delete(C);
        throw error;
      }
      // Register in actual construction order. Consumers release dependencies last.
      this.onDestroy(() => scope.destroy());
    }
    return scope.instance!;
  }

  /** Templates include their host. Constructors and setup look outwards. */
  resolve<C extends Provider>(C: C, includeSelf = false): InstanceType<C> {
    if (this.state !== ScopeState.Active) throw new OwlError("Cannot resolve in a destroyed scope");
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
    this.finalize((error) => {
      if (this.errorTarget) this.errorTarget.reportError(error);
      else console.error(error);
    });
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
   * AbortController — lifetime checks are sufficient for guarding between awaits.
   */
  run<Args extends any[], T>(fn: (...args: Args) => T, ...args: Args): T {
    if (this.state !== ScopeState.Active) {
      throw new OwlError("Cannot run a callback in a destroyed scope");
    }
    readOwner(); // A computed getter cannot enter a resource-owning scope.
    const result = withOwner(this, fn, ...args);
    if (isPromise(result)) {
      return this._guard(result) as T;
    }
    return result;
  }

  private async _guard<T>(p: PromiseLike<T>): Promise<T> {
    const result = await p;
    if (this.isDestroyed()) {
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
    if (!this._controller) {
      this._controller = new AbortController();
      if (this.state !== ScopeState.Active) this._controller.abort();
    }
    return this._controller.signal;
  }

  /**
   * Returns true once the scope has been destroyed, i.e. `finalize` has run:
   * the abort signal is aborted, onDestroy callbacks have executed and
   * computations are disposed.
   */
  isDestroyed(): boolean {
    return this.state === ScopeState.Destroyed;
  }

  /**
   * Registers a callback to run when the scope is destroyed. If the scope is
   * already destroyed, the callback is invoked immediately.
   */
  onDestroy(cb: () => void): void {
    if (this.state !== ScopeState.Active) {
      cb();
      return;
    }
    readOwner();
    addCleanup(this, cb);
  }

  finalize(reportError: (e: unknown) => void): void {
    if (this.state !== ScopeState.Active) return;
    this.state = ScopeState.Closing;
    this._controller?.abort();
    try {
      runCleanups(this);
    } catch (e) {
      reportError(e);
    } finally {
      if (this.providers) this.providers = undefined;
      this.state = ScopeState.Destroyed;
    }
  }
}

export function isAbortError(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { name?: string }).name === "AbortError";
}

export function makeAbortError(): Error {
  const err = new Error("The operation was aborted");
  err.name = "AbortError";
  return err;
}
