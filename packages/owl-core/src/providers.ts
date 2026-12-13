import { effect } from "./effect";
import type { Resource } from "./resource";
import { Provider, readScope, useScope } from "./scope";
import { getDefault, objectType, type Optional, type StripBrands, type WithDefault } from "./types";
import { assertType } from "./validation";

export type Providers = readonly Provider[] | Resource<Provider>;

/** A resource can contribute more classes over the lifetime of the owner. */
export function provide(classes: Providers, config?: Record<string, any>) {
  const scope = useScope();
  if ("items" in classes) {
    effect(() => scope.provide(classes.items(), config));
  } else {
    scope.provide(classes, config);
  }
}

// A named view can itself be called "scoped".
type Injected<C extends Provider> = C extends { scoped: { isTemplate: true } }
  ? InstanceType<C>
  : C extends { scoped(...args: any[]): infer T }
    ? T
    : InstanceType<C>;

export function use<C extends Provider>(C: C): Injected<C> {
  const scope = readScope();
  const instance = scope.resolve(C);
  const provider = instance.constructor as Provider;
  return (
    typeof provider.scoped === "function" && !("isTemplate" in provider.scoped)
      ? provider.scoped(instance, scope.capture())
      : instance
  ) as Injected<C>;
}

export function useConfig<T = any>(key: string): T;
export function useConfig<T>(key: string, type: WithDefault<T>): T;
export function useConfig<T>(key: string, type: Optional<T>): T | undefined;
export function useConfig<T>(key: string, type: T): StripBrands<T>;
export function useConfig(key: string, type?: any): any {
  const scope = readScope();
  if (scope.app.dev && type) {
    assertType(scope.config, objectType({ [key]: type }), "Config does not match the type");
  }
  const configValue = scope.config[key];
  return configValue === undefined ? getDefault(type)?.() : configValue;
}
