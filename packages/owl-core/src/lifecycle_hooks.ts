import { Scope, useScope } from "./scope";

// -----------------------------------------------------------------------------
//  hooks
// -----------------------------------------------------------------------------

export function onWillDestroy(fn: (scope: Scope) => void | any) {
  const scope = useScope();
  scope.onDestroy(scope.decorate(fn, "onWillDestroy") as () => void);
}
