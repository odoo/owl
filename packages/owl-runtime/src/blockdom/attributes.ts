export type Setter = (this: HTMLElement, value: any) => void;

let elemSetAttribute: typeof Element.prototype.setAttribute;
let removeAttribute: typeof Element.prototype.removeAttribute;
let tokenListAdd: typeof DOMTokenList.prototype.add;
let tokenListRemove: typeof DOMTokenList.prototype.remove;
if (typeof Element !== "undefined") {
  ({ setAttribute: elemSetAttribute, removeAttribute } = Element.prototype);
  const tokenList = DOMTokenList.prototype;
  tokenListAdd = tokenList.add;
  tokenListRemove = tokenList.remove;
}
const isArray = Array.isArray;
const { split, trim } = String.prototype;
const wordRegexp = /\s+/;

/**
 * We regroup here all code related to updating attributes in a very loose sense:
 * attributes, properties and classs are all managed by the functions in this
 * file.
 */

function setAttribute(this: HTMLElement, key: string, value: any) {
  switch (value) {
    case false:
    case null:
    case undefined:
      removeAttribute.call(this, key);
      break;
    case true:
      elemSetAttribute.call(this, key, "");
      break;
    default:
      elemSetAttribute.call(this, key, value);
  }
}

export function makePropSetter(name: string): Setter {
  return function setProp(this: HTMLElement, value: any) {
    // support 0, fallback to empty string for other falsy values
    (this as any)[name] = value === 0 ? 0 : value ? value.valueOf() : "";
  };
}

export function createAttrUpdater(attr: string): Setter {
  return function (this: HTMLElement, value: any) {
    setAttribute.call(this, attr, value);
  };
}

export function attrsSetter(this: HTMLElement, attrs: any) {
  if (isArray(attrs)) {
    if (attrs[0] === "class") {
      setClass.call(this, attrs[1]);
    } else if (attrs[0] === "style") {
      setStyle.call(this, attrs[1]);
    } else {
      setAttribute.call(this, attrs[0], attrs[1]);
    }
  } else {
    for (let k in attrs) {
      if (k === "class") {
        setClass.call(this, attrs[k]);
      } else if (k === "style") {
        setStyle.call(this, attrs[k]);
      } else {
        setAttribute.call(this, k, attrs[k]);
      }
    }
  }
}

export function attrsUpdater(this: HTMLElement, attrs: any, oldAttrs: any) {
  if (isArray(attrs)) {
    const name = attrs[0];
    const val = attrs[1];
    if (name === oldAttrs[0]) {
      if (val === oldAttrs[1]) {
        return;
      }
      if (name === "class") {
        updateClass.call(this, val, oldAttrs[1]);
      } else if (name === "style") {
        updateStyle.call(this, val, oldAttrs[1]);
      } else {
        setAttribute.call(this, name, val);
      }
    } else {
      removeAttribute.call(this, oldAttrs[0]);
      setAttribute.call(this, name, val);
    }
  } else {
    for (let k in oldAttrs) {
      if (!(k in attrs)) {
        if (k === "class") {
          updateClass.call(this, "", oldAttrs[k]);
        } else if (k === "style") {
          updateStyle.call(this, "", oldAttrs[k]);
        } else {
          removeAttribute.call(this, k);
        }
      }
    }
    for (let k in attrs) {
      const val = attrs[k];
      if (val !== oldAttrs[k]) {
        if (k === "class") {
          updateClass.call(this, val, oldAttrs[k]);
        } else if (k === "style") {
          updateStyle.call(this, val, oldAttrs[k]);
        } else {
          setAttribute.call(this, k, val);
        }
      }
    }
  }
}

function toClassObj(expr: string | number | { [c: string]: any }) {
  const result: { [c: string]: any } = {};
  switch (typeof expr) {
    case "string":
      // we transform here a list of classes into an object:
      //  'hey you' becomes {hey: true, you: true}
      const str = trim.call(expr);
      if (!str) {
        return {};
      }
      let words = split.call(str, wordRegexp);
      for (let i = 0, l = words.length; i < l; i++) {
        result[words[i]] = true;
      }
      return result;
    case "object":
      // this is already an object but we may need to split keys:
      // {'a': true, 'b c': true} should become {a: true, b: true, c: true}
      for (let key in expr as any) {
        const value = (expr as any)[key];
        if (value) {
          key = trim.call(key);
          if (!key) {
            continue;
          }
          const words = split.call(key, wordRegexp);
          for (let word of words) {
            result[word] = value;
          }
        }
      }
      return result;

    case "undefined":
      return {};
    case "number":
      return { [expr as number]: true };
    default:
      return { [expr as any]: true };
  }
}

