# When can a component share its caller's scope?

Initial investigation on `99e7e6cb`. The [subsequent prototype](SHARED_OWNERS.md)
keeps an instance context and shares the enclosing render owner.
For a reusable piece of markup with arguments, Owl already has a way to
express that the caller owns the work.

```js
const Item = xml`<li t-out="label()"/>`;
class List {
  static template = xml`
    <ul>
      <t t-foreach="this.rows()" t-as="row" t-key="row.id">
        <t t-call="${Item}" label="() => row.label"/>
      </t>
    </ul>`;
  rows = signal([]);
}
```

The call introduces local names. Its bindings belong to the enclosing row,
which still needs its own lifetime so removing a key releases those bindings.
Named views similarly borrow an existing instance. A class tag creates an
instance that descendants can inject, even if its template is just a slot.

## What can be detected?

The XML compiler sees the call site. The [runtime](../../packages/owl-runtime/src/rendering/template_helpers.ts)
resolves the class through the caller's component registry. Arbitrary JS can
run in constructors, field initializers, inherited methods and patched
`setup()` methods. The first instance cannot establish a rule for the class.

Three checks against the production build illustrate the limits.

- A class with `<li/>` and no `setup()` called a helper from a field
  initializer. Only the second and third instances exposed `getScope()`.
  Both had empty cleanup lists. Removing the second key made only the
  second scope report `isDestroyed()`.
- Patching that same class's `setup()` after the initial render registered a
  cleanup for a new key. Removing the key ran it exactly once.
- With `class Parent {}`, a descendant in
  `<Parent><Descendant/></Parent>` resolved `use(Parent)` through the default
  slot. Looking only at the parent's own markup misses the consumer.

In the DevTools sources, 12 of 14 classes declaring a static template have
`setup()` and use injection. Of the two others, the popup owns an async
computed and `HighlightText` reads props and calls instance methods.
These counts describe the sources only. A single class can account for many instances.

A conservative runtime experiment could start with a temporary scope and
retain **that same object** as soon as its identity escapes or it owns
resources. It must handle `useScope()`, `getScope()`, scoped providers,
error handlers, cleanup and setup failure without retrying construction.
`useProps()` would need a private read that does not count as exposing the
scope. The compiler would also have to establish that subsequent rendering
can borrow the caller's owner. Slots, descendants, lazy content, event
lifetime and error routing complicate that proof. A plain `t-out` can
later receive a lazy template body.

## Isolating the benefit

Temporary variants of [the list harness](list.html) used the same keyed
records, label reader and DOM. Each variant checked text and DOM identity
after reversing the keys and replacing the records. The prototypes are
specific to this case and omit general detection and fallback costs.

| Variant | Create 3,000 rows, ms | Live JS heap for 5,000 rows, KiB |
| --- | ---: | ---: |
| Class with `useProps(["label"])` | 5.75 | 2,226.5 |
| Same class with one temporary construction scope per list | 5.50 | 2,001 |
| Existing `t-call` | 5.70 | 2,397 |
| Prototype `t-call` reading the row atom directly | 4.15 | 2,217 |
| Inline label | 3.40 | 1,546 |

Production build in headless Chrome 158 on Linux, Ryzen 5 PRO 7530U.
Times are medians of ten runs, rotating and reversing the five variants.
Each run used 15 warmups and 45 timed creations. Heap figures are medians
of two forced-GC runs in opposite order and exclude native DOM storage.

The temporary scope prototype used an ordinary branch row. It called
`initComponent` once per item on a reusable node, kept the new instance
and frozen props, cleared the node's references, and rendered the item's
template under the row owner. It won seven of ten pairs. The modest time
saving leaves little room for detection overhead.

The direct call prototype used the existing `callTemplate` helper with
the same null-prototype arguments, replacing the per-row context lookup
with `label: () => readAtom(row).label`. It beat the class in nine of ten
pairs. This suggests extending [`rowReaders`](../../packages/owl-compiler/src/code_generator.ts)
to a simple static `t-call` with row-only arguments. Pass the original
caller context separately so the receiver, slot metadata and host survive.
Keep the general path for dynamic names, call bodies, context overrides
and expressions outside the existing reader analysis.
