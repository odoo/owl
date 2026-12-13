# Render-once rendering

Owl instantiates each template once. When a value changes, a render effect
updates the part of the DOM that depends on it.

## Contents

A template returns a DOM node or a range of sibling nodes.

```ts
type Content = ChildNode | ContentRange;

interface ContentRange {
  mount(parent: Node, ref: Node | null): void;
  remove(): void;
  firstNode(): Node;
  lastNode(): Node;
}
```

In [content.ts](content.ts), `insert`, `remove`, `firstNode` and `lastNode`
work with either kind of content. An element or a text node stands on its
own. Multiple siblings, raw HTML, replaceable regions, keyed lists and event
catchers implement the range operations. A component site uses the content
returned by its child.

## Cloning and binding

A block is the largest static subtree the compiler can clone in one operation.
[block.ts](../../../owl-compiler/src/block.ts) tracks the subtree and the
paths to its dynamic parts during compilation. The compiler emits the paths
as local variables, resolved before any insertion can change sibling positions.
An only structural child can use a null insertion point. Other positions
get empty text anchors.

The compiler selects a factory from [template.ts](../blockdom/template.ts).
A fixed HTML tag with no static attributes or children uses `elementFactory`
to create an element in an inert document. For a larger block, `cloneTemplate`
builds a prototype on first use and returns deep clones with `cloneNode(true)`.
A dynamic tag caches one prototype per tag at that site.

When a plain `t-out` is the only child of the block root, `bindContent` can
fill the element on its first successful read. It retains the text node for
subsequent updates. Nested elements keep their text placeholders so the
entire subtree can be cloned in one operation.

For example, the compiler translates this template

```xml
<li t-att-class="{done: todo.done}"><t t-out="todo.text"/></li>
```

into code equivalent to

```js
const clone1 = elementFactory("li");
const binding1 = ctx => ctx.todo.text;
const binding2 = attribute(ctx => ({ done: ctx.todo.done }), setClass, updateClass);

function template(ctx, node) {
  const el1 = clone1();
  bindContent(el1, ctx, binding1);
  bind(el1, ctx, binding2);
  return el1;
}
```

The readers and setters are shared by all instances. Each effect keeps the
target, context and previous value for its own instance. Toggling `todo.done`
updates the class without reading the label. Event handlers and refs are
installed once. The compiler selects native or delegated listeners for
element events and passes the capture and passive options directly. A
precompiled element with a native listener can omit the delegation code.
Component and slot event catchers resolve event names at runtime.

[bindings.ts](bindings.ts) provides `bind` for one binding and `bindGroup`
for several. Attributes and properties share one effect. Text bindings share
a separate effect. A structural child ends a text group to preserve setup
order when a `t-out` renders a component. A group spanning a `t-set` receives
the context layers together so each expression reads its original locals.
Inside `Loading`, each binding runs independently. A pending read can then
suspend and retry while sibling requests start immediately.

## Owners

A root owns the application view. A `Branch` owns a replaceable range
such as a conditional branch, a keyed row or portal content. An ordinary
compiled component shares the current render owner. A parent stores its
first child owner directly. A second child promotes the pair to an ordered
set, released when the last child leaves.

[`ChildCall`](../component_node.ts) holds props and the enclosing owner during
synchronous construction. A child that only reads props and renders a label
can finish without allocating a `ComponentNode`. Its bindings keep the instance
and register directly on the enclosing owner. The call frame is cleared on
return, including when construction throws. Nested calls use separate frames.

The compiler marks a template `nodeFree` when its generated code never reads
the host argument. Events, nested components, slots, calls, globals and
template locals need that argument. Older templates without the marker
take the ordinary path. Inline templates resolve this per app after setup.

A hook can still ask for a scope at any point. Injection, configuration
and resource registration create a stable `ComponentNode` on demand. A
descendant can retain its outer context, and an event can retain its host.
An instance that acquires resources registers a finalizer on its owner.
Setup failures release partial work immediately.

Exposing a scope, installing an error boundary, publishing refs or running
a handwritten component template can require a dedicated node in the render
tree. Reading props, config or a plain injected instance does not. A scoped
provider receives the consumer's lifetime and can keep it. The renderer
tracks logical depth even when nested components share one owner, so parent
bindings still run before their descendants.

