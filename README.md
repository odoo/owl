# Owl 4

Owl is a JavaScript framework for building user interfaces with classes and XML
templates. This branch is an **experimental redesign**. The examples use the
`owl-4` workspace build. The migration notes compare it with
[Owl 3.0.0-beta.3](https://github.com/odoo/owl/tree/c809bec51d81568a8f3be8f51573934e056343f5).

## Overview

Owl 3 uses signals to decide when to render a component again. Owl 4 uses
signals to update the parts of the DOM that depend on them. A component sets
up its bindings once. Changing a count can now update a single text node
without running the surrounding template again.

```js
import { computed, mount, signal, xml } from "@odoo/owl";

class Counter {
  count = signal(0);
  double = computed(() => this.count() * 2);

  static template = xml`
    <button t-on-click="this.increment">Add one</button>
    <p>Twice the count is <t t-out="this.double()"/></p>`;

  increment() {
    this.count.set(this.count() + 1);
  }
}

await mount(Counter, document.body);
```

Four concepts do most of the work. A **signal** stores a value, a **computed**
derives one, an **effect** acts on the values it reads, and a **scope** owns
work until it is time to clean up.

| In Owl 3                                       | In Owl 4                                                                                    |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Extend `Component` or `Plugin`                 | Write a plain class with zero, one or several views. Keep `setup()` for extensions.         |
| Register a plugin to share state               | A descendant can ask for its enclosing instance with `use(Counter)`.                        |
| Pass `count="this.count()"` and expect updates | Pass `count="this.count"` for a live signal. The call with `()` captures the initial value. |
| Fetch in `onWillStart` or `asyncComputed`      | Read a lazy `computed(async () => …)` inside `Loading`.                                     |
| Coordinate work with mount and patch hooks     | Read a DOM ref in an effect and return a cleanup function.                                  |

The most important migration question is **when should this expression run?**
Here are three ways to use the same counter in a template.

```xml
<span t-out="this.count()"/>            <!-- Update the text whenever count changes -->
<Editor initial="this.count()"/>        <!-- Give the editor a starting value -->
<Label value="() => this.count()"/>     <!-- Let the label read the current value -->
```

[Dependency injection](#dependency-injection-and-views) ·
[Props](#props-and-readers) · [Templates](#templates-and-lists) ·
[Lifecycle](#rendering-and-lifetimes) · [Async](#async-data-and-errors) ·
[Other API changes](#other-api-changes)

## Dependency injection and views

### Share an instance through markup

Suppose a toolbar displays a selection count and a button elsewhere changes
it. In Owl 3 you might define a plugin, assign it an ID, register it and call
`usePlugin`. In Owl 4 the surrounding `<Selection>` is enough.

```js
import { mount, signal, use, xml } from "@odoo/owl";

class Selection {
  ids = signal.Set();

  static badge = xml`
    <span><t t-out="label"/> <t t-out="this.ids().size"/></span>`;
  static clear = xml`
    <button t-on-click="() => this.ids().clear()">Clear</button>`;
}

class SelectRecord {
  selection = use(Selection);

  static template = xml`
    <button t-on-click="() => this.selection.ids().add(42)">Select #42</button>`;
}

class Screen {
  static components = { Selection, SelectRecord };
  static template = xml`
    <Selection>
      <header><Selection.badge label="'Selected'"/></header>
      <SelectRecord/>
      <footer><Selection.clear/></footer>
    </Selection>`;
}

await mount(Screen, document.body);
```

Click **Select #42** and the badge reads **Selected 1**. Click **Clear** and
it returns to **Selected 0**. Put a second `<Selection>` beside the first and
each gets its own set.

| Expression           | What it does                                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------------- |
| `<Selection>`        | Creates an instance. With no `static template`, Owl renders its default slot.                   |
| `use(Selection)`     | Finds the nearest visible instance, including a subclass. A missing provider throws `OwlError`. |
| `<Selection.badge/>` | Renders a named view of that instance. Each invocation gets its own arguments, slots and DOM.   |
| `<P.template/>`      | Renders the default template of an existing instance of `P`.                                    |

`static components` tells Owl which class a tag refers to. The
surrounding scopes determine which instance a view uses. In the badge,
`label` belongs to this invocation and `this` is the shared selection.
`this.props`, if declared, still holds the instance's original props.
Showing or removing a badge leaves the selection and other views intact.

### Share a service across the app

A service can be a plain class with no template. Register it once with
`providers`. Components and other providers use the same lookup.

```js
import { App, signal, use, useConfig, xml } from "@odoo/owl";

class Session {
  user = signal(useConfig("user"));
}

class Greeting {
  session = use(Session);
  static template = xml`<p>Hello, <t t-out="this.session.user()"/>!</p>`;
}

const app = new App({ providers: [Session], config: { user: "Ada" } });
await app.createRoot(Greeting).mount(document.body);
```

Every root of this app shares the session. For a single root,
`mount(Greeting, target, { providers: [Session], config: { user: "Ada" } })`
works too.

### Override a service for one subtree

Add this example to the previous one. The first greeting still says **Hello,
Ada!** while the preview says **Hello, Guest!**. The consumer stays unchanged.

```js
import { provide } from "@odoo/owl";

class Preview {
  static components = { Greeting };
  static template = xml`<aside><Greeting/></aside>`;

  setup() {
    provide([Session], { user: "Guest" });
  }
}

await app.createRoot(Preview).mount(document.body);
```

The preview owns its session and releases it on destruction. You can also
provide a subclass such as `class TestSession extends Session {}` to replace
the implementation for a test.

### Lookup and initialization rules

- Replace `plugins` with `providers`, `providePlugins` with `provide`, and
  `usePlugin` with `use`. Class identity replaces plugin IDs. Call these
  hooks in a field initializer or synchronous `setup()`. Only rendered
  instances receive props.
- Search from the nearest scope outwards. Within a scope, a visible instance
  wins, then an exact registration, then the first registered subclass.
  An instance can look up the provider it shadows during construction or
  `setup()`. A named view can use its own host.
- Owl declares the entire provider group before starting it in order. A
  dependency can start a later provider immediately. Drop plugin sequence
  numbers. An instance becomes available once its constructor returns.
  Move a circular lookup from a field into `setup()` if it needs that instance.
- Components can now call `useConfig(key, type?)` just like services. A second argument
  to `provide` supplies configuration to that group. A `Resource` of classes
  works with both registration APIs. Additions start once per scope and
  removal leaves an existing instance alive until scope disposal.
- `static scoped(instance, consumerScope)` can customize what each `use` call
  returns. Named views always use the underlying instance.

## Props and readers

Owl 3 propagated new values to existing children. Owl 4 evaluates each
argument **once per invocation** and passes the result unchanged. The child
chooses when to call a function. This rule also covers named views, template
calls, slot metadata and slot arguments.

| Parent passes                    | Child reads          | Result                                 |
| -------------------------------- | -------------------- | -------------------------------------- |
| `value="this.count()"`           | `this.props.value`   | Initial number                         |
| `value="this.count"`             | `this.props.value()` | Live value with access to `.set()`     |
| `value="() => this.count()"`     | `this.props.value()` | Live value without exposing the setter |
| `value="() => this.count() * 2"` | `this.props.value()` | Expression evaluated on each call      |
| `value="this.double"`            | `this.props.value()` | Shared, cached computed result         |

For example, the counter can delegate its display to this child using
`<Label value="this.double"/>` after adding `Label` to `static components`.

```js
import { useProps, xml } from "@odoo/owl";

class Label {
  props = useProps(["value"]);
  static template = xml`<span t-out="this.props.value()"/>`;
}
```

- `useProps()` returns a shallow, frozen snapshot with a null prototype.
  Objects, signals and proxies keep their identity. Destructuring a reader
  is safe. Calling it once in `setup()` captures its value at that moment.
- Pass an array of keys or a schema to select props. Defaults are evaluated
  once per declaration per instance. Use `t.function()` for a reader and
  `t.signal()` for a writable signal. A `t-props` spread captures the keys and
  values at construction. Explicit attributes win.
- Remove `useProps.static`, `.signal` and `.alike`. Pass the signal directly.
  The supported suffixes are `.bind` and `.translate`, one at a time.
  For example, `save.bind="this.save"` keeps the method receiver.

## Templates and lists

`xml` returns a template function. The first use compiles it with the app's
translation and directive settings. Owl caches it per app and keeps inline
references local. Strings such as `static template = "my.Screen"` still
resolve through the app's template registry or `getTemplate` callback.

**Pass locals explicitly to `t-call`.** In Owl 3 a called template could see
the caller's loop variables and `t-set` names. In Owl 4 each call starts with
its own arguments. For example, a row can pass a live label to a template.

```xml
<templates>
  <t t-name="List">
    <t t-foreach="this.rows()" t-as="row" t-key="row.id">
      <t t-call="Label" text="() => row.label"/>
    </t>
  </t>
  <t t-name="Label">
    <span t-out="text()"/>
  </t>
</templates>
```

- **Keys define lifetime.** Moving a row preserves its DOM, instances and
  subscriptions. Replacing the record under the same key updates the row
  variable. The reader above follows that replacement. Passing `text="row.label"`
  would keep the old label. Change a key to reset local state. Switching a
  dynamic component class also creates a fresh instance.
- **Locals are lexical.** A `t-set` expression runs on demand. It can shadow
  an earlier name and read its previous binding. Assignments inside a branch
  or iteration stay there. Use a computed for a total across rows.
- **Call context.** By default, `t-call` keeps the caller's `this`. In Owl 3
  beta 3, `t-call-context="row"` exposes the fields of `row` as local
  variables. In Owl 4 it sets `this` to `row`. Read `this.label` in the
  called template, or pass `label="row.label"` on the call to use `label`.
- **Bodies and slots.** The lazy body rendered by `t-out="0"` retains the
  caller's locals. Nested calls must forward arguments and bodies explicitly.
  A slot retains the caller's `this` and locals, while the insertion site
  supplies providers and error handling. Dynamic calls and slots are keyed
  by name.
- **Handlers keep their lexical bindings.** A `t-model` expression resolves
  its target where it is used, so it can follow a different signal over time.
  For ordered portals, pass a position reader such as
  `<Portal target="'#toolbar'" position="() => row_index">…</Portal>`.
  Reordering moves the existing content. Changing targets recreates it.

## Rendering and lifetimes

The compiler builds a static DOM prototype on first use and clones it with
`cloneNode(true)`. It installs handlers, refs and reactive bindings directly.
The BlockDOM tree, component render fibers and animation-frame patch pass
are gone. Text and attribute bindings can be grouped, so keep expressions
pure. Only changed values reach the DOM.

Owl calls `new C()` without a node argument and constructs children depth first.
Field initializers and the optional, patchable `setup()` run once per instance,
outside tracking. Returning a promise from `setup()` throws. Ordinary updates
batch in a microtask, with render effects running before queued user effects.
Owl updates structural regions before affected descendants, so a disappearing
`t-if` can release its children before they read invalid data.

### Migrating lifecycle hooks

| Owl 3                              | Owl 4                                                                                                        |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `onWillStart`, `onWillUpdateProps` | Read a computed in the template. For an external subscription, read its inputs in an effect.                 |
| `onMounted`, `onWillUnmount`       | Observe a `signal.ref()` in an effect and return cleanup. DOM removal happens before cleanup.                |
| `onWillPatch`, `onPatched`         | Follow the specific reactive values or element refs involved. There is no component-wide patch cycle.        |
| `onWillDestroy`                    | Register `onCleanup(() => …)` during setup.                                                                  |
| `useEffect`, `useImmediateEffect`  | Call `effect` or `immediateEffect` directly. Both run immediately. Only the latter reruns during each write. |

For example, an observer should follow the lifetime of the element it observes.

```js
import { effect, signal, xml } from "@odoo/owl";

class Panel {
  element = signal.ref();
  width = signal(0);
  static template = xml`
    <div t-ref="this.element">Width: <t t-out="this.width()"/></div>`;

  setup() {
    effect(() => {
      const element = this.element();
      if (!element) return;
      const observer = new ResizeObserver(([entry]) => this.width.set(entry.contentRect.width));
      observer.observe(element);
      return () => observer.disconnect();
    });
  }
}
```

The ref starts at `null` and is published on first visible insertion. A keyed
move preserves it. A replacement disconnects the old observer before starting
the next one. Capture the element in the closure if cleanup needs it.

**Reads determine dependencies. Creation determines lifetime.** A scope
owns the work created during setup. Each effect run owns its nested effects,
registrations and cleanup until it reruns, suspends or is disposed. Cleanup
runs in reverse registration order. `untrack(fn)` suppresses subscriptions
while preserving ownership. Use `onCleanup` synchronously, before any
`await`. Neither tracking nor ownership continues implicitly after an `await`.

## Async data and errors

A computed can return a promise. It starts on first read and exposes the
resolved value directly. Put `Loading` around the smallest part of the screen
that should appear together.

```js
import { computed, getAbortSignal, Loading, signal, xml } from "@odoo/owl";

class RecordDetails {
  static components = { Loading };
  id = signal(1);
  record = computed(async () => {
    const response = await fetch(`/records/${this.id()}`, { signal: getAbortSignal() });
    if (!response.ok) throw new Error("Could not load record");
    return response.json();
  });

  static template = xml`
    <Loading>
      <t t-set-slot="fallback">Loading record…</t>
      <h1 t-out="this.record().name"/>
    </Loading>`;
}
```

Read dependencies and call `getAbortSignal()` before the first `await`.
Changing `id` invalidates the old request. Owl aborts work that uses the
signal and ignores obsolete results and errors. Keep computed getters pure.
Creating effects or acquiring owned resources in a getter throws, even
inside `untrack`.

### What happens when the value is pending?

| Read site                                    | Behavior                                                                   |
| -------------------------------------------- | -------------------------------------------------------------------------- |
| Template binding inside `Loading`            | Show the nearest fallback on first load and refresh. Retry when ready.     |
| Template binding outside `Loading`           | Raise `OwlError`.                                                          |
| Another computed or an effect                | Suspend the computation, release partial effect work and retry when ready. |
| Event handler, setup or eager child argument | Raise `OwlError`. Owl cannot safely replay a click or constructor.         |

A subtle migration trap is `<Editor record="this.record()"/>`. Even inside
`Loading`, evaluating that argument happens outside tracking. Pass
`record="this.record"` and call `this.props.record()` in the child's template.
If construction itself needs the result, gate the child with
`t-if="this.record()"` and pass the ready value. Key the child by record ID
if each record needs a fresh editor.

- **Refresh.** Use `signal.trigger(this.record)` to invalidate a computed.
  This returns no readiness promise. The separate `asyncComputed` API,
  including `initial`, `loading()`, `error()`, `refresh()`, `currentPromise()`
  and `dispose()`, is gone.
- **Visibility.** `Loading` replaces `Suspense`. While waiting, it detaches
  the default slot and its portals, preserving DOM, refs, state and active
  subscriptions. Independent bindings can start requests together. Owl
  restores the content when all waiting bindings resolve or leave the tree.
  Omitting the fallback leaves an empty position.
- **Errors.** A rejected computed throws on read. `onError` and
  `ErrorBoundary` also receive failures from owned effects, cleanup, template
  events and `useListener`. Return or await promises in handlers so Owl can
  observe failures. Late rejections from disposed hosts or superseded effect
  runs are ignored. Returning from a synchronous `onError` handles the error.
  Throw to propagate it. Clearing an `ErrorBoundary`'s error signal to `null`
  recreates its content. A failing fallback propagates outwards. An unhandled
  failure rejects the initial mount or tears down a mounted app.

## Other API changes

- **Roots.** `app.scope` replaces `app.pluginManager`. Use
  `app.createRoot(C, { scope })` to inherit dependency lookup. The root
  still has its own lifetime and error handling. `root.prepare()` builds a
  detached tree and starts reads. `mount()` resolves after insertion, possibly
  with a fallback visible. Destroying a root before mounting completes
  rejects its mount promise with `AbortError`.
- **Scopes.** Replace access to `this.__owl__` and `STATUS` with `useApp()`,
  `useScope()`, `scope.isDestroyed()` or a DOM ref, depending on the question.
  In ordinary code outside a scope, `getScope()` returns `null`. Capture
  dependencies during setup. An effect run owns cleanup but does not itself
  provide an injection context. `Resource.use()` and `Registry.use()` now
  also work inside effects. Cleanup removes exactly the registration made
  by that run.
- **Reactive reads.** Signals and computed values support `value.peek()`
  to read the current value without subscribing. Use `untrack(fn)` to
  suppress tracking across several reads. With a collection signal,
  `items.peek().length` still tracks the array's length. Use
  `untrack(() => items().length)` to skip both subscriptions.
- **Collections.** Collection signals such as `signal.Array` stay shallow and
  preserve inserted object identity. A deep `proxy` wraps nested objects on
  read. Both views of a collection share tracking. Map `has(k)` tracks
  membership, `get(k)` tracks the value, and `size` and `keys()` track key
  changes. Iterating values or entries subscribes to the whole map.
- **Types.** Use `ComponentConstructor` for renderable classes and
  `Provider` or `Providers` for injection. Remove imports of `PluginConstructor`,
  `PluginInstance` and the `AsyncComputed*` types. `t.component()` accepts
  plain classes. Both `markup()` and `t.string().optional(...)` accept
  primitive strings and boxed `String` objects.
- **Compiler compatibility.** As in Owl 3 beta 3, the compiler rejects
  unknown or misplaced directives. Replace `t-esc` with `t-out` to avoid a
  compile error. Template expressions support `instanceof`, `typeof(...)`
  and numeric literals such as `10_000`, `1e3`, `0x1F`, `0b101` and `10n`.
- **Compiled templates.** The public `blockDom` API and `t-call-block` are
  gone. Use templates and slots for reusable content. **Recompile all Owl 3
  templates.** Generated functions now return DOM nodes or ranges. Run
  `npm run compile_templates -- path/to/xml -o templates.js` and use
  `@odoo/owl-runtime` with the generated module. Import individual templates
  for tree shaking or pass its `templates` map for named lookup. Configure
  translations and custom directives at build time for precompiled templates.

## Working with this branch

From the repository root, run `npm ci` and `npm run build` with Node.js 20+
to build the workspace packages used above. Run `npm test` for the test suite.

[Design notes](https://github.com/odoo/owl/blob/owl-4/OWL4_DESIGN.md) ·
[Rendering internals](https://github.com/odoo/owl/blob/owl-4/packages/owl-runtime/src/rendering/README.md) ·
[Benchmarks against Owl 3 and Solid](https://github.com/odoo/owl/blob/owl-4/tools/benchmark/MICRO_OPTIMIZATIONS.md) ·
[LGPL v3 license](LICENSE)
