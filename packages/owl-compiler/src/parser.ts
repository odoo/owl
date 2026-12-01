import { CustomDirectives } from ".";
import { OwlError } from "@odoo/owl-core";
import { parseXML } from "./parse_xml";

// -----------------------------------------------------------------------------
// AST Type definition
// -----------------------------------------------------------------------------

export type EventHandlers = { [eventName: string]: string };
export type Attrs = { [attrs: string]: string };

export const ASTType = {
  Text: 0,
  DomNode: 2,
  Multi: 3,
  TIf: 4,
  TSet: 5,
  TCall: 6,
  TOut: 7,
  TForEach: 8,
  TKey: 9,
  TComponent: 10,
  TDebug: 11,
  TLog: 12,
  TCallSlot: 13,
  TCallBlock: 14,
  TTranslation: 15,
  TTranslationContext: 16,
} as const;
export type ASTType = (typeof ASTType)[keyof typeof ASTType];

interface BaseAST {
  type: ASTType;
  hasNoRepresentation?: true;
}

export interface ASTText extends BaseAST {
  type: (typeof ASTType)["Text"];
  value: string;
}

interface TModelInfo {
  expr: string;
  targetAttr: string;
  eventType: "change" | "click" | "input";
  shouldTrim: boolean;
  shouldNumberize: boolean;
  hasDynamicChildren: boolean;
  specialInitTargetAttr: string | null;
  isProxy: boolean;
}

export interface ASTDomNode extends BaseAST {
  type: (typeof ASTType)["DomNode"];
  tag: string;
  content: AST[];
  attrs: Attrs | null;
  attrsTranslationCtx: Attrs | null;
  ref: string | null;
  on: EventHandlers | null;
  model: TModelInfo | null;
  dynamicTag: string | null;
  ns: string | null;
}

export interface ASTMulti extends BaseAST {
  type: (typeof ASTType)["Multi"];
  content: AST[];
}

export interface ASTTOut extends BaseAST {
  type: (typeof ASTType)["TOut"];
  expr: string;
  body: AST[] | null;
}

export interface ASTTif extends BaseAST {
  type: (typeof ASTType)["TIf"];
  condition: string;
  content: AST;
  tElif: { condition: string; content: AST }[] | null;
  tElse: AST | null;
}

export interface ASTTSet extends BaseAST {
  type: (typeof ASTType)["TSet"];
  name: string;
  value: string | null; // value defined in attribute
  defaultValue: string | null; // value defined in body, if text
  body: AST[] | null; // content of body if not text
  hasNoRepresentation: true;
}

export const ForEachNoFlag = {
  First: 1,
  Last: 2,
  Index: 4,
  Value: 8,
} as const;

export interface ASTTForEach extends BaseAST {
  type: (typeof ASTType)["TForEach"];
  collection: string;
  elem: string;
  body: AST;
  noFlags: number;
  key: string | null;
}

export interface ASTTKey extends BaseAST {
  type: (typeof ASTType)["TKey"];
  expr: string;
  content: AST;
}

export interface ASTTCall extends BaseAST {
  type: (typeof ASTType)["TCall"];
  name: string;
  attrs: Attrs | null;
  attrsTranslationCtx: Attrs | null;
  body: AST | null;
  context: string | null;
}

interface SlotDefinition {
  content: AST | null;
  scope: string | null;
  on: EventHandlers | null;
  attrs: Attrs | null;
  attrsTranslationCtx: Attrs | null;
}

export interface ASTComponent extends BaseAST {
  type: (typeof ASTType)["TComponent"];
  name: string;
  isDynamic: boolean;
  dynamicProps: string | null;
  on: EventHandlers | null;
  props: { [name: string]: string } | null;
  propsTranslationCtx: { [name: string]: string } | null;
  slots: { [name: string]: SlotDefinition } | null;
}

export interface ASTTCallSlot extends BaseAST {
  type: (typeof ASTType)["TCallSlot"];
  name: string;
  attrs: Attrs | null;
  attrsTranslationCtx: Attrs | null;
  on: EventHandlers | null;
  defaultContent: AST | null;
}

export interface ASTTCallBlock extends BaseAST {
  type: (typeof ASTType)["TCallBlock"];
  name: string;
}

export interface ASTDebug extends BaseAST {
  type: (typeof ASTType)["TDebug"];
  content: AST | null;
}

export interface ASTLog extends BaseAST {
  type: (typeof ASTType)["TLog"];
  expr: string;
  content: AST | null;
}

export interface ASTTranslation extends BaseAST {
  type: (typeof ASTType)["TTranslation"];
  content: AST | null;
}

export interface ASTTranslationContext extends BaseAST {
  type: (typeof ASTType)["TTranslationContext"];
  content: AST | null;
  translationCtx: string;
}