Initialization resolves the template after the constructor and before
`setup()`. Children pass that function straight to the renderer. Only a
root can defer rendering, so `createRoot` holds the function until the
first `prepare()` or destruction.

The renderer and user code share [core ownership](../../../owl-core/src/ownership.ts).
A ref belongs to the owner active while building its DOM. A render effect
belongs to that same owner. Each execution of the effect can acquire its own
resources, which expire before the next execution or on disposal. A list
creates rows under its enclosing owner so that rerunning the list effect
preserves the rows.

Refs publish once on first visible insertion, children before parents and
siblings in registration order. A prepared or hidden branch holds pending
publications until it becomes visible. A ref stays populated during a
temporary hide. If a structural update inserts a new branch under `Loading`,
the boundary publishes its refs when it decides visibility. This lets a
sibling suspend in the same update. Ordinary effects that read refs run after
render effects.

1. `remove(content)` detaches the range. Handlers for a focused input can
   still read its ref during removal.
2. `disposeTree(owner)` detaches any remote portal content and visits children
   first, then releases the owner's resources in reverse registration order.
   This clears published refs and discards unpublished ones. Queued effects
   skip their next run. A removed branch also detaches from its parent.

## Render effects and their order

A render effect is an owl-core computation with the `RENDER` flag. Render
effects are queued separately from user effects, and flushed before them, in
the same microtask: an update is visible after `await Promise.resolve()`, not
on the next animation frame.

The queue is sorted by **depth** (the nesting depth of the owner): a region
runs before what it contains. Otherwise, a child could update from a state its
parent is about to discard:

```xml
<t t-if="this.user()"><span t-out="this.user().name"/></t>
```

When `user` becomes `null`, the `t-if` runs first and disposes the span (whose
queued run is then skipped), instead of the span reading `null.name`. The order
in which effects subscribe to a signal is not enough: an effect re-subscribes
when it re-runs, which moves it after the others.

The queue orders structural work first, then leaf bindings.
Each group runs parents first. A newly queued effect joins the remaining
work at its depth. Loading boundaries run last, inside out, so an inner
fallback can itself suspend before the outer boundary decides what to show.

A render effect may cause a write to a value it just read, during its own run:
for instance, a component it creates writes it in `setup`, or an error it
triggers is handled by an `onError` (ErrorBoundary) setting a signal. owl-core
only notifies a computation that is not running, so such a write would be
lost: a render effect written to while `RUNNING` is marked `DIRTY`, and queued
again when its run ends.

## Regions

A region (`Toggle` for `t-if`, `Keyed` for `t-key` and dynamic tags, calls,
slots and components, `Out` for `t-out`) has a render effect deciding what to
show. When it changes, `replace` creates the new sub-content (in a new owner,
without tracking what the creation reads), inserts it before the current one,
then removes and disposes the current one. A region always has a sub-content (an
empty text when there is nothing to show), so it needs no anchor node.

Top-level `t-out` and outputs with fallback bodies use `Out`. A plain `t-out`
with siblings starts with a cloned text node. If the binding yields markup
or a lazy template body, the binding keeps an `Out` as its previous value and
continues driving it from the same effect. Replacing a body disposes its branch.

## Lists

The list effect reads the collection and its keys. For a proxied array it
tracks one snapshot of all positions. Writes to indices and length invalidate
that snapshot. Ordinary reads of individual indices still track those indices.
Key expressions run under tracking so a change to a record's key still
updates the list. A deep proxy exposes wrapped records and `signal.Array`
keeps the original records.

Each row owner doubles as the atom holding the loop item. Child sets, pending
ref callbacks and extra loop variables get storage on demand. `_first` shares
`_index`.

The same row path handles inline markup, components and named views.
Arguments run in the row before the component is constructed. Resources
acquired there outlive the child's setup resources. A dynamic component
can change class inside a row while the key survives.

The compiler separately checks whether the key and body can run using only
loop variables. For simple reads, the key receives the item, index, value
and last flag directly. The body receives the row and reads its atoms.
Only variables read in the body need reactive storage. For example, using
`item_index` only as the key costs no index atom.

