import { type Atom, onReadAtom, onWriteAtom } from "@odoo/owl-core";

// Internal reactive values for props and loop variables. Their getters live
// on the template context, so they need no callable signal or setter closure.
export function dependency<T>(value: T): Atom<T> {
  return { value, observers: new Set() };
}

export function notify(atom: Atom, next: unknown) {
  if (!Object.is(atom.value, next)) {
    atom.value = next;
    onWriteAtom(atom);
  }
}

export function read<T>(atom: Atom<T>): T {
  onReadAtom(atom);
  return atom.value;
}
