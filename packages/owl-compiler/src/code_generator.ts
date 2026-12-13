import { type Binding, Block, DomRef, type ElementSpec } from "./block";
import { OwlError } from "@odoo/owl-core";
import { compileExpr, INTERP_REGEXP, interpolate, withCtxName } from "./inline_expressions";
import {
  AST,
  ASTComponent,
  ASTDomNode,
  ASTTCall,
  ASTTCallSlot,
  ASTText,
  ASTTForEach,
  ASTTif,
  ASTTKey,
  ASTTOut,
  ASTTSet,
  ASTType,
  Attrs,
  EventHandlers,
  ForEachNoFlag,
} from "./parser";

// -----------------------------------------------------------------------------
// Render-once code generator
// -----------------------------------------------------------------------------
//
// A compiled template runs once per instance (a component, a t-if branch, a
// list row, a slot, ...) and returns a "content": a range of DOM nodes that the
// runtime inserts, moves and removes. Nothing is re-rendered:
//
// - static DOM is cloned from a shared prototype;
// - the dynamic values of a block (attributes, properties) are kept up to date
//   by one render effect per block, which re-runs when a value it read
//   changes, and only writes the values that changed;
// - text locations share a separate effect unless they can suspend;
// - event handlers and refs are set once;
// - structural nodes (t-if, t-foreach, t-out, components, slots, ...) are
//   runtime helpers that own their sub-contents, and create or dispose them
//   when what they depend on changes.
//
// Closures in the generated code (branches, rows, slots, effects) are created
// once and run later, so the rendering context is never reassigned: a t-set
// introduces a new context layer in a new constant (see withCtxName).
// -----------------------------------------------------------------------------

export interface Config {
  translateFn?: (s: string, translationCtx: string) => string;
  translatableAttributes?: string[];
  dev?: boolean;
}

interface CodeGenOptions extends Config {
  name?: string;
  hasReferences?: boolean;
}

const whitespaceRE = /\s+/g;

const MODS = new Set(["stop", "capture", "prevent", "self", "synthetic", "passive"]);

let nextDataIds: { [key: string]: number } = {};

function generateId(prefix: string = "") {
  nextDataIds[prefix] = (nextDataIds[prefix] || 0) + 1;
  return prefix + nextDataIds[prefix];
}

function isProp(tag: string, key: string): boolean {
  switch (tag) {
    case "input":
      return (
        key === "checked" ||
        key === "indeterminate" ||
        key === "value" ||
        key === "readonly" ||
        key === "readOnly" ||
        key === "disabled"
      );
    case "option":
      return key === "selected" || key === "disabled";
    case "textarea":
      return key === "value" || key === "readonly" || key === "readOnly" || key === "disabled";
    case "select":
      return key === "value" || key === "disabled";
    case "button":
    case "optgroup":
      return key === "disabled";
  }
  return false;
}

/**
 * Returns a template literal that evaluates to str. You can add interpolation
 * sigils into the string if required
 */
function toStringExpression(str: string) {
  return `\`${str.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${")}\``;
}

function propKey(name: string): string {
  if (name === "__proto__") return '["__proto__"]';
  return /^[a-z_]+$/i.test(name) ? name : `'${name}'`;
}

/** an arrow function returning `expr` (parenthesized, for object literals) */
function thunk(expr: string, params: string = ""): string {
  return `(${params}) => (${expr})`;
}

// -----------------------------------------------------------------------------
// Compiler code
// -----------------------------------------------------------------------------