export type AST =
  | ASTText
  | ASTDomNode
  | ASTMulti
  | ASTTif
  | ASTTSet
  | ASTTCall
  | ASTTOut
  | ASTTForEach
  | ASTTKey
  | ASTComponent
  | ASTTCallSlot
  | ASTTCallBlock
  | ASTLog
  | ASTDebug
  | ASTTranslation
  | ASTTranslationContext;

// -----------------------------------------------------------------------------
// Parser
// -----------------------------------------------------------------------------
const cache: WeakMap<Element, AST> = new WeakMap();

export function parse(
  xml: string | Element,
  customDir?: CustomDirectives,
  templateName?: string
): AST {
  const ctx = {
    inPreTag: false,
    customDirectives: customDir,
    templateName,
  };
  if (typeof xml === "string") {
    const elem = parseXML(`<t>${xml}</t>`).firstChild as Element;
    return _parse(elem, ctx);
  }
  let ast = cache.get(xml);
  if (!ast) {
    // we clone here the xml to prevent modifying it in place
    ast = _parse(xml.cloneNode(true) as Element, ctx);
    cache.set(xml, ast);
  }
  return ast;
}

function _parse(xml: Element, ctx: ParsingContext): AST {
  normalizeXML(xml);
  return parseNode(xml, ctx) || { type: ASTType.Text, value: "" };
}

// -----------------------------------------------------------------------------
// Unknown directives
// -----------------------------------------------------------------------------

// Owl 2 directives that no longer exist: the error tells what to use instead.
const REMOVED_DIRECTIVES: Record<string, string> = {
  "t-raw": "use 't-out' with a value marked as safe with the 'markup' function",
  "t-slot": "use 't-call-slot' to render a slot",
  "t-portal": "use the 'Portal' component",
};

// Directives handled by the parser (somewhere), to tell an unknown directive
// apart from a known one used where it is not supported.
const KNOWN_DIRECTIVES = new Set([
  "t-name",
  "t-out",
  "t-esc",
  "t-if",
  "t-elif",
  "t-else",
  "t-foreach",
  "t-as",
  "t-key",
  "t-set",
  "t-value",
  "t-call",
  "t-call-context",
  "t-call-block",
  "t-call-slot",
  "t-set-slot",
  "t-slot-scope",
  "t-props",
  "t-component",
  "t-tag",
  "t-ref",
  "t-model",
  "t-translation",
  "t-translation-context",
  "t-debug",
  "t-log",
]);
const KNOWN_DIRECTIVE_PREFIXES = ["t-on-", "t-model.", "t-translation-context-", "t-custom-"];

function isAttributeDirective(attr: string): boolean {
  return attr === "t-att" || attr.startsWith("t-att-") || attr.startsWith("t-attf-");
}

function isKnownDirective(attr: string): boolean {
  return (
    KNOWN_DIRECTIVES.has(attr) ||
    isAttributeDirective(attr) ||
    KNOWN_DIRECTIVE_PREFIXES.some((prefix) => attr.startsWith(prefix))
  );
}

/**
 * Message for a directive that is left on a node once the parse functions took
 * the ones they handle: it is either unknown, or a known directive that is not
 * supported on this node (or together with the directive `usedWith`).
 */
function directiveMessage(attr: string, node: Element, usedWith?: string): string {
  if (!isKnownDirective(attr)) {
    const hint = REMOVED_DIRECTIVES[attr];
    return `Unknown QWeb directive: '${attr}'${hint ? ` (${hint})` : ""}`;
  }
  if (attr === "t-elif" || attr === "t-else") {
    return "t-elif and t-else directives must be preceded by a t-if or t-elif directive";
  }
  if (attr === "t-translation") {
    return `Directive 't-translation' only accepts the value "off"`;
  }
  if (usedWith) {
    return `Directive '${attr}' cannot be used with '${usedWith}'`;
  }
  return `Directive '${attr}' is not supported on <${node.tagName}> nodes`;
}

function warn(message: string, ctx: ParsingContext) {
  const template = ctx.templateName ? ` (template "${ctx.templateName}")` : "";
  console.warn(`${message}${template}`);
}

/**
 * Before 3.0.0-beta.2, the directives that have no effect were silently
 * ignored: Owl now reports them, but with a warning, as they are still
 * ignored. Throwing would break the templates that are not in the code, such
 * as the views of Odoo customized in a database.
 */
function warnIgnoredDirective(message: string, ctx: ParsingContext) {
  warn(`${message}: it is ignored`, ctx);
}

// Nodes with a t-set-slot directive. Their slot attributes (scope, handlers,
// translation contexts) are read after their content is parsed, so the
// directives of the content must not report them.
const slotDefinitionNodes: WeakSet<Element> = new WeakSet();

function isSlotAttribute(node: Element, attr: string): boolean {
  return (
    slotDefinitionNodes.has(node) &&
    (attr === "t-slot-scope" ||
      attr.startsWith("t-on-") ||
      attr.startsWith("t-translation-context-"))
  );
}

