// A block exists only while generating code. Resolve references on demand,
// before any dynamic insertion or rich output can change the cloned tree.
export type ElementSpec = [string, string[]?, (string | ElementSpec)[]?, string?];

export class Block {
  refs: string[] = [];
  texts: Binding[] = [];
  attributes: Binding[] = [];

  constructor(readonly root: string) {}
}

export interface Binding {
  target: string;
  ctx: string;
  outer?: string;
  expr: string;
  setters?: string;
}

// Share each step of a path between bindings. No DOM lookup is emitted
// for the static tail of a subtree.
export class DomRef {
  private name?: string;
  private previous?: DomRef;
  private last?: DomRef;

  constructor(
    readonly block: Block,
    readonly spec: ElementSpec,
    readonly parent?: DomRef
  ) {}

  get ref(): string {
    if (!this.parent) return this.block.root;
    if (!this.name) {
      // Skip static siblings without giving each one a local variable.
      let prev = this.previous;
      let steps = 0;
      while (prev && !prev.name) {
        prev = prev.previous;
        steps++;
      }
      const start = prev ? prev.name + ".nextSibling" : this.parent.ref + ".firstChild";
      const path = start + ".nextSibling".repeat(steps);
      this.name = this.block.root + "_" + this.block.refs.length;
      this.block.refs.push(`const ${this.name} = ${path};`);
    }
    return this.name;
  }

  private pendingAnchor = false;

  anchor() {
    // When the structural child is alone, firstChild is null. Materialize
    // an empty text anchor only if another sibling actually follows.
    if (!this.last && !this.pendingAnchor) {
      this.pendingAnchor = true;
      return this.ref + ".firstChild";
    }
    return this.append("").ref;
  }

  append(value: ElementSpec | string) {
    if (this.pendingAnchor) {
      this.pendingAnchor = false;
      this.append("");
    }
    (this.spec[2] ??= []).push(value);
    const child = new DomRef(this.block, typeof value === "string" ? this.spec : value, this);
    child.previous = this.last;
    this.last = child;
    return child;
  }
}
