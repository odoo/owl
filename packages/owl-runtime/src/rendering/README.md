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

[cloneTemplate](../blockdom/template.ts) builds an inert DOM prototype on
first use. Each call returns a deep clone made with `cloneNode(true)`.
A dynamic tag caches one prototype per tag at that site.

For example, the compiler translates this template

```xml
<li t-att-class="{done: todo.done}"><t t-out="todo.text"/></li>
```

into code equivalent to

```js
const clone1 = cloneTemplate(["li", null, [""]]);
const binding1 = output(ctx => ctx.todo.text);
const binding2 = attribute(ctx => ({ done: ctx.todo.done }), setClass, updateClass);

function template(ctx, node) {
  const el1 = clone1();
  const el1_0 = el1.firstChild;
  bind(el1_0, ctx, binding1);
  bind(el1, ctx, binding2);
  return el1;
}
```

The readers and setters are shared by all instances. Each effect keeps the
target, context and previous value for its own instance. Toggling `todo.done`
updates the class without reading the label. Event handlers and refs are
installed once.

[bindings.ts](bindings.ts) provides `bind` for one binding and `bindGroup`
for several. Attributes and properties share one effect. Text bindings share
a separate effect. A structural child ends a text group to preserve setup
order when a `t-out` renders a component. A group spanning a `t-set` receives
the context layers together so each expression reads its original locals.
Inside `Loading`, each binding runs independently. A pending read can then
suspend and retry while sibling requests start immediately.

## Owners

A component owns its template directly. A `Branch` owns a replaceable range
such as a keyed row, a conditional branch or a portal. They form one tree
for insertion and disposal. The parent stores its first child directly.
A second child promotes the pair to an ordered set, which is released
when the last child leaves. A keyed move keeps the parent and child linked.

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

The queue orders structural work first, then child props, then leaf bindings.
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

Top-level `t-out` and outputs with fallback bodies use `Out`. Inside a clone,
a plain `t-out` starts with a cloned text node. If the binding yields markup
or a lazy template body, the binding keeps an `Out` as its previous value and
continues driving it from the same effect. Replacing a body disposes its branch.

## Lists

The list effect reads the collection and its keys. Each row is a `Branch`
and an atom holding the loop item. This gives bindings a lifetime even
when a plain text expression acquires resources. Child sets, pending ref
callbacks and extra loop variables get storage on demand. `_first` shares
`_index`.

An empty list keeps its anchor and tracks the collection. On the first
non-empty read, it creates the key context and the getters shared by all
rows. A symbol unique to the list identifies each row through nested loops.
The list inserts all new rows before publishing refs. Clearing drops both
contexts, removes the DOM and disposes every row. If the list occupies the
whole parent, it clears the parent in one operation and restores the anchor.

An unchanged sequence of keys only updates the row inputs. If the keys
change between two populated lists, a temporary map holds the previous rows.
Matching a row removes it from the map. Any remaining rows must be removed
from the DOM and disposed. Placement starts at the end and leaves rows at
unchanged indices in place, including the rows between two swapped keys.

## Components

A props effect creates its child on the first successful read. If a prop is
pending, the site holds an empty text node until that read succeeds. Later
updates apply props to the same instance, including while its DOM is detached.
Development mode validates incoming props before replacing the snapshot.
Each `useProps` applies its own defaults. The first tracked read of a key
allocates its dependency. A component stores one update callback directly
and allocates an array for the second. Updates compare the values readers actually see.
An open `useProps()` also tracks missing keys and enumeration, so adding a
key can update a binding that read it while absent.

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

The closures of a compiled template (rows, branches, slots, render effects)
are created once and run later. So the rendering context is never reassigned:

- each `t-set` extends the context. The compiler passes literal text, an
  empty value or a lazy body directly. It wraps every `t-value` expression
  in a function that closes over the preceding context, even when the
  expression returns a callback.
- `t-set`, `t-call` arguments, named view arguments and slot attributes share the same local
  binding logic. Each expression becomes a computed getter. An own property
  can shadow a getter on the parent context. A view evaluates a spread only
  to look up missing names or supplied slots. Dynamic slots are keyed by
  slot identity so unrelated argument changes keep their DOM.
- a slot with `t-props` computes its scope from the current input object.
  Explicit attributes override spread keys.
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