/**
 * Warns if the node still has a directive (a t-* attribute) once the parse
 * functions took the ones they handle: otherwise, it would be silently
 * ignored.
 */
function checkNoUnknownDirective(
  node: Element,
  ctx: ParsingContext,
  isHandled?: (attr: string) => boolean,
  usedWith?: string
) {
  for (const attr of node.getAttributeNames()) {
    if (
      attr.startsWith("t-") &&
      attr !== "t-name" &&
      !isHandled?.(attr) &&
      !isSlotAttribute(node, attr)
    ) {
      warnIgnoredDirective(directiveMessage(attr, node, usedWith), ctx);
    }
  }
}

interface ParsingContext {
  tModelInfo?: TModelInfo | null;
  nameSpace?: string;
  inPreTag: boolean;
  customDirectives?: CustomDirectives;
  templateName?: string;
}

function parseNode(node: Node, ctx: ParsingContext): AST | null {
  if (!(node instanceof Element)) {
    return parseTextCommentNode(node, ctx);
  }
  return (
    parseTCustom(node, ctx) ||
    parseTDebugLog(node, ctx) ||
    parseTForEach(node, ctx) ||
    parseTIf(node, ctx) ||
    parseTTranslation(node, ctx) ||
    parseTTranslationContext(node, ctx) ||
    parseTCall(node, ctx) ||
    parseTCallBlock(node, ctx) ||
    parseTKey(node, ctx) ||
    parseTOutNode(node, ctx) ||
    parseTCallSlot(node, ctx) ||
    parseComponent(node, ctx) ||
    parseDOMNode(node, ctx) ||
    parseTSetNode(node, ctx) ||
    parseTNode(node, ctx)
  );
}

// -----------------------------------------------------------------------------
// <t /> tag
// -----------------------------------------------------------------------------

function parseTNode(node: Element, ctx: ParsingContext): AST | null {
  if (node.tagName !== "t") {
    return null;
  }
  checkNoUnknownDirective(node, ctx);
  return parseChildNodes(node, ctx);
}

// -----------------------------------------------------------------------------
// Text and Comment Nodes
// -----------------------------------------------------------------------------
const lineBreakRE = /[\r\n]/;

function parseTextCommentNode(node: Node, ctx: ParsingContext): AST | null {
  if (node.nodeType === Node.TEXT_NODE) {
    let value = node.textContent || "";
    if (!ctx.inPreTag && lineBreakRE.test(value) && !value.trim()) {
      return null;
    }

    return { type: ASTType.Text, value };
  }
  return null;
}

function parseTCustom(node: Element, ctx: ParsingContext): AST | null {
  if (!ctx.customDirectives) {
    return null;
  }
  const nodeAttrsNames = node.getAttributeNames();
  for (let attr of nodeAttrsNames) {
    if (attr === "t-custom" || attr === "t-custom-") {
      throw new OwlError("Missing custom directive name with t-custom directive");
    }
    if (attr.startsWith("t-custom-")) {
      const directiveName = attr.split(".")[0].slice(9);
      const customDirective = ctx.customDirectives[directiveName];
      if (!customDirective) {
        throw new OwlError(`Custom directive "${directiveName}" is not defined`);
      }
      const value = node.getAttribute(attr)!;
      const modifiers = attr.split(".").slice(1);
      node.removeAttribute(attr);
      try {
        customDirective(node, value, modifiers);
      } catch (error) {
        throw new OwlError(
          `Custom directive "${directiveName}" throw the following error: ${error}`
        );
      }
      return parseNode(node, ctx);
    }
  }
  return null;
}

// -----------------------------------------------------------------------------
// debugging
// -----------------------------------------------------------------------------

function parseTDebugLog(node: Element, ctx: ParsingContext): AST | null {
  if (node.hasAttribute("t-debug")) {
    node.removeAttribute("t-debug");
    const content = parseNode(node, ctx);
    const ast: ASTDebug = {
      type: ASTType.TDebug,
      content,
    };
    if (content?.hasNoRepresentation) {
      ast.hasNoRepresentation = true;
    }
    return ast;
  }

  if (node.hasAttribute("t-log")) {
    const expr = node.getAttribute("t-log")!;
    node.removeAttribute("t-log");
    const content = parseNode(node, ctx);
    const ast: ASTLog = {
      type: ASTType.TLog,
      expr,
      content,
    };
    if (content?.hasNoRepresentation) {
      ast.hasNoRepresentation = true;
    }
    return ast;
  }
  return null;
}

// -----------------------------------------------------------------------------
// Regular dom node
// -----------------------------------------------------------------------------
const ROOT_SVG_TAGS = new Set(["svg", "g", "path"]);

