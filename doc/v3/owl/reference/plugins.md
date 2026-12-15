# Plugins

## Overview

Plugins are self-contained units of shared state and logic. They replace Owl 2's
`env` and services with a more type-safe and composable approach.

A plugin can hold reactive state (signals, computed values), perform side effects,
depend on other plugins, and be shared across a component subtree or the entire
application. Plugins have a simple lifecycle: `setup` then `destroy`.

In Owl 3, plugins are the architectural units of an application: the state,
the data and the logic that changes them belong to plugins (a session, an ORM,
the model of a view, a notification center, ...). Components are the
presentation of these units: they display the state of the plugins they use,
forward user actions to plugin methods, and only keep their own UI state (an
open dropdown, the draft of an input). So designing an Owl application starts
with its plugins.

```js
class Clock extends Plugin {
  value = signal(0);

  setup() {
    const interval = setInterval(() => {
      this.value.set(this.value() + 1);
    }, 1000);
    onWillDestroy(() => clearInterval(interval));
  }
}
```

## Defining a Plugin

A plugin is a class that extends `Plugin`. It can define reactive state as
class fields and use `setup()` for initialization:

```js
class NotificationManager extends Plugin {
  notifications = signal.Array([]);

  add(message) {
    this.notifications().push({ id: Date.now(), message });
  }

  dismiss(id) {
    const list = this.notifications();
    const index = list.findIndex((n) => n.id === id);
    if (index >= 0) {
      list.splice(index, 1);
    }
  }
}
```

Each plugin class has a `static id` property used as a unique identifier.
It defaults to the class name, but can be set explicitly:

```js
class MyPlugin extends Plugin {
  static id = "my-custom-id";
}
```

## Using a Plugin

The `usePlugin()` function imports a plugin instance. It can be used in component
class fields or in the `setup()` method:

```js
class App extends Component {
  static template = xml`
    <div>
      <t t-foreach="this.notifications.notifications()" t-as="n" t-key="n.id">
        <div t-out="n.message" t-on-click="() => this.notifications.dismiss(n.id)"/>
      </t>
    </div>`;

  notifications = usePlugin(NotificationManager);
}
```

The return value is the plugin instance with full type information (minus the
`setup` method). Any reactive values on the plugin (signals, computed) are
tracked automatically when read during a component render.

### Scoped plugin views

A plugin is a single shared instance, but each consumer has its own lifetime.
A plugin can define a static `scoped` factory to hand each consumer a
specialized view of itself, bound to that consumer's scope. When it is
defined, `usePlugin` returns `scoped(plugin, scope)` instead of the shared
instance, where `scope` is the caller's scope (the component node, or the
plugin manager when called from another plugin).

The typical use is to wrap async methods with `scope.run`, so that a call
made by a component is automatically cancelled (rejects with an `AbortError`)
if the component is destroyed while the call is in flight:

```ts
class ORM extends Plugin {
  static scoped(self: ORM, scope: Scope): ORM {
    return Object.assign(Object.create(self), {
      read: scope.run.bind(scope, self.read),
    });
  }

  // escape hatch: the shared, unguarded instance
  unscoped = this;

  read = async (model, ids) => {
    /* ... rpc ... */
  };
}

class Customer extends Component {
  orm = usePlugin(ORM);

  async someMethod() {
    // guarded: rejects with an AbortError if this component is
    // destroyed before the call resolves
    const data = await this.orm.read("res.partner", [3]);
  }

  async someOtherMethod() {
    // unguarded: resolves regardless of this component's lifetime
    const data = await this.orm.unscoped.read("res.partner", [3]);
  }
}
```

Building the view with `Object.create(plugin)` keeps it cheap: it only
carries the overridden members and inherits everything else (including any
reactive state) from the shared instance. The factory runs once per
`usePlugin` call, so each consumer gets a view bound to its own scope.

Owl calls `scoped` on the resolved implementation, including when a child
shadows a plugin. For a concrete class, TypeScript types `usePlugin` as the
instance without `setup`. Use a plugin interface to describe a different
public view. See [Scope](./scope.md) for the cancellation model of `scope.run`.

## Providing Plugins

### App-level plugins

Pass a `plugins` array when mounting the application. These plugins are
available to all components:

```js
await mount(RootComponent, document.body, {
  plugins: [NotificationManager, RouterPlugin],
});
```