// ---------------------------------------------------------------------------
// Style
// ---------------------------------------------------------------------------

const CSS_PROP_CACHE: { [key: string]: string } = {};

function toKebabCase(prop: string): string {
  if (prop in CSS_PROP_CACHE) {
    return CSS_PROP_CACHE[prop];
  }
  const result = prop.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase());
  CSS_PROP_CACHE[prop] = result;
  return result;
}

const IMPORTANT_RE = /\s*!\s*important\s*$/i;

function setStyleProp(style: CSSStyleDeclaration, prop: string, value: string) {
  if (IMPORTANT_RE.test(value)) {
    style.setProperty(prop, value.replace(IMPORTANT_RE, ""), "important");
  } else {
    style.setProperty(prop, value);
  }
}

function toStyleObj(expr: string | { [prop: string]: any }): { [prop: string]: string } {
  const result: { [prop: string]: string } = {};
  switch (typeof expr) {
    case "string": {
      const str = expr;
      const len = str.length;
      let i = 0;
      while (i < len) {
        const start = i;
        let depth = 0;
        let quote = 0;
        while (i < len) {
          const c = str.charCodeAt(i);
          if (quote) {
            if (c === 92 /* \ */) {
              i += 2;
              continue;
            }
            if (c === quote) {
              quote = 0;
            }
          } else if (c === 34 /* " */ || c === 39 /* ' */) {
            quote = c;
          } else if (c === 40 /* ( */) {
            depth++;
          } else if (c === 41 /* ) */) {
            if (depth > 0) depth--;
          } else if (c === 59 /* ; */ && depth === 0) {
            break;
          }
          i++;
        }
        const part = trim.call(str.slice(start, i));
        i++;
        if (!part) {
          continue;
        }
        const colonIdx = part.indexOf(":");
        if (colonIdx === -1) {
          continue;
        }
        const prop = trim.call(part.slice(0, colonIdx));
        const value = trim.call(part.slice(colonIdx + 1));
        if (prop && value && value !== "undefined") {
          result[prop] = value;
        }
      }
      return result;
    }
    case "object":
      for (let prop in expr as any) {
        const value = (expr as any)[prop];
        if (value || value === 0) {
          result[toKebabCase(prop)] = String(value);
        }
      }
      return result;
    default:
      return {};
  }
}

// ---------------------------------------------------------------------------
// Class
// ---------------------------------------------------------------------------

export function setClass(this: HTMLElement, val: any) {
  if (val === "") return;
  val = toClassObj(val);
  for (let k in val) {
    tokenListAdd.call(this.classList, k);
  }
}

export function updateClass(this: HTMLElement, val: any, oldVal: any) {
  oldVal = oldVal === "" ? {} : toClassObj(oldVal);
  val = val === "" ? {} : toClassObj(val);
  for (let k in oldVal) {
    if (!(k in val)) {
      tokenListRemove.call(this.classList, k);
    }
  }
  for (let k in val) {
    if (val[k] !== oldVal[k]) {
      tokenListAdd.call(this.classList, k);
    }
  }
}

// ---------------------------------------------------------------------------
// Style setters
// ---------------------------------------------------------------------------

export function setStyle(this: HTMLElement, val: any) {
  val = val === "" ? {} : toStyleObj(val);
  const style = this.style;
  for (let prop in val) {
    setStyleProp(style, prop, val[prop]);
  }
}

export function updateStyle(this: HTMLElement, val: any, oldVal: any) {
  oldVal = oldVal === "" ? {} : toStyleObj(oldVal);
  val = val === "" ? {} : toStyleObj(val);
  const style = this.style;
  for (let prop in oldVal) {
    if (!(prop in val)) {
      style.removeProperty(prop);
    }
  }
  // Properties are applied in declaration order. Re-setting a shorthand (e.g.
  // `background`, `margin`) resets the longhands it covers, so once any property
  // has been re-applied we must also re-apply every following property, even if
  // its value is unchanged, otherwise an earlier shorthand silently clobbers it.
  let changed = false;
  for (let prop in val) {
    if (changed || val[prop] !== oldVal[prop]) {
      setStyleProp(style, prop, val[prop]);
      changed = true;
    }
  }
  if (!style.cssText) {
    removeAttribute.call(this, "style");
  }
}
