# Render-once rendering (prototype)

Owl renders each template **once**. There is no virtual dom and no
re-rendering: when a value read by the template changes, a render effect
updates the part of the dom that depends on it.

The runtime lives in `content.ts` (contents, owners, render effects, regions,
lists), `../blockdom/block_compiler.ts` (blocks), `template_helpers.ts` (the
helpers used by compiled templates) and `../component_node.ts` (components).
The code generator is `owl-compiler/src/code_generator.ts`.

## Contents

Instantiating a template returns a **content**: a range of sibling dom nodes
that can be inserted (or moved) before a node, removed, and asked for its first
and last nodes.

```ts
interface Content {
  mount(parent: Node, ref: Node | null): void; // insert or move
  remove(): void;
  firstNode(): Node;
  lastNode(): Node;
}
```

The kinds of content:

- a **block**: a cloned element (see below);
- a text, some markup (`t-out` of a `markup()` value), several contents side by
  side;
- a **region**: a structural node (`t-if`, `t-out`, `t-key`, dynamic tags,
  dynamic `t-call` and slots, dynamic components) holding one sub-content;
- a **list** (`t-foreach`), holding one sub-content per row;
- a component site that holds the range rendered by its child,
- an event catcher (`t-on` on a component or a slot).

## Blocks

The compiler splits a template into blocks. `owl-compiler/src/block.ts` emits
the static tree, a function to collect DOM references and the setters for each
binding. `createBlock` builds an inert prototype on first use and deep-clones
it for every instance. Each **location** holds the reference index and any
setters it needs. Each **child slot** identifies a parent and an optional
anchor. An only child needs just the parent.

A block instance has:

- `set(i, value)`: sets location `i`, and writes to the dom only if the value
  changed;
- `ref(i, fn)`: binds a `t-ref`, unbound when its owner is disposed;
- `insert(i, content)`: inserts a content at child slot `i`.

Event handlers and refs are set once. One render effect updates attributes
and properties. `bindText` groups text reads separately so changing a class
does not reevaluate labels. It starts another group at a structural child to
preserve setup order if a `t-out` renders a component. Under a loading boundary
each binding runs independently so one pending read cannot delay the next.

The compiler defines text readers once per template. Instances pass their
block and context to these readers. When a group spans a `t-set`, it passes
the context layers together so each expression still reads its original
locals. The block keeps DOM references at the start of one array and the last
value of location `i` at `refN + i`.

For example:

```xml
<ul>
  <t t-foreach="this.todos" t-as="todo" t-key="todo.id">
    <li t-att-class="{done: todo.done}" t-on-click="() => this.toggle(todo)">
      <t t-out="todo.text"/>
    </li>
  </t>
</ul>
```

compiles to:

```js
const hdlr_fn1 = (ctx) => ctx['this'].toggle(ctx['todo']);
const texts1 = [(b, ctx1) => b.set(2, (ctx1['todo'].text))];
const block1 = createBlock(["ul"], 1, (el, r) => { r[0] = el; }, [], [[0]]);
const block2 = createBlock(
  ["li", null, [""]],
  2,
  (el, r) => { r[0] = el; r[1] = r[0].firstChild; },
  [[0, setClass, updateClass], [0, ...eventSetters("click")], [1]]
);

return function template(ctx, node) {
  const b1 = block1();
  const c1 = list(() => (ctx['this'].todos), ctx, `todo`, (ctx1) => (ctx1['todo'].id), 15, (ctx1) => {
    const b2 = block2();
    b2.set(1, [hdlr_fn1, ctx1]);              // handler: set once
    b2.bindText(ctx1, texts1);
    renderEffect(() => {
      b2.set(0, {done:ctx1['todo'].done});
    });
    return b2;
  }, false);
  b1.insert(0, c1);
  return b1;
}
```

The template function runs once per instance. Toggling `todo.done` re-runs one
render effect, which updates one `class` attribute.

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

1. `content.remove()` detaches the range. Handlers for a focused input can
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

Top-level `t-out` and outputs with fallback bodies use `Out`. Inside a block,
a plain `t-out` starts with a cloned text node. If the binding yields markup
or a lazy template body, the block stores an `Out` at that location and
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