An empty list keeps its anchor and tracks the collection. If the body needs
the template context, the first non-empty read creates a key context and a
prototype with shared getters. Each row context inherits those getters.
A symbol unique to the list identifies its row through nested loops.
The list inserts all new rows before publishing refs. Clearing releases any
contexts, removes the DOM and disposes every row. If the list occupies the
whole parent, it clears the parent in one operation and restores the anchor.

An unchanged sequence of keys only updates the row inputs. Otherwise the
list keeps its common prefix and suffix. Within the changed interval, rows
at the same index remain in place. A temporary map indexes only the other
old rows. Matching a key removes it from the map. Any remaining rows are
removed from the DOM and disposed. Placement runs backwards from the start
of the retained suffix. All retained rows receive updated inputs, including
the indices of rows shifted by an insertion or deletion.

## Components

The compiler emits one argument object at the call site. A dynamic class
builds its arguments when the keyed region creates an instance. `useProps`
selects keys, applies defaults, validates in development and returns a frozen
shallow snapshot. A child binding that calls a passed signal or reader tracks
the source directly. To wait for data before construction, read it in a
tracked structural binding such as `t-if` under `Loading`.

Construction and `setup()` are synchronous. A slot uses the caller's context
and the child as host. Components in the slot are children of that host.
Use an [effect on a ref](../../../../OWL4_DESIGN.md#dom-effects) to acquire
a DOM resource and return its cleanup from that effect.

## Loading

An async computed starts when read. If its result is pending, the render
effect stays subscribed and registers with the closest `Loading` boundary.
Resolution retries the binding. The same cleanup runs on retry and on
disposal to release the reader. A retry that suspends again registers a
new reader before the boundary decides what to show.

The boundary owns the default slot for its whole lifetime. While readers are
waiting, it detaches that range and creates the fallback in a separate owner.
Bindings keep updating the detached DOM. When all readers are ready, the
boundary disposes the fallback, restores the range and mounts any new children.
Portals follow the same visibility decision. Siblings outside the boundary
can update independently.

A root can be prepared offscreen. Mount inserts its current content, including
any fallback. Destroying an unmounted root rejects its mount promise with
`AbortError`. A render failure takes priority over cancellation. The nearest `onError` handler receives errors during rendering,
insertion, effects, events and disposal. See [error handling](../../../../OWL4_DESIGN.md#error-handling).
A pending read with no loading boundary is an `OwlError`.
See [the initialization examples](../../../../OWL4_DESIGN.md#synchronous-initialization).

## Compiled templates

Compiled component templates start with a null context and the instance as
their JavaScript receiver. A binding that only uses `this` takes the instance
directly. The compiler emits a locals object when a template needs bare names
or a context to extend, for example in a `t-set`. Named views and calls bring
their own arguments. Handwritten template functions still receive the usual
context object and component node.

An event handler takes its input and host separately. In a slot, the input
comes from the caller and the host is the component rendering the slot.
The host controls whether the event can run and where errors go.

Generated closures keep their original bindings.

- each `t-set` extends the context. The compiler passes literal text, an
  empty value or a lazy body directly. It wraps every `t-value` expression
  in a function that closes over the preceding context, even when the
  expression returns a callback.
  The runtime exposes this expression as a computed getter.
- `t-call` gets a fresh argument object with a null prototype. It shares
  the receiver by default and keeps access to the appropriate slots. Only
  the lazy body captures the caller's locals. Nested calls must explicitly
  forward arguments and bodies.
- Named views, calls and slots capture argument values once per invocation.
  Dynamic calls and slots are keyed by name. A function passed as an
  argument runs only when the receiving template calls it.
- a `t-model` expression is evaluated where it is used (it may designate
  another signal later).

## Differences with the vdom runtime

- No `render()`, no `onWillPatch`, no `onPatched`, no Suspense.
- Updates are applied in the next microtask, not on the next animation frame.
- A `t-set` does not leak out of a `t-if`, does not accumulate across loop
  iterations, and is only evaluated if it is read.
- Refs publish on first visible insertion.
- Components are created depth first (the vdom runtime created the children
  of a component before its grandchildren).
- Owl 4 does not implement `t-call-block`.

## Next steps

Measure the cost of tracking reactive array indices and keys on large lists
with [the list benchmark](../../../../tools/benchmark).