### Component-level plugins

Use `providePlugins()` in a component's `setup()` to make plugins available
only to that component and its descendants:

```js
class FormView extends Component {
  static template = xml`<FormRenderer/>`;

  setup() {
    providePlugins([FormModel, FormValidator]);
  }
}
```

Plugins provided at the component level are destroyed when the component is
destroyed.

## Plugin Dependencies

A plugin can depend on other plugins by calling `usePlugin()` in its class
fields or `setup()`. Like in a component, the dependency must be provided, with
the plugin itself or by a parent:

```js
class RouterPlugin extends Plugin {
  currentRoute = signal("/");

  navigateTo(url) {
    this.currentRoute.set(url);
  }
}

class ActionPlugin extends Plugin {
  router = usePlugin(RouterPlugin);

  doAction(action) {
    // ... perform action ...
    this.router.navigateTo("/result");
  }
}
```

```js
mount(Root, document.body, { plugins: [ActionPlugin, RouterPlugin] });
```

A dependency given in the same list is started first, whatever the order of the
list: if both are given to the same `providePlugins`, `ActionPlugin` gets that
`RouterPlugin`, even when a parent also provides one. A dependency that is not
provided anywhere is an error (`Unknown plugin "RouterPlugin"`).

## Plugin Interfaces

A library can declare the API it needs and let the application choose the
plugin that implements it. For example, an editor needs to read and write
files. The library exports a single interface and uses it like a plugin class.

```js
import { Plugin, t, usePlugin } from "@odoo/owl";

export const FileStorage = Plugin.interface("FileStorage", {
  read: t.function([t.string()], t.promise(t.string())),
  write: t.function([t.string(), t.string()], t.promise()),
});

export class Editor extends Plugin {
  storage = usePlugin(FileStorage);

  async open(path) {
    this.content = await this.storage.read(path);
  }
}
```

The application imports `FileStorage` and binds it to a plugin with
`FileStorage.provide(...)`. The plugin itself needs no special declaration.

```js
class BrowserStorage extends Plugin {
  async read(path) {
    return localStorage.getItem(path) ?? "";
  }

  async write(path, content) {
    localStorage.setItem(path, content);
  }
}

await mount(Root, document.body, {
  plugins: [Editor, FileStorage.provide(BrowserStorage)],
});
```