function parseDOMNode(node: Element, ctx: ParsingContext): AST | null {
  const { tagName } = node;
  const dynamicTag = node.getAttribute("t-tag");
  node.removeAttribute("t-tag");
  if (tagName === "t" && !dynamicTag) {
    return null;
  }
  if (tagName.startsWith("block-")) {
    throw new OwlError(`Invalid tag name: '${tagName}'`);
  }
  ctx = Object.assign({}, ctx);
  if (tagName === "pre") {
    ctx.inPreTag = true;
  }

  let ns = !ctx.nameSpace && ROOT_SVG_TAGS.has(tagName) ? "http://www.w3.org/2000/svg" : null;
  const ref = node.getAttribute("t-ref");
  node.removeAttribute("t-ref");

  const nodeAttrsNames = node.getAttributeNames();
  let attrs: ASTDomNode["attrs"] = null;
  let attrsTranslationCtx: ASTDomNode["attrsTranslationCtx"] = null;
  let on: EventHandlers | null = null;
  let model: TModelInfo | null = null;

  for (let attr of nodeAttrsNames) {
    const value = node.getAttribute(attr)!;
    if (attr === "t-on" || attr === "t-on-") {
      throw new OwlError("Missing event name with t-on directive");
    }
    if (attr.startsWith("t-on-")) {
      on = on || {};
      on[attr.slice(5)] = value;
    } else if (attr.startsWith("t-model")) {
      if (!["input", "select", "textarea"].includes(tagName)) {
        throw new OwlError(
          "The t-model directive only works with <input>, <textarea> and <select>"
        );
      }
      const typeAttr = node.getAttribute("type");
      const isInput = tagName === "input";
      const isSelect = tagName === "select";
      const isCheckboxInput = isInput && typeAttr === "checkbox";
      const isRadioInput = isInput && typeAttr === "radio";
      const hasTrimMod = attr.includes(".trim");
      const hasLazyMod = hasTrimMod || attr.includes(".lazy");
      const hasNumberMod = attr.includes(".number");
      const hasProxyMod = attr.includes(".proxy");
      const eventType = isRadioInput ? "click" : isSelect || hasLazyMod ? "change" : "input";

      model = {
        expr: value,
        targetAttr: isCheckboxInput ? "checked" : "value",
        specialInitTargetAttr: isRadioInput ? "checked" : null,
        eventType,
        hasDynamicChildren: false,
        shouldTrim: hasTrimMod,
        shouldNumberize: hasNumberMod,
        isProxy: hasProxyMod,
      };
      if (isSelect) {
        // don't pollute the original ctx
        ctx = Object.assign({}, ctx);
        ctx.tModelInfo = model;
      }
    } else if (attr.startsWith("block-")) {
      throw new OwlError(`Invalid attribute: '${attr}'`);
    } else if (attr === "xmlns") {
      ns = value;
    } else if (attr.startsWith("t-translation-context-")) {
      const attrName = attr.slice(22);
      attrsTranslationCtx = attrsTranslationCtx || {};
      attrsTranslationCtx[attrName] = value;
    } else if (attr !== "t-name") {
      if (isSlotAttribute(node, attr)) {
        // read by the slot definition (see parseComponent)
        continue;
      }
      if (attr.startsWith("t-") && !isAttributeDirective(attr)) {
        if (!attr.startsWith("t-att")) {
          // this one always threw
          throw new OwlError(directiveMessage(attr, node));
        }
        // a misspelled attribute directive (t-attclass, ...)
        warnIgnoredDirective(directiveMessage(attr, node), ctx);
        continue;
      }
      const tModel = ctx.tModelInfo;
      if (tModel && ["t-att-value", "t-attf-value"].includes(attr)) {
        tModel.hasDynamicChildren = true;
      }
      attrs = attrs || {};
      attrs[attr] = value;
    }
  }
  if (ns) {
    ctx.nameSpace = ns;
  }

  const children = parseChildren(node, ctx);
  return {
    type: ASTType.DomNode,
    tag: tagName,
    dynamicTag,
    attrs,
    attrsTranslationCtx,
    on,
    ref,
    content: children,
    model,
    ns,
  };
}

// -----------------------------------------------------------------------------
// t-out
// -----------------------------------------------------------------------------

function parseTOutNode(node: Element, ctx: ParsingContext): AST | null {
  if (!node.hasAttribute("t-out") && !node.hasAttribute("t-esc")) {
    return null;
  }
  if (node.hasAttribute("t-esc")) {
    warn(
      `t-esc has been deprecated in favor of t-out. If the value to render is not wrapped by the "markup" function, it will be escaped`,
      ctx
    );
  }
  const expr = (node.getAttribute("t-out") || node.getAttribute("t-esc"))!;
  node.removeAttribute("t-out");
  node.removeAttribute("t-esc");
  if (node.hasAttribute("t-set")) {
    // the node outputs the value, it has no body
    warnIgnoredDirective(directiveMessage("t-set", node, "t-out"), ctx);
  }

  const tOut: AST = { type: ASTType.TOut, expr, body: null };
  const ref = node.getAttribute("t-ref");
  node.removeAttribute("t-ref");
  const ast = parseNode(node, ctx);
  if (ref && ast?.type !== ASTType.DomNode) {
    warnIgnoredDirective(directiveMessage("t-ref", node), ctx);
  }
  if (!ast) {
    return tOut;
  }
  if (ast.type === ASTType.DomNode) {
    tOut.body = ast.content.length ? ast.content : null;
    return {
      ...ast,
      ref,
      content: [tOut],
    };
  }

  return tOut;
}