// A self-contained row only needs its atom. Use the normal expression
// compiler so literals, property names and arrow parameters stay untouched.
function rowReaders(ast: ASTTForEach, row: string) {
  const { elem } = ast;
  const { First, Last, Index, Value } = ForEachNoFlag;
  let noFlags = First | Last | Index | Value;
  // Keys see plain values. Only the body can subscribe to a loop variable.
  const locals = new Map<string, [string, string, number]>([
    [elem, [row, `readAtom(${row})`, 0]],
    [elem + "_value", ["value", `readAtom(${row}.entry)`, Value]],
    [elem + "_index", ["index", `readAtom(${row}.index)`, Index]],
    [elem + "_first", ["(index === 0)", `(readAtom(${row}.index) === 0)`, First]],
    [elem + "_last", ["last", `readAtom(${row}.last)`, Last]],
  ]);
  const readers = new Map<string, string>();
  function capture(expr: string, key = false) {
    // Preserve the receiver for calls and writes. Allow a leading reader
    // arrow, then restrict the expression to simple reads.
    if (/[()`=]|\bnew\b|\+\+|--/.test(expr.replace(/^\s*\(\s*\)\s*=>/, ""))) return false;
    let valid = true;
    const code = withCtxName(
      (name) => {
        const local = locals.get(name);
        if (!local) {
          valid = false;
          return name;
        }
        if (key) return local[0];
        noFlags &= ~local[2];
        return local[1];
      },
      () => compileExpr(expr)
    );
    readers.set(expr, code);
    return valid;
  }
  if (!capture(ast.key, true)) return;
  const key = thunk(readers.get(ast.key)!, `${row}, index, value, last`);
  function simple(body: AST): boolean {
    switch (body.type) {
      case ASTType.Text:
        return true;
      case ASTType.TOut:
        return !body.body && body.expr !== "0" && capture(body.expr);
      case ASTType.DomNode:
        return (
          !body.dynamicTag &&
          !body.ref &&
          !body.model &&
          !body.on &&
          Object.entries(body.attrs || {}).every(
            ([name, value]) =>
              !name.startsWith("t-att") || (!name.startsWith("t-attf") && capture(value))
          ) &&
          body.content.every(simple)
        );
      case ASTType.TComponent:
        return (
          !body.isDynamic &&
          !body.on &&
          !body.slots &&
          (!body.dynamicProps || capture(body.dynamicProps)) &&
          Object.entries(body.props || {}).every(
            ([name, value]) => !name.includes(".") && capture(value)
          )
        );
      default:
        return false;
    }
  }
  return simple(ast.body) ? { readers, key, noFlags } : undefined;
}

interface State {
  readers?: Map<string, string>;
  translate: boolean;
  translationCtx: string;
  inPreTag: boolean;
  nameSpace: string | null;
  tModelSelectedExpr: { expr: string; ctx: string } | null;
}

const TRANSLATABLE_ATTRS = [
  "alt",
  "aria-label",
  "aria-placeholder",
  "aria-roledescription",
  "aria-valuetext",
  "label",
  "placeholder",
  "title",
];
const translationRE = /^(\s*)([\s\S]+?)(\s*)$/;

export class CodeGenerator {
  isDebug: boolean = false;
  fnName = "template";
  hasReferences: boolean;
  dev: boolean;
  translateFn: (s: string, translationCtx: string) => string;
  translatableAttributes: string[] = TRANSLATABLE_ATTRS;
  ast: AST;
  staticDefs: { id: string; expr: string; reader?: boolean }[] = [];
  helpers: Set<string> = new Set();

  // generation state
  lines: string[] = [];
  indent = 0;
  ctxVar = "self";
  usesSelf = false;
  needsLocals = false;

  state: State = {
    translate: true,
    translationCtx: "",
    inPreTag: false,
    nameSpace: null,
    tModelSelectedExpr: null,
  };

  constructor(ast: AST, options: CodeGenOptions) {
    this.translateFn = options.translateFn || ((s: string) => s);
    if (options.translatableAttributes) {
      const attrs = new Set(TRANSLATABLE_ATTRS);
      for (let attr of options.translatableAttributes) {
        if (attr.startsWith("-")) {
          attrs.delete(attr.slice(1));
        } else {
          attrs.add(attr);
        }
      }
      this.translatableAttributes = [...attrs];
    }
    this.dev = options.dev || false;
    this.ast = ast;
    this.hasReferences = !!options.hasReferences;
    if (options.name) {
      const id = options.name.replace(/[^a-zA-Z0-9_$]/g, "_");
      this.fnName = id.startsWith("__") ? id : `template_${id}`;
    }
  }

  generateCode(module = false): string {
    const ast = this.ast;
    this.isDebug = ast.type === ASTType.TDebug;
    nextDataIds = {};
    const result = this.genContent(ast);

    const mainCode: string[] = [];
    const localDefs: string[] = [];
    for (const { id, expr, reader } of this.staticDefs) {
      // Only readers that close over app globals need to live inside render.
      const defs = reader && expr.includes("__globals__") ? localDefs : mainCode;
      defs.push(`const ${id} = ${expr};`);
    }
    mainCode.push(`${module ? "" : "return "}function ${this.fnName}(ctx, node) {`);
    if (this.usesSelf) mainCode.push("  const self = ctx === null ? this : ctx.this;");
    if (this.needsLocals) {
      mainCode.push("  if (ctx === null) ctx = { this: this, __owl__: node };");
    }
    if (localDefs.length || this.lines.some((line) => line.includes("__globals__"))) {
      mainCode.push("  const __globals__ = node.app.globalValues;", ...localDefs);
    }
    for (const line of this.lines) {
      mainCode.push(line);
    }
    mainCode.push(`  return ${result};`);
    mainCode.push(`}`);
    if (module) {
      mainCode.push(`${this.fnName}.isTemplate = true;`, `return ${this.fnName};`);
    }
    const code = mainCode.join("\n  ");

    if (this.isDebug) {
      const msg = `[Owl Debug]\n${code}`;
      console.log(msg);
    }
    return code;
  }

  // ---------------------------------------------------------------------------
  // utilities
  // ---------------------------------------------------------------------------

  addLine(line: string) {
    this.lines.push("  ".repeat(this.indent + 1) + line);
  }

  define(prefix: string, expr: string): string {
    const id = generateId(prefix);
    this.addLine(`const ${id} = ${expr};`);
    return id;
  }

  // Slot and call helpers also accept the absence of a component context.
  context() {
    return this.ctxVar === "self" ? "ctx" : this.ctxVar;
  }

  // At the root, a reader can take the receiver itself. Once a lookup
  // needs locals, use the normal context for the rest of this scope.
  locals() {
    if (this.ctxVar === "self") {
      this.needsLocals = true;
      this.ctxVar = "ctx";
    }
    return this.ctxVar;
  }

  expression(build: () => string) {
    if (this.ctxVar === "self") {
      const result = withCtxName((name) => {
        if (name !== "this") this.locals();
        return "self";
      }, build);
      if (this.ctxVar === "self") {
        this.usesSelf = true;
        return result;
      }
    }
    return withCtxName(this.ctxVar, build);
  }

  expr(expr: string): string {
    return this.state.readers?.get(expr) ?? this.expression(() => compileExpr(expr));
  }

  interp(str: string): string {
    return this.expression(() => interpolate(str));
  }

  withState<T>(state: Partial<State>, fn: () => T): T {
    const previous = this.state;
    this.state = Object.assign({}, previous, state);
    try {
      return fn();
    } finally {
      this.state = previous;
    }
  }

  /**
   * Generates an arrow function, whose body is produced by `build` (which
   * returns the expression to return). The context variable and the state are
   * restored afterwards, so a t-set inside the function stays local to it.
   */
  genFunction(params: string, build: () => string): string {
    const lines = this.lines;
    const ctxVar = this.ctxVar;
    const state = this.state;
    const indent = this.indent;
    this.lines = [];
    this.indent = indent + 1;
    let result: string;
    let inner: string[];
    try {
      result = build();
    } finally {
      inner = this.lines;
      this.lines = lines;
      this.ctxVar = ctxVar;
      this.state = state;
      this.indent = indent;
    }
    if (!inner.length) {
      return `(${params}) => ${result}`;
    }
    const pad = "  ".repeat(indent + 2);
    return `(${params}) => {\n${inner.join("\n")}\n${pad}return ${result};\n${"  ".repeat(indent + 1)}}`;
  }

  translate(str: string, translationCtx: string): string {
    const match = translationRE.exec(str) as any;
    return match[1] + this.translateFn(match[2], translationCtx) + match[3];
  }

  textValue(ast: ASTText): string {
    let value = ast.value;
    if (value && this.state.translate !== false) {
      value = this.translate(value, this.state.translationCtx);
    }
    if (!this.state.inPreTag) {
      value = value.replace(whitespaceRE, " ");
    }
    return value;
  }

  emptyContent(): string {
    this.helpers.add("text");
    return this.define("c", `text("")`);
  }

  // ---------------------------------------------------------------------------
  // contents
  // ---------------------------------------------------------------------------

  /**
   * Generates the code creating the content of `ast`, and returns the
   * expression (usually a variable) holding it.
   */
  genContent(ast: AST): string {
    switch (ast.type) {
      case ASTType.Text:
        this.helpers.add("text");
        return this.define("c", `text(${toStringExpression(this.textValue(ast))})`);
      case ASTType.DomNode:
        return this.genDomNodeContent(ast);
      case ASTType.TOut:
        return this.genTOut(ast);
      case ASTType.TIf:
        return this.genTIf(ast);
      case ASTType.TForEach:
        return this.genTForEach(ast);
      case ASTType.TKey:
        return this.genTKey(ast);
      case ASTType.Multi:
        return this.genMulti(ast.content);
      case ASTType.TCall:
        return this.genTCall(ast);
      case ASTType.TCallBlock:
        throw new OwlError("t-call-block is not supported");
      case ASTType.TSet:
        this.genTSet(ast);
        return this.emptyContent();
      case ASTType.TComponent:
        return this.genComponent(ast);
      case ASTType.TDebug:
        this.addLine(`debugger;`);
        return ast.content ? this.genContent(ast.content) : this.emptyContent();
      case ASTType.TLog:
        this.addLine(`console.log(${this.expr(ast.expr)});`);
        return ast.content ? this.genContent(ast.content) : this.emptyContent();
      case ASTType.TCallSlot:
        return this.genTCallSlot(ast);
      case ASTType.TTranslation:
        return this.withState({ translate: false }, () =>
          ast.content ? this.genContent(ast.content) : this.emptyContent()
        );
      case ASTType.TTranslationContext:
        return this.withState({ translationCtx: ast.translationCtx }, () =>
          ast.content ? this.genContent(ast.content) : this.emptyContent()
        );
    }
  }

  genMulti(children: AST[]): string {
    const contents: string[] = [];
    for (const child of children) {
      if (child.type === ASTType.TSet) {
        this.genTSet(child);
      } else {
        contents.push(this.genContent(child));
      }
    }
    if (!contents.length) {
      return this.emptyContent();
    }
    if (contents.length === 1) {
      return contents[0];
    }
    this.helpers.add("multi");
    return this.define("c", `multi([${contents.join(", ")}])`);
  }

  // ---------------------------------------------------------------------------
  // blocks
  // ---------------------------------------------------------------------------

  genDomNodeContent(ast: ASTDomNode): string {
    if (ast.dynamicTag) {
      this.helpers.add("keyed");
      const tag = this.expr(ast.dynamicTag);
      const build = this.genFunction("tag", () => this.genBlock(ast, "tag"));
      return this.define("c", `keyed(${thunk(tag)}, ${build})`);
    }
    return this.genBlock(ast, null);
  }

  genBlock(ast: ASTDomNode, tagVar: string | null): string {
    const block = new Block(generateId("el"));
    const spec: ElementSpec = [ast.tag];
    const clone = generateId("clone");
    this.addLine(`const ${block.root} = ${clone}(${tagVar ?? ""});`);
    const start = this.lines.length;
    this.genDomNode(ast, new DomRef(block, spec));
    const bare = !tagVar && spec.length === 1;
    const helper = bare ? "elementFactory" : tagVar ? "dynamicTemplate" : "cloneTemplate";
    this.helpers.add(helper);
    this.staticDefs.push({
      id: clone,
      expr: `${helper}(${JSON.stringify(bare ? ast.tag : spec)})`,
    });
    const pad = "  ".repeat(this.indent + 1);
    this.lines.splice(start, 0, ...block.refs.map((line) => pad + line));
    this.bind(block.texts);
    this.bind(block.attributes);
    return block.root;
  }

  // Hoist the expressions and setter choices. Instances pass just the
  // target nodes and the context layers in which the expressions were written.
  bind(bindings: Binding[]) {
    if (!bindings.length) return;
    const contexts = new Set<string>();
    for (const binding of bindings) {
      contexts.add(binding.ctx);
      if (binding.outer) contexts.add(binding.outer);
    }
    const grouped = bindings.length > 1;
    const ctx = contexts.size === 1 ? bindings[0].ctx : `[${[...contexts].join(", ")}]`;
    const readers = bindings.map(({ expr, setters }) => {
      const helper = setters ? "attribute" : "output";
      this.helpers.add(helper);
      return `${helper}(${thunk(expr, ctx)}${setters ? ", " + setters : ""})`;
    });
    const id = generateId("binding");
    const arg = (items: string[]) => (grouped ? `[${items.join(", ")}]` : items[0]);
    this.staticDefs.push({ id, expr: arg(readers), reader: true });
    const helper = grouped ? "bindGroup" : "bind";
    this.helpers.add(helper);
    this.addLine(`${helper}(${arg(bindings.map((b) => b.target))}, ${ctx}, ${id});`);
    bindings.length = 0;
  }

  generateHandlerCode(rawEvent: string, handler: string): string {
    const modifiers = rawEvent
      .split(".")
      .slice(1)
      .map((m) => {
        if (!MODS.has(m)) {
          throw new OwlError(`Unknown event modifier: '${m}'`);
        }
        return `"${m}"`;
      });
    let modifiersCode = "";
    if (modifiers.length) {
      modifiersCode = `${modifiers.join(",")}, `;
    }

    // The host belongs to the insertion site, independently of the
    // receiver or lexical context captured by the handler.
    const compiled = this.expr(handler);
    const input = this.ctxVar;
    if (!compiled.trim()) {
      return `[${modifiersCode}, ${input}, node]`;
    }

    let hoistedExpr: string;
    const arrowMatch = compiled.match(/^(\([^)]*\))\s*=>/);
    const bareArrowMatch = !arrowMatch && compiled.match(/^([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=>/);

    if (arrowMatch) {
      const inner = arrowMatch[1].slice(1, -1).trim();
      const rest = compiled.slice(arrowMatch[0].length);
      hoistedExpr = inner ? `(${input},${inner})=>${rest}` : `(${input})=>${rest}`;
    } else if (bareArrowMatch) {
      const rest = compiled.slice(bareArrowMatch[0].length);
      hoistedExpr = `(${input},${bareArrowMatch[1]})=>${rest}`;
    } else {
      this.helpers.add("callHandler");
      const receiver = input === "self" ? input : input + ".this";
      hoistedExpr = `(${input}, ev) => callHandler(${compiled}, ${receiver}, ev)`;
    }

    const id = generateId("hdlr_fn");
    this.staticDefs.push({ id, expr: hoistedExpr, reader: true });
    return `[${modifiersCode}${id}, ${input}, node]`;
  }

  /**
   * Adds the element of `ast` (and its static descendants) to the template of
   * `block`, and generates the code setting its dynamic parts.
   */
  genDomNode(ast: ASTDomNode, el: DomRef) {
    const { block, spec } = el;
    const dynamic = (expr: string, set: string, arg?: string, update?: string) => {
      this.helpers.add(set);
      if (update) this.helpers.add(update);
      const setters =
        arg !== undefined ? `${set}(${JSON.stringify(arg)})` : update ? `${set}, ${update}` : set;
      const binding: Binding = { target: el.ref, ctx: this.ctxVar, expr, setters };
      block.attributes.push(binding);
      return binding;
    };
    const attr = (name: string, expr: string) => {
      if (name === "class") dynamic(expr, "setClass", undefined, "updateClass");
      else if (name === "style") dynamic(expr, "setStyle", undefined, "updateStyle");
      else dynamic(expr, "createAttrUpdater", name);
    };
    const listen = (event: string, data: string) => {
      const [name, ...modifiers] = event.split(".");
      const helper = modifiers.includes("synthetic")
        ? "createSyntheticHandler"
        : "createElementHandler";
      this.helpers.add(helper);
      const id = generateId("event");
      const capture = modifiers.includes("capture");
      const passive = modifiers.includes("passive");
      const options = capture || passive ? `, ${capture}, ${passive}` : "";
      this.staticDefs.push({ id, expr: `${helper}(${JSON.stringify(name)}${options})` });
      this.addLine(`${id}.setup.call(${el.ref}, ${data});`);
    };
    const nameSpace = ast.ns || this.state.nameSpace;
    if (nameSpace && !el.parent) {
      spec[3] = nameSpace;
      spec[1] = ["xmlns", nameSpace];
    }
    // attributes
    const attrs = ast.attrs || {};
    for (const key in attrs) {
      let expr, attrName;
      if (key.startsWith("t-attf")) {
        expr = this.interp(attrs[key]);
        attrName = key.slice(7);
        attr(attrName, expr);
      } else if (key.startsWith("t-att")) {
        attrName = key === "t-att" ? null : key.slice(6);
        expr = this.expr(attrs[key]);
        if (attrName && isProp(ast.tag, attrName)) {
          if (attrName === "readonly") {
            // the property has a different name than the attribute
            attrName = "readOnly";
          }
          if (attrName === "value") {
            // When the expression is falsy (except 0), fall back to an empty string
            expr = `new String((${expr}) === 0 ? 0 : ((${expr}) || ""))`;
          } else {
            expr = `new Boolean(${expr})`;
          }
          dynamic(expr, "makePropSetter", attrName);
        } else {
          if (key === "t-att") dynamic(expr, "attrsSetter", undefined, "attrsUpdater");
          else attr(attrName!, expr);
        }
      } else {
        const value = this.translatableAttributes.includes(key)
          ? this.translateFn(
              attrs[key],
              ast.attrsTranslationCtx?.[key] || this.state.translationCtx
            )
          : attrs[key];
        if (key !== "class" || value !== "") (spec[1] ??= []).push(key, value);
        expr = JSON.stringify(value);
        attrName = key;
      }

      if (attrName === "value" && this.state.tModelSelectedExpr) {
        const selected = this.state.tModelSelectedExpr;
        dynamic(`${selected.expr} === ${expr}`, "createAttrUpdater", "selected").outer =
          selected.ctx;
      }
    }

    // t-model
    let tModelSelectedExpr: State["tModelSelectedExpr"] = null;
    if (ast.model) {
      if (ast.model.specialInitTargetAttr) this.locals();
      const {
        hasDynamicChildren,
        expr,
        eventType,
        shouldNumberize,
        shouldTrim,
        targetAttr,
        specialInitTargetAttr,
        isProxy,
      } = ast.model;

      let readExpr: string;
      let writeExpr: (value: string) => string;
      if (isProxy) {
        const expression = this.expr(expr);
        readExpr = expression;
        writeExpr = (value) => `${expression} = ${value}`;
      } else {
        // evaluated where it is used: the expression may designate another
        // signal later (e.g. `this.values[this.key()]`)
        this.helpers.add("modelExpr");
        const expression = `modelExpr(${this.expr(expr)})`;
        readExpr = `${expression}()`;
        writeExpr = (value) => `${expression}.set(${value})`;
      }

      if (specialInitTargetAttr) {
        let targetExpr = targetAttr in attrs && JSON.stringify(attrs[targetAttr]);
        if (!targetExpr) {
          // look at the dynamic attribute counterpart
          const dynamicTgExpr = attrs[`t-att-${targetAttr}`];
          if (dynamicTgExpr) {
            targetExpr = this.expr(dynamicTgExpr);
          }
        }
        dynamic(`${readExpr} === ${targetExpr}`, "makePropSetter", specialInitTargetAttr);
      } else if (hasDynamicChildren) {
        // evaluated by the render effect of each option
        tModelSelectedExpr = { expr: readExpr, ctx: this.ctxVar };
      } else {
        dynamic(readExpr, "makePropSetter", targetAttr);
      }
      this.helpers.add("toNumber");
      let valueCode = `ev.target.${targetAttr}`;
      valueCode = shouldTrim ? `${valueCode}.trim()` : valueCode;
      valueCode = shouldNumberize ? `toNumber(${valueCode})` : valueCode;

      listen(eventType, `[(_ctx, ev) => { ${writeExpr(valueCode)}; }, ${this.ctxVar}, node]`);
    }

    for (const ev in ast.on) listen(ev, this.generateHandlerCode(ev, ast.on[ev]));

    if (ast.ref) {
      this.helpers.add("createRef");
      this.helpers.add("bindRef");
      this.addLine(`bindRef(${el.ref}, createRef(${this.expr(ast.ref)}));`);
    }

    if (ast.content.length) {
      this.withState(
        {
          nameSpace,
          tModelSelectedExpr,
          inPreTag: this.state.inPreTag || ast.tag === "pre",
        },
        () => {
          const sole = !el.parent && ast.content.length === 1;
          for (const child of ast.content) this.genChildInBlock(child, el, sole);
        }
      );
    }
  }

  genChildInBlock(child: AST, parent: DomRef, sole = false) {
    const block = parent.block;
    switch (child.type) {
      case ASTType.DomNode:
        if (!child.dynamicTag && !child.ns) {
          this.genDomNode(child, parent.append([child.tag]));
          return;
        }
        break;
      case ASTType.TOut:
        if (!child.body && child.expr !== "0") {
          const expr = this.expr(child.expr);
          const ctx = this.ctxVar;
          if (sole) {
            // No sibling needs an anchor. The first read can fill the element.
            this.helpers.add("bindContent");
            const id = generateId("binding");
            this.staticDefs.push({ id, expr: thunk(expr, ctx), reader: true });
            this.addLine(`bindContent(${parent.ref}, ${ctx}, ${id});`);
          } else {
            block.texts.push({ target: parent.append("").ref, ctx, expr });
          }
          return;
        }
        break;
      case ASTType.Text:
        parent.append(this.textValue(child));
        return;
      case ASTType.TSet:
        this.genTSet(child);
        return;
      case ASTType.Multi:
        for (const c of child.content) {
          this.genChildInBlock(c, parent);
        }
        return;
      case ASTType.TDebug:
        this.addLine(`debugger;`);
        if (child.content) {
          this.genChildInBlock(child.content, parent);
        }
        return;
      case ASTType.TLog:
        this.addLine(`console.log(${this.expr(child.expr)});`);
        if (child.content) {
          this.genChildInBlock(child.content, parent);
        }
        return;
      case ASTType.TTranslation:
        if (child.content) {
          const content = child.content;
          this.withState({ translate: false }, () => this.genChildInBlock(content, parent));
        }
        return;
      case ASTType.TTranslationContext:
        if (child.content) {
          const content = child.content;
          this.withState({ translationCtx: child.translationCtx }, () =>
            this.genChildInBlock(content, parent)
          );
        }
        return;
    }
    // A t-out can itself create components. Keep setup in template order.
    this.bind(block.texts);
    this.helpers.add("insert");
    const anchor = parent.anchor();
    const content = this.genContent(child);
    this.addLine(`insert(${content}, ${parent.ref}, ${anchor});`);
  }

  // ---------------------------------------------------------------------------
  // structural nodes
  // ---------------------------------------------------------------------------

  genTOut(ast: ASTTOut): string {
    if (ast.expr === "0") {
      this.helpers.add("callZero");
      return this.define("c", `callZero(${this.context()})`);
    }
    this.helpers.add("out");
    const value = this.expr(ast.expr);
    let defaultContent = "";
    if (ast.body) {
      const body = ast.body;
      defaultContent = ", " + this.genFunction("", () => this.genMulti(body));
    }
    return this.define("c", `out(${thunk(value)}${defaultContent})`);
  }

  genTIf(ast: ASTTif): string {
    const conditions = [ast.condition];
    const branches = [ast.content];
    for (const clause of ast.tElif || []) {
      conditions.push(clause.condition);
      branches.push(clause.content);
    }
    let select = conditions.map((c, i) => `(${this.expr(c)}) ? ${i} : `).join("");
    select += ast.tElse ? String(conditions.length) : "-1";
    if (ast.tElse) {
      branches.push(ast.tElse);
    }
    const fns = branches.map((branch) => this.genFunction("", () => this.genContent(branch)));
    this.helpers.add("toggle");
    return this.define("c", `toggle(() => ${select}, [${fns.join(", ")}])`);
  }

  genTForEach(ast: ASTTForEach): string {
    const rowCtx = generateId("ctx");
    const collection = this.expr(ast.collection);
    const fastRow = rowReaders(ast, rowCtx);
    if (fastRow) this.helpers.add("readAtom");
    const keyFn =
      fastRow?.key ??
      thunk(
        withCtxName(rowCtx, () => compileExpr(ast.key)),
        rowCtx
      );
    const body = ast.body;
    // A fixed component owns its whole row. Views borrow an instance and
    // dynamic components can replace theirs without removing the row.
    const direct =
      body.type === ASTType.TComponent && !body.isDynamic && !body.on && !body.name.includes(".");
    let rowFn = this.genFunction(rowCtx, () => {
      this.ctxVar = rowCtx;
      if (fastRow) this.state = { ...this.state, readers: fastRow.readers };
      return direct ? `(${this.componentProps(body)})` : this.genContent(body);
    });
    if (direct) {
      this.helpers.add("componentRows");
      rowFn = `componentRows(this, node, ${JSON.stringify(body.name)}, ${rowFn})`;
    }
    const scope = fastRow ? "null, null" : `${this.locals()}, \`${ast.elem}\``;
    this.helpers.add("list");
    return this.define(
      "c",
      `list(${thunk(collection)}, ${scope}, ${keyFn}, ${fastRow?.noFlags ?? ast.noFlags}, ${rowFn}, ${this.dev})`
    );
  }

  genTKey(ast: ASTTKey): string {
    this.helpers.add("keyed");
    const key = this.expr(ast.expr);
    const build = this.genFunction("", () => this.genContent(ast.content));
    return this.define("c", `keyed(${thunk(key)}, ${build})`);
  }

  genTSet(ast: ASTTSet) {
    let fallback: string | undefined;
    if (ast.body) {
      this.helpers.add("lazy");
      const body = ast.body;
      const bodyFn = this.genFunction("", () => this.genMulti(body));
      fallback = this.define("lazy", `lazy(${bodyFn})`);
    } else if (ast.defaultValue) {
      fallback = toStringExpression(
        this.state.translate
          ? this.translate(ast.defaultValue, this.state.translationCtx)
          : ast.defaultValue
      );
    }

    // Compile the expression in the previous layer so it can read the name it shadows.
    let value = fallback ?? "null";
    if (ast.value) {
      let expr = this.expr(ast.value);
      if (fallback) {
        this.helpers.add("withDefault");
        expr = `withDefault(${expr}, ${fallback})`;
      }
      value = thunk(expr);
    }
    this.helpers.add("tset");
    this.ctxVar = this.define(
      "ctx",
      `tset(${this.locals()}, ${toStringExpression(ast.name)}, ${value})`
    );
  }

  /**
   * Formats a prop name and value, as a `key: value` entry
   *
   * Name              Value            Result
   * ---------------------------------------------------------
   * "number"          "state"          "number: ctx['state']"
   * "something"       ""               "something: undefined"
   * "some-prop"       "state"          "'some-prop': ctx['state']"
   * "onClick.bind"    "onClick"        "onClick: (ctx['onClick']).bind(this)"
   */
  formatProp(
    name: string,
    value: string,
    attrsTranslationCtx: { [name: string]: string } | null
  ): [string, string] {
    const dot = name.indexOf(".");
    if (dot === -1) {
      return [propKey(name), this.expr(value) || "undefined"];
    }
    const key = propKey(name.slice(0, dot));
    const suffix = name.slice(dot + 1);
    if (suffix === "bind") {
      return [key, `(${this.expr(value)}).bind(this)`];
    }
    if (suffix === "translate") {
      const context = attrsTranslationCtx?.[name] || this.state.translationCtx;
      return [key, toStringExpression(this.translateFn(value, context))];
    }
    throw new OwlError(`Invalid prop suffix: ${suffix}`);
  }

  // Explicit arguments shadow spread keys. All expressions are evaluated
  // once, including callbacks, which are passed through as ordinary values.
  arguments(attrs: Attrs | null, translationCtx: Attrs | null, spread?: string | null): string[] {
    const args = spread ? [`...(${this.expr(spread)})`] : [];
    for (const name in attrs) {
      const [key, expr] = this.formatProp(name, attrs[name], translationCtx);
      args.push(`${key}: ${expr}`);
    }
    return args;
  }

  genTCall(ast: ASTTCall): string {
    const args = this.arguments(ast.attrs, ast.attrsTranslationCtx);
    if (ast.context) args.push(`this: ${this.expr(ast.context)}`);
    if (ast.body) {
      const body = ast.body;
      this.helpers.add("zero");
      args.push(`[zero]: ${this.genFunction("", () => this.genContent(body))}`);
    }
    const subCtx = `{__proto__: null${args.length ? ", " + args.join(", ") : ""}}`;
    this.helpers.add("callTemplate");
    const refs = this.hasReferences ? ", refs" : "";
    if (ast.name.match(INTERP_REGEXP)) {
      this.helpers.add("keyed");
      const name = this.interp(ast.name);
      return this.define(
        "c",
        `keyed(() => ${name}, (name) => callTemplate(name, this, ${this.context()}, ${subCtx}, node${refs}))`
      );
    }
    return this.define(
      "c",
      `callTemplate(${JSON.stringify(ast.name)}, this, ${this.context()}, ${subCtx}, node${refs})`
    );
  }

  genCatcher(content: string, on: EventHandlers): string {
    this.helpers.add("catcher");
    const handlers = Object.entries(on).map(
      ([ev, handler]) => `'${ev}': ${this.generateHandlerCode(ev, handler)}`
    );
    return this.define("c", `catcher(${content}, {${handlers.join(", ")}})`);
  }

  componentProps(ast: ASTComponent): string {
    // Slot attributes belong to this instantiation, even for a dynamic class.
    let slots: string | null = null;
    if (ast.slots) {
      const entries: string[] = [];
      for (const slotName in ast.slots) {
        const slot = ast.slots[slotName];
        const params: string[] = [];
        if (slot.content) {
          const slotCtx = generateId("ctx");
          const content = slot.content;
          const fn = this.genFunction(`${slotCtx}, node`, () => {
            this.ctxVar = slotCtx;
            const result = this.genContent(content);
            return slot.on ? this.genCatcher(result, slot.on) : result;
          });
          params.push(`__render: ${fn}`, `__ctx: ${this.locals()}`);
        }
        if (slot.scope) {
          params.push(`__scope: "${slot.scope}"`);
        }
        params.push(...this.arguments(slot.attrs, slot.attrsTranslationCtx));
        entries.push(`[${JSON.stringify(slotName)}]: {${params.join(", ")}}`);
      }
      slots = `{${entries.join(", ")}}`;
    }

    const args = this.arguments(ast.props, ast.propsTranslationCtx, ast.dynamicProps);
    const merge = slots && (ast.dynamicProps || ast.props?.slots !== undefined);
    if (slots && !merge) {
      this.helpers.add("markRaw");
      args.push(`slots: markRaw(${slots})`);
    }
    let props = `{${args.join(", ")}}`;
    if (merge) {
      this.helpers.add("withSlots");
      props = `withSlots(${props}, ${slots})`;
    }
    return props;
  }

  genComponent(ast: ASTComponent): string {
    const props = this.componentProps(ast);
    let content: string;
    if (ast.isDynamic) {
      this.helpers.add("dynamicComponent");
      const C = this.expr(ast.name);
      content = this.define("c", `dynamicComponent(node, ${thunk(C)}, ${thunk(props)})`);
    } else {
      const helper = ast.name.includes(".") ? "view" : "component";
      this.helpers.add(helper);
      content = this.define("c", `${helper}(this, node, ${JSON.stringify(ast.name)}, ${props})`);
    }
    return ast.on ? this.genCatcher(content, ast.on) : content;
  }

  genTCallSlot(ast: ASTTCallSlot): string {
    const attrs = { ...ast.attrs };
    const dynProps = attrs["t-props"];
    delete attrs["t-props"];
    const args = this.arguments(attrs, ast.attrsTranslationCtx, dynProps);
    const scope = args.length ? `{${args.join(", ")}}` : "null";
    let defaultContent = "null";
    if (ast.defaultContent) {
      const content = ast.defaultContent;
      defaultContent = this.genFunction("", () => this.genContent(content));
    }
    this.helpers.add("callSlot");
    let result: string;
    if (ast.name.match(INTERP_REGEXP)) {
      this.helpers.add("keyed");
      const name = this.interp(ast.name);
      result = this.define(
        "c",
        `keyed(() => ${name}, (name) => callSlot(${this.context()}, node, name, ${scope}, ${defaultContent}))`
      );
    } else {
      result = this.define(
        "c",
        `callSlot(${this.context()}, node, '${ast.name}', ${scope}, ${defaultContent})`
      );
    }
    return ast.on ? this.genCatcher(result, ast.on) : result;
  }
}