This also registers `BrowserStorage`. Calls to `usePlugin(BrowserStorage)`
and `usePlugin(FileStorage)` share one underlying instance, even if several
interfaces use that implementation. The usual startup order, cleanup and
[scoped views](#scoped-plugin-views) apply.

- Each call to `Plugin.interface` creates a unique key. Import the library's
  exported interface. The name is only used in error messages.
- A missing implementation throws when the interface is used. Registering two
  different implementations for the same interface in one scope also throws.
- A component can override the binding for its subtree with
  `providePlugins([FileStorage.provide(MemoryStorage)])`. Inherited bindings
  keep their original instance until explicitly overridden.

The shape is optional. When supplied, it gives TypeScript the return type of
`usePlugin(FileStorage)` and lets Owl check the view in dev mode. Extra members
are allowed. As with other [type validators](./types_validation.md),
`t.function` checks that the member is callable at runtime. Its parameter and
return types are checked by TypeScript.

For an existing TypeScript API, use `Plugin.interface<FileStorageAPI>("FileStorage")`.
This checks the implementation passed to `.provide()` at compile time only.
Use `Plugin.interface("FileStorage")` for an untyped interface.

## Configuration

Plugins can read configuration values using the `useConfig()` hook. Config
is passed as the second argument to `providePlugins()`, or in the `mount()`
options:

```js
class ApiPlugin extends Plugin {
  baseUrl = useConfig("apiBaseUrl", t.string());
  timeout = useConfig("apiTimeout", t.number().optional(5000));

  setup() {
    // use this.baseUrl and this.timeout
  }
}
```

A config key is made optional with
[`.optional()`](types_validation.md#optionalvalue) on its type. In dev mode,
the type validator (second argument) is used to check the value. A default
value can be declared in the type with
[`.optional(value)`](types_validation.md#optionalvalue).

Providing config at app level:

```js
await mount(RootComponent, document.body, {
  plugins: [ApiPlugin],
  config: { apiBaseUrl: "https://api.example.com" },
});
```

Or at component level:

```js
setup() {
  providePlugins([ApiPlugin], { apiBaseUrl: "/api" });
}
```

## Plugin Shadowing

A child `providePlugins` can override a parent plugin by providing a plugin
with the same `id`. This is useful to customize behavior for a subtree:

```js
class ThemePlugin extends Plugin {
  static id = "theme";
  color = "blue";
}

class DarkThemePlugin extends Plugin {
  static id = "theme"; // same id — shadows ThemePlugin
  color = "dark-blue";
}

class DarkSection extends Component {
  setup() {
    providePlugins([DarkThemePlugin]);
  }
}
```

Components inside `DarkSection` will get `DarkThemePlugin` when calling
`usePlugin(ThemePlugin)`, while components outside still get the original.

## Resources

Plugins can define `Resource` fields — ordered collections that components
can contribute to. Items are automatically removed when the contributing
component is destroyed:

```js
class SystrayPlugin extends Plugin {
  items = new Resource({ name: "systray-items" });

  display = computed(() => {
    return this.items.items();
  });
}
```

Components contribute items by calling `use()` on the resource:

```js
class MyComponent extends Component {
  systray = usePlugin(SystrayPlugin);

  setup() {
    this.systray.items.use({ label: "Settings", action: () => this.openSettings() });
  }
}
```

When `MyComponent` is destroyed, its contributed items are automatically
removed from the resource.

## Async Initialization

A plugin can load data asynchronously during startup with `onWillStart()`. The
owning `mount()` call (or `providePlugins()` owner component) waits for all
plugin `onWillStart` callbacks to settle before rendering:

```js
class SessionPlugin extends Plugin {
  user = null;

  setup() {
    onWillStart(async ({ abortSignal }) => {
      const res = await fetch("/api/session", { signal: abortSignal });
      this.user = await res.json();
    });
  }
}
```

With app-level plugins, `app.createRoot(Root).mount(...)` does not render the
root until every plugin's `onWillStart` resolves — so components can read
`this.user` during their first render.

When multiple plugins register `onWillStart`, their callbacks run in parallel.

The `abortSignal` passed to the callback is aborted if the plugin manager is
destroyed before initialization completes. Pass it to `fetch` or check
`abortSignal.throwIfAborted()` between awaits to short-circuit abandoned work.
See [Scope](./scope.md) for the full cancellation model.

## Startup Order

Sometimes a few foundational plugins must be fully loaded before other plugins
even run their `setup()` — for example, a session plugin whose data every other
plugin reads. The `static sequence` number (default: `50`, lower starts first,
like resources and registries) controls this:

```js
class SessionPlugin extends Plugin {
  static sequence = 10; // foundational: starts before the others

  setup() {
    onWillStart(async () => {
      this.user = await loadSession();
    });
  }
}
```

Plugins are started in batches of equal sequence, in ascending order. All
`onWillStart` callbacks of a batch settle before the next batch is even
instantiated, so a plugin with the default sequence can read `SessionPlugin`'s
data synchronously in its own `setup()`. Within a batch, `onWillStart`
callbacks still run in parallel.

Two things to keep in mind:

- An explicit dependency wins over sequence: calling `usePlugin(X)` starts `X`
  immediately, even if `X` has a higher sequence number.
- If an `onWillStart` callback in a batch rejects, the remaining batches are
  not started and the mount is rejected.

## Lifecycle and Cleanup

Plugins follow a simple lifecycle:

1. The plugin is instantiated
2. `setup()` is called (may register `onWillStart` for async init)
3. The plugin is active and can be used
4. On destroy, cleanup runs in reverse order (LIFO)

All reactive values (signals, computed, effects) created during `setup()` are
automatically cleaned up when the plugin is destroyed. For manual cleanup,
use `onWillDestroy()`:

```js
class WebSocketPlugin extends Plugin {
  setup() {
    this.ws = new WebSocket("wss://example.com");
    onWillDestroy(() => this.ws.close());
  }
}
```

The `useListener()`, `useEffect()`, `useImmediateEffect()` and `useOnChange()`
hooks also work inside plugins, with automatic cleanup on destroy:

```js
class KeyboardPlugin extends Plugin {
  lastKey = signal("");

  setup() {
    useListener(window, "keydown", (ev) => {
      this.lastKey.set(ev.key);
    });
  }
}
```