// -----------------------------------------------------------------------------
// t-foreach and t-key
// -----------------------------------------------------------------------------

function parseTForEach(node: Element, ctx: ParsingContext): AST | null {
  if (!node.hasAttribute("t-foreach")) {
    return null;
  }
  const html = node.outerHTML;
  const collection = node.getAttribute("t-foreach")!;
  node.removeAttribute("t-foreach");
  const elem = node.getAttribute("t-as") || "";
  node.removeAttribute("t-as");
  const key = node.getAttribute("t-key");
  if (!key) {
    throw new OwlError(
      `"Directive t-foreach should always be used with a t-key!" (expression: t-foreach="${collection}" t-as="${elem}")`
    );
  }
  node.removeAttribute("t-key");
  const body = parseNode(node, ctx);

  if (!body) {
    return null;
  }

  const hasNoTCall = !html.includes("t-call");
  let noFlags = 0;
  if (hasNoTCall && !html.includes(`${elem}_first`)) noFlags |= ForEachNoFlag.First;
  if (hasNoTCall && !html.includes(`${elem}_last`)) noFlags |= ForEachNoFlag.Last;
  if (hasNoTCall && !html.includes(`${elem}_index`)) noFlags |= ForEachNoFlag.Index;
  if (hasNoTCall && !html.includes(`${elem}_value`)) noFlags |= ForEachNoFlag.Value;

  return {
    type: ASTType.TForEach,
    collection,
    elem,
    body,
    key,
    noFlags,
  };
}

function parseTKey(node: Element, ctx: ParsingContext): AST | null {
  if (!node.hasAttribute("t-key")) {
    return null;
  }
  const key = node.getAttribute("t-key")!;
  node.removeAttribute("t-key");
  const content = parseNode(node, ctx);
  if (!content) {
    return null;
  }
  const ast: ASTTKey = {
    type: ASTType.TKey,
    expr: key,
    content,
  };
  if (content.hasNoRepresentation) {
    ast.hasNoRepresentation = true;
  }
  return ast;
}

// -----------------------------------------------------------------------------
// t-call
// -----------------------------------------------------------------------------

function parseTCall(node: Element, ctx: ParsingContext): AST | null {
  if (!node.hasAttribute("t-call")) {
    return null;
  }
  if (node.tagName !== "t") {
    throw new OwlError(
      `Directive 't-call' can only be used on <t> nodes (used on a <${node.tagName}>)`
    );
  }
  const subTemplate = node.getAttribute("t-call")!;
  const context = node.getAttribute("t-call-context");
  node.removeAttribute("t-call");
  node.removeAttribute("t-call-context");
  checkNoUnknownDirective(node, ctx, (attr) => attr.startsWith("t-translation-context-"), "t-call");

  let attrs: Attrs | null = null;
  let attrsTranslationCtx: Attrs | null = null;
  for (let attributeName of node.getAttributeNames()) {
    const value = node.getAttribute(attributeName)!;
    if (attributeName.startsWith("t-translation-context-")) {
      const attrName = attributeName.slice(22);
      attrsTranslationCtx = attrsTranslationCtx || {};
      attrsTranslationCtx[attrName] = value;
    } else {
      attrs = attrs || {};
      attrs[attributeName] = value;
    }
  }

  const body = parseChildNodes(node, ctx);
  return {
    type: ASTType.TCall,
    name: subTemplate,
    attrs,
    attrsTranslationCtx,
    body,
    context,
  };
}

// -----------------------------------------------------------------------------
// t-call-block
// -----------------------------------------------------------------------------

function parseTCallBlock(node: Element, ctx: ParsingContext): AST | null {
  if (!node.hasAttribute("t-call-block")) {
    return null;
  }
  if (node.tagName !== "t") {
    warn(
      `Directive 't-call-block' can only be used on <t> nodes (used on a <${node.tagName}>): the <${node.tagName}> is ignored`,
      ctx
    );
  }
  const name = node.getAttribute("t-call-block")!;
  checkNoUnknownDirective(node, ctx, (attr) => attr === "t-call-block", "t-call-block");
  return {
    type: ASTType.TCallBlock,
    name,
  };
}

// -----------------------------------------------------------------------------
// t-if
// -----------------------------------------------------------------------------

function parseTIf(node: Element, ctx: ParsingContext): AST | null {
  if (!node.hasAttribute("t-if")) {
    return null;
  }
  const condition = node.getAttribute("t-if")!;
  node.removeAttribute("t-if");
  const content = parseNode(node, ctx) || { type: ASTType.Text, value: "" };

  let nextElement = node.nextElementSibling;
  // t-elifs
  const tElifs: any[] = [];
  while (nextElement && nextElement.hasAttribute("t-elif")) {
    const condition = nextElement.getAttribute("t-elif");
    nextElement.removeAttribute("t-elif");
    const tElif = parseNode(nextElement, ctx);
    const next = nextElement.nextElementSibling;
    nextElement.remove();
    nextElement = next;
    if (tElif) {
      tElifs.push({ condition, content: tElif });
    }
  }

  // t-else
  let tElse: AST | null = null;
  if (nextElement && nextElement.hasAttribute("t-else")) {
    nextElement.removeAttribute("t-else");
    tElse = parseNode(nextElement, ctx);
    nextElement.remove();
  }

  return {
    type: ASTType.TIf,
    condition,
    content,
    tElif: tElifs.length ? tElifs : null,
    tElse,
  };
}

// -----------------------------------------------------------------------------
// t-set directive
// -----------------------------------------------------------------------------

function parseTSetNode(node: Element, ctx: ParsingContext): AST | null {
  if (!node.hasAttribute("t-set")) {
    return null;
  }
  checkNoUnknownDirective(node, ctx, (attr) => attr === "t-set" || attr === "t-value", "t-set");
  const name = node.getAttribute("t-set")!;
  const value = node.getAttribute("t-value") || null;
  const defaultValue = node.innerHTML === node.textContent ? node.textContent || null : null;
  let body: AST[] | null = null;
  if (node.textContent !== node.innerHTML) {
    body = parseChildren(node, ctx);
  }
  return { type: ASTType.TSet, name, value, defaultValue, body, hasNoRepresentation: true };
}

// -----------------------------------------------------------------------------
// Components
// -----------------------------------------------------------------------------

// Error messages when trying to use an unsupported directive on a component
const directiveErrorMap = new Map([
  [
    "t-ref",
    "t-ref is no longer supported on components. Consider exposing only the public part of the component's API through a callback prop.",
  ],
  ["t-att", "t-att makes no sense on component: props are already treated as expressions"],
  [
    "t-attf",
    "t-attf is not supported on components: use template strings for string interpolation in props",
  ],
]);

function parseComponent(node: Element, ctx: ParsingContext): AST | null {
  let name = node.tagName;
  const firstLetter = name[0];
  let isDynamic = node.hasAttribute("t-component");

  if (isDynamic && name !== "t") {
    throw new OwlError(
      `Directive 't-component' can only be used on <t> nodes (used on a <${name}>)`
    );
  }

  if (!(firstLetter === firstLetter.toUpperCase() || isDynamic)) {
    return null;
  }
  if (isDynamic) {
    name = node.getAttribute("t-component")!;
    node.removeAttribute("t-component");
  }

  const dynamicProps = node.getAttribute("t-props");
  node.removeAttribute("t-props");

  const defaultSlotScope = node.getAttribute("t-slot-scope");
  node.removeAttribute("t-slot-scope");
  let on: ASTComponent["on"] = null;

  let props: ASTComponent["props"] = null;
  let propsTranslationCtx: ASTComponent["propsTranslationCtx"] = null;
  for (let name of node.getAttributeNames()) {
    const value = node.getAttribute(name)!;
    if (name.startsWith("t-translation-context-")) {
      const attrName = name.slice(22);
      propsTranslationCtx = propsTranslationCtx || {};
      propsTranslationCtx[attrName] = value;
    } else if (name.startsWith("t-")) {
      if (name.startsWith("t-on-")) {
        on = on || {};
        on[name.slice(5)] = value;
      } else {
        const message = directiveErrorMap.get(name.split("-").slice(0, 2).join("-"));
        throw new OwlError(message || `unsupported directive on Component: ${name}`);
      }
    } else {
      props = props || {};
      props[name] = value;
    }
  }

  let slots: ASTComponent["slots"] | null = null;
  if (node.hasChildNodes()) {
    const clone = <Element>node.cloneNode(true);

    // named slots
    const slotNodes = Array.from(clone.querySelectorAll("[t-set-slot]"));
    for (let slotNode of slotNodes) {
      if (slotNode.tagName !== "t") {
        throw new OwlError(
          `Directive 't-set-slot' can only be used on <t> nodes (used on a <${slotNode.tagName}>)`
        );
      }
      const name = slotNode.getAttribute("t-set-slot")!;

      // check if this is defined in a sub component (in which case it should
      // be ignored)
      let el = slotNode.parentElement!;
      let isInSubComponent = false;
      while (el && el !== clone) {
        if (el!.hasAttribute("t-component") || el!.tagName[0] === el!.tagName[0].toUpperCase()) {
          isInSubComponent = true;
          break;
        }
        el = el.parentElement!;
      }
      if (isInSubComponent || !el) {
        continue;
      }

      slotNode.removeAttribute("t-set-slot");
      slotNode.remove();
      // the content is parsed first: a directive on the slot node (t-call,
      // t-tag, t-component, ...) may use the same attributes as the slot
      slotDefinitionNodes.add(slotNode);
      const slotAst = parseNode(slotNode, ctx);
      let on: SlotDefinition["on"] = null;
      let attrs: Attrs | null = null;
      let attrsTranslationCtx: Attrs | null = null;
      let scope: string | null = null;
      for (let attributeName of slotNode.getAttributeNames()) {
        const value = slotNode.getAttribute(attributeName)!;
        if (attributeName === "t-slot-scope") {
          scope = value;
        } else if (attributeName.startsWith("t-translation-context-")) {
          const attrName = attributeName.slice(22);
          attrsTranslationCtx = attrsTranslationCtx || {};
          attrsTranslationCtx[attrName] = value;
        } else if (attributeName.startsWith("t-on-")) {
          on = on || {};
          on[attributeName.slice(5)] = value;
        } else if (!attributeName.startsWith("t-")) {
          // other directives were used by the content of the slot
          attrs = attrs || {};
          attrs[attributeName] = value;
        }
      }
      slots = slots || {};
      slots[name] = { content: slotAst, on, attrs, attrsTranslationCtx, scope };
    }

    // default slot
    const defaultContent = parseChildNodes(clone, ctx);
    slots = slots || {};
    // t-set-slot="default" has priority over content
    if (defaultContent && !slots.default) {
      slots.default = {
        content: defaultContent,
        on: null,
        attrs: null,
        attrsTranslationCtx: null,
        scope: defaultSlotScope,
      };
    }
  }
  return {
    type: ASTType.TComponent,
    name,
    isDynamic,
    dynamicProps,
    props,
    propsTranslationCtx,
    slots,
    on,
  };
}

// -----------------------------------------------------------------------------
// Slots
// -----------------------------------------------------------------------------

function parseTCallSlot(node: Element, ctx: ParsingContext): AST | null {
  if (!node.hasAttribute("t-call-slot")) {
    return null;
  }
  if (node.tagName !== "t") {
    warn(
      `Directive 't-call-slot' can only be used on <t> nodes (used on a <${node.tagName}>): the <${node.tagName}> is ignored`,
      ctx
    );
  }
  const name = node.getAttribute("t-call-slot")!;
  node.removeAttribute("t-call-slot");
  checkNoUnknownDirective(
    node,
    ctx,
    (attr) =>
      attr === "t-props" || attr.startsWith("t-on-") || attr.startsWith("t-translation-context-"),
    "t-call-slot"
  );
  let attrs: Attrs | null = null;
  let attrsTranslationCtx: Attrs | null = null;
  let on: ASTComponent["on"] = null;
  for (let attributeName of node.getAttributeNames()) {
    const value = node.getAttribute(attributeName)!;
    if (attributeName.startsWith("t-on-")) {
      on = on || {};
      on[attributeName.slice(5)] = value;
    } else if (attributeName.startsWith("t-translation-context-")) {
      const attrName = attributeName.slice(22);
      attrsTranslationCtx = attrsTranslationCtx || {};
      attrsTranslationCtx[attrName] = value;
    } else {
      attrs = attrs || {};
      attrs[attributeName] = value;
    }
  }
  return {
    type: ASTType.TCallSlot,
    name,
    attrs,
    attrsTranslationCtx,
    on,
    defaultContent: parseChildNodes(node, ctx),
  };
}

// -----------------------------------------------------------------------------
// Translation
// -----------------------------------------------------------------------------

function wrapInTTranslationAST(r: AST | null) {
  const ast: ASTTranslation = { type: ASTType.TTranslation, content: r };
  if (r?.hasNoRepresentation) {
    ast.hasNoRepresentation = true;
  }
  return ast;
}

function parseTTranslation(node: Element, ctx: ParsingContext): AST | null {
  if (node.getAttribute("t-translation") !== "off") {
    return null;
  }
  node.removeAttribute("t-translation");
  const result = parseNode(node, ctx);
  if (result?.type === ASTType.Multi) {
    const children = result.content.map(wrapInTTranslationAST);
    return makeASTMulti(children);
  }
  return wrapInTTranslationAST(result);
}

// -----------------------------------------------------------------------------
// Translation Context
// -----------------------------------------------------------------------------

function wrapInTTranslationContextAST(r: AST | null, translationCtx: string) {
  const ast: ASTTranslationContext = {
    type: ASTType.TTranslationContext,
    content: r,
    translationCtx,
  };
  if (r?.hasNoRepresentation) {
    ast.hasNoRepresentation = true;
  }
  return ast;
}

function parseTTranslationContext(node: Element, ctx: ParsingContext): AST | null {
  const translationCtx = node.getAttribute("t-translation-context");
  if (translationCtx === null) {
    return null;
  }
  node.removeAttribute("t-translation-context");
  if (!translationCtx) {
    // an empty context is the same as no context
    return parseNode(node, ctx);
  }
  const result = parseNode(node, ctx);
  if (result?.type === ASTType.Multi) {
    const children = result.content.map((c) => wrapInTTranslationContextAST(c, translationCtx));
    return makeASTMulti(children);
  }
  return wrapInTTranslationContextAST(result, translationCtx);
}

// -----------------------------------------------------------------------------
// helpers
// -----------------------------------------------------------------------------

/**
 * Parse all the child nodes of a given node and return a list of ast elements
 */
function parseChildren(node: Element, ctx: ParsingContext): AST[] {
  const children: AST[] = [];
  for (let child of node.childNodes) {
    const childAst = parseNode(child, ctx);
    if (childAst) {
      if (childAst.type === ASTType.Multi) {
        children.push(...childAst.content);
      } else {
        children.push(childAst);
      }
    }
  }
  return children;
}

function makeASTMulti(children: AST[]) {
  const ast: ASTMulti = { type: ASTType.Multi, content: children };
  if (children.every((c) => c.hasNoRepresentation)) {
    ast.hasNoRepresentation = true;
  }
  return ast;
}

/**
 * Parse all the child nodes of a given node and return an ast if possible.
 * In the case there are multiple children, they are wrapped in a astmulti.
 */
function parseChildNodes(node: Element, ctx: ParsingContext): AST | null {
  const children = parseChildren(node, ctx);
  switch (children.length) {
    case 0:
      return null;
    case 1:
      return children[0];
    default:
      return makeASTMulti(children);
  }
}

/**
 * Normalizes the content of an Element so that t-if/t-elif/t-else directives
 * immediately follow one another (by removing empty text nodes or comments).
 * Throws an error when a conditional branching statement is malformed. This
 * function modifies the Element in place.
 *
 * @param el the element containing the tree that should be normalized
 */
function normalizeTIf(el: Element) {
  let tbranch = el.querySelectorAll("[t-elif], [t-else]");
  for (let i = 0, ilen = tbranch.length; i < ilen; i++) {
    let node = tbranch[i];
    let prevElem = node.previousElementSibling!;
    let pattr = (name: string) => prevElem.getAttribute(name);
    let nattr = (name: string) => +!!node.getAttribute(name);
    if (prevElem && (pattr("t-if") || pattr("t-elif"))) {
      if (pattr("t-foreach")) {
        throw new OwlError(
          "t-if cannot stay at the same level as t-foreach when using t-elif or t-else"
        );
      }
      if (
        ["t-if", "t-elif", "t-else"].map(nattr).reduce(function (a, b) {
          return a + b;
        }) > 1
      ) {
        throw new OwlError("Only one conditional branching directive is allowed per node");
      }
      // All text (with only spaces) and comment nodes (nodeType 8) between
      // branch nodes are removed
      let textNode;
      while ((textNode = node.previousSibling) !== prevElem) {
        if (textNode!.nodeValue!.trim().length && textNode!.nodeType !== 8) {
          throw new OwlError("text is not allowed between branching directives");
        }
        textNode!.remove();
      }
    } else {
      throw new OwlError(
        "t-elif and t-else directives must be preceded by a t-if or t-elif directive"
      );
    }
  }
}

/**
 * Normalizes the content of an Element so that t-out directives on components
 * are removed and instead places a <t t-out=""> as the default slot of the
 * component. Also throws if the component already has content. This function
 * modifies the Element in place.
 *
 * @param el the element containing the tree that should be normalized
 */
function normalizeTOut(el: Element) {
  const elements = [...el.querySelectorAll(`[t-out]`)].filter(
    (el) => el.tagName[0] === el.tagName[0].toUpperCase() || el.hasAttribute("t-component")
  );
  for (const el of elements) {
    if (el.childNodes.length) {
      throw new OwlError(`Cannot have t-out on a component that already has content`);
    }
    const value = el.getAttribute("t-out");
    el.removeAttribute("t-out");
    const t = el.ownerDocument.createElement("t");
    if (value != null) {
      t.setAttribute("t-out", value);
    }
    el.appendChild(t);
  }
}

/**
 * Normalizes the tree inside a given element and do some preliminary validation
 * on it. This function modifies the Element in place.
 *
 * @param el the element containing the tree that should be normalized
 */
function normalizeXML(el: Element) {
  normalizeTIf(el);
  normalizeTOut(el);
}
