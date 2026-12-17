/**
 * Allowlist sanitizer for terminal RawOutput HTML shared across clients.
 *
 * `ns.tprintRaw` / `ns.printRaw` allow a script to print arbitrary React nodes
 * that may include `dangerouslySetInnerHTML`. The server snapshot carries the
 * HTML string to every connected browser; injecting it as-is would let one
 * script (or one client) execute arbitrary HTML/JS in every other client.
 *
 * Security policy:
 *  - In the browser (hydration), parse with DOMParser and re-serialize only an
 *    allowlist of text/formatting tags. Everything else is either dropped
 *    entirely (active/embedded content such as script/style/iframe/object/svg)
 *    or unwrapped to its sanitized text children.
 *  - Only a small, explicitly validated subset of inline `style` declarations
 *    is kept (colors and basic text formatting). Any value containing CSS
 *    escapes, url(), expression(), var(), @import, etc. is dropped.
 *  - Event handler attributes and URL-bearing attributes are never copied
 *    except a narrowly validated http(s)/mailto/#/relative `href` on <a>.
 *  - In a non-DOM environment (headless engine running view.ts) a pure-JS
 *    tokenizer applies the same tag/style allowlist as defense in depth. It
 *    does not rely on any browser dependency.
 *
 * Visual note: layout/arbitrary CSS (position, display, margins, external
 * images/fonts, custom classes) is intentionally not preserved. Colors,
 * weights, italics, underline, basic spacing/white-space and formatting tags
 * keep the common tprintRaw coloring/emphasis use cases intact; anything that
 * cannot be represented safely degrades to styled/text content.
 */

const ALLOWED_TAGS = new Set([
  "span",
  "div",
  "b",
  "strong",
  "i",
  "em",
  "u",
  "s",
  "strike",
  "del",
  "ins",
  "sub",
  "sup",
  "small",
  "mark",
  "br",
  "hr",
  "p",
  "pre",
  "code",
  "blockquote",
  "ul",
  "ol",
  "li",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "td",
  "th",
  "caption",
  "a",
  "font",
]);

/** Void tags that never have children/closing tags in HTML. */
const VOID_TAGS = new Set(["br", "hr"]);

/**
 * Tags whose content must be discarded entirely (not just the tag). These can
 * execute code, load remote resources, or alter the embedding document.
 */
const DROP_CONTENT_TAGS = new Set([
  "script",
  "style",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "applet",
  "svg",
  "math",
  "template",
  "noscript",
  "noembed",
  "noframes",
  "xmp",
  "plaintext",
  "link",
  "meta",
  "base",
  "title",
  "head",
  "form",
  "input",
  "button",
  "select",
  "option",
  "optgroup",
  "textarea",
  "audio",
  "video",
  "source",
  "track",
  "canvas",
  "map",
  "area",
  "dialog",
  "portal",
  "img",
  "picture",
  "image",
  "use",
]);

const MAX_STYLE_LENGTH = 2000;

function escapeHtmlText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function isAllowedColor(raw: string): boolean {
  const value = raw.trim();
  if (value.length === 0 || value.length > 64) return false;
  // #rgb, #rgba, #rrggbb, #rrggbbaa
  if (/^#[0-9a-f]+$/i.test(value)) {
    return value.length === 4 || value.length === 5 || value.length === 7 || value.length === 9;
  }
  // Named colors, transparent, currentColor. Plain letters cannot escape the
  // declaration or execute code.
  if (/^[a-z]{3,20}$/i.test(value)) return true;
  // rgb()/rgba()/hsl()/hsla() with only numeric/percent/separator characters.
  if (/^(rgb|rgba|hsl|hsla)\(\s*[-+0-9.%\s,/]+\s*\)$/i.test(value)) return true;
  return false;
}

function sanitizeStyleValue(property: string, rawValue: string): string | null {
  const value = rawValue.trim();
  if (value.length === 0 || value.length > 120) return null;
  // Reject anything that could parse as CSS escape, comment, function call
  // (other than validated rgb/hsl), or smuggling delimiter.
  if (/[\\<>{}"']|\/\*|\*\/|url\s*\(|expression\s*\(|javascript\s*:|@import|var\s*\(|attr\s*\(/i.test(value)) {
    return null;
  }
  switch (property) {
    case "color":
    case "background-color":
      return isAllowedColor(value) ? value : null;
    case "background":
      // Only accept a plain color shorthand; anything else (images/urls) is dropped.
      return isAllowedColor(value) ? `background-color:${value}` : null;
    case "font-weight":
      return /^(normal|bold|bolder|lighter|[1-9]00)$/i.test(value) ? value : null;
    case "font-style":
      return /^(normal|italic|oblique)$/i.test(value) ? value : null;
    case "text-decoration":
    case "text-decoration-line":
      return /^(none|underline|overline|line-through)(\s+(underline|overline|line-through))*$/i.test(value) ? value : null;
    case "text-align":
      return /^(left|right|center|justify)$/i.test(value) ? value : null;
    case "white-space":
      return /^(normal|pre|pre-wrap|pre-line|nowrap)$/i.test(value) ? value : null;
    case "font-size": {
      if (!/^\d{1,3}(?:\.\d+)?(px|em|rem|%|pt)$/i.test(value)) return null;
      const numeric = parseFloat(value);
      return numeric > 0 && numeric <= 400 ? value : null;
    }
    case "line-height":
      return /^(normal|\d{1,3}(?:\.\d+)?(?:px|em|rem|%)?)$/i.test(value) ? value : null;
    case "font-family":
      return /^[a-zA-Z0-9 ,_-]{1,100}$/.test(value) ? value : null;
    case "opacity":
      return /^(0(?:\.\d+)?|1(?:\.0+)?)$/.test(value) ? value : null;
    default:
      return null;
  }
}

/** Sanitize an inline style string, returning only allowed declarations. */
export function sanitizeStyleAttribute(style: string | null | undefined): string {
  if (typeof style !== "string" || style.length === 0) return "";
  if (style.length > MAX_STYLE_LENGTH) return "";
  const declarations: string[] = [];
  for (const declaration of style.split(";")) {
    const colon = declaration.indexOf(":");
    if (colon <= 0) continue;
    const property = declaration.slice(0, colon).trim().toLowerCase();
    if (!/^[a-z-]+$/.test(property)) continue;
    const rawValue = declaration.slice(colon + 1).trim();
    const sanitized = sanitizeStyleValue(property, rawValue);
    if (sanitized === null) continue;
    if (sanitized.startsWith("background-color:")) {
      declarations.push(sanitized);
    } else {
      declarations.push(`${property}:${sanitized}`);
    }
  }
  return declarations.join(";");
}

function isSafeUrl(raw: string): boolean {
  const value = raw.trim();
  if (value.length === 0 || value.length > 2048) return false;
  // Remove ASCII control characters and whitespace before checking the scheme;
  // browsers ignore them inside URLs (e.g. "java\nscript:").
  // eslint-disable-next-line no-control-regex
  const normalized = value.replace(/[\u0000-\u0020\u007f]+/g, "").toLowerCase();
  if (normalized.startsWith("http://") || normalized.startsWith("https://") || normalized.startsWith("mailto:")) {
    return true;
  }
  if (normalized.startsWith("#") || (normalized.startsWith("/") && !normalized.startsWith("//"))) {
    return true;
  }
  return false;
}

function decodeBasicEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);?/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&(amp|lt|gt|quot|apos);/gi, (_, name: string) => {
      switch (name.toLowerCase()) {
        case "amp":
          return "&";
        case "lt":
          return "<";
        case "gt":
          return ">";
        case "quot":
          return '"';
        case "apos":
          return "'";
        default:
          return "";
      }
    });
}

// ---------------------------------------------------------------------------
// Browser (DOMParser) implementation
// ---------------------------------------------------------------------------

function buildSanitizedAttributes(element: Element, tag: string): string {
  let attrs = "";
  const style = sanitizeStyleAttribute(element.getAttribute("style"));
  if (style !== "") attrs += ` style="${escapeHtmlAttr(style)}"`;
  if (tag === "a") {
    const href = element.getAttribute("href");
    if (typeof href === "string" && isSafeUrl(href)) {
      attrs += ` href="${escapeHtmlAttr(href.trim())}" rel="noopener noreferrer nofollow"`;
    }
  }
  if (tag === "font") {
    const color = element.getAttribute("color");
    if (typeof color === "string" && isAllowedColor(color)) {
      attrs += ` color="${escapeHtmlAttr(color.trim())}"`;
    }
  }
  return attrs;
}

function serializeDomChildren(parent: Node): string {
  let result = "";
  for (const child of Array.from(parent.childNodes)) {
    result += serializeDomNode(child);
  }
  return result;
}

function serializeDomNode(node: Node): string {
  // 3 = TEXT_NODE, 1 = ELEMENT_NODE (avoids relying on global Node constants).
  if (node.nodeType === 3) return escapeHtmlText(node.nodeValue ?? "");
  if (node.nodeType !== 1) return "";
  const element = node as Element;
  const tag = element.tagName.toLowerCase();
  if (DROP_CONTENT_TAGS.has(tag)) return "";
  if (!ALLOWED_TAGS.has(tag)) return serializeDomChildren(element);
  const attrs = buildSanitizedAttributes(element, tag);
  if (VOID_TAGS.has(tag)) return `<${tag}${attrs}>`;
  return `<${tag}${attrs}>${serializeDomChildren(element)}</${tag}>`;
}

/** DOMParser-based allowlist sanitizer (browser / jsdom). */
export function sanitizeHtmlWithDom(html: string): string {
  const document = new DOMParser().parseFromString(html, "text/html");
  if (!document.body) return "";
  return serializeDomChildren(document.body);
}

// ---------------------------------------------------------------------------
// Pure-JS fallback (non-DOM environments, e.g. headless engine running view.ts)
// ---------------------------------------------------------------------------

function sanitizeFallbackAttributes(tag: string, rawAttributes: string): string {
  let attrs = "";
  const attrRegex = /([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(rawAttributes)) !== null) {
    const name = match[1].toLowerCase();
    const rawValue = match[2] ?? match[3] ?? match[4] ?? "";
    const value = decodeBasicEntities(rawValue);
    if (name === "style") {
      const style = sanitizeStyleAttribute(value);
      if (style !== "") attrs += ` style="${escapeHtmlAttr(style)}"`;
    } else if (tag === "a" && name === "href") {
      if (isSafeUrl(value)) {
        attrs += ` href="${escapeHtmlAttr(value.trim())}" rel="noopener noreferrer nofollow"`;
      }
    } else if (tag === "font" && name === "color") {
      if (isAllowedColor(value)) attrs += ` color="${escapeHtmlAttr(value.trim())}"`;
    }
  }
  return attrs;
}

/** Pure-JS allowlist sanitizer used when DOMParser is unavailable. */
export function sanitizeHtmlFallback(html: string): string {
  if (typeof html !== "string" || html.length === 0) return "";
  let result = "";
  let index = 0;
  while (index < html.length) {
    const nextLt = html.indexOf("<", index);
    if (nextLt === -1) {
      result += escapeHtmlText(html.slice(index));
      break;
    }
    if (nextLt > index) result += escapeHtmlText(html.slice(index, nextLt));

    if (html.startsWith("<!--", nextLt)) {
      const end = html.indexOf("-->", nextLt + 4);
      index = end === -1 ? html.length : end + 3;
      continue;
    }
    if (html.startsWith("<![CDATA[", nextLt)) {
      const end = html.indexOf("]]>", nextLt + 9);
      index = end === -1 ? html.length : end + 3;
      continue;
    }
    const nextChar = html[nextLt + 1];
    if (nextChar === "!" || nextChar === "?") {
      const end = html.indexOf(">", nextLt + 2);
      index = end === -1 ? html.length : end + 1;
      continue;
    }

    const tagMatch = /^<(\/?)\s*([a-zA-Z][a-zA-Z0-9:-]*)/.exec(html.slice(nextLt));
    if (!tagMatch) {
      // Stray "<" in text.
      result += "&lt;";
      index = nextLt + 1;
      continue;
    }
    const isEndTag = tagMatch[1] === "/";
    const tagName = tagMatch[2].toLowerCase();
    const tagStartAfterName = nextLt + tagMatch[0].length;

    // Find the closing ">" while respecting quoted attribute values.
    let cursor = tagStartAfterName;
    let quote: string | null = null;
    while (cursor < html.length) {
      const ch = html[cursor];
      if (quote !== null) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ">") {
        break;
      }
      cursor++;
    }
    if (cursor >= html.length) {
      // Unterminated tag: render the rest as text.
      result += escapeHtmlText(html.slice(nextLt));
      break;
    }

    const rawTagBody = html.slice(tagStartAfterName, cursor);
    const selfClosing = /\/\s*$/.test(rawTagBody);
    const rawAttributes = rawTagBody.replace(/\/\s*$/, "");
    index = cursor + 1;

    if (DROP_CONTENT_TAGS.has(tagName)) {
      if (!isEndTag && !selfClosing) {
        // Skip up to the matching closing tag (case-insensitive).
        const closePattern = new RegExp(`<\\/\\s*${tagName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*>`, "i");
        const rest = html.slice(index);
        const closeMatch = closePattern.exec(rest);
        if (closeMatch) index += closeMatch.index + closeMatch[0].length;
        else index = html.length;
      }
      continue;
    }

    if (!ALLOWED_TAGS.has(tagName)) {
      // Unknown tag: drop the tag itself, keep sanitized children/text.
      continue;
    }

    if (isEndTag) {
      if (!VOID_TAGS.has(tagName)) result += `</${tagName}>`;
      continue;
    }

    const attrs = sanitizeFallbackAttributes(tagName, rawAttributes);
    result += `<${tagName}${attrs}>`;
    if (VOID_TAGS.has(tagName)) continue;
    if (selfClosing) result += `</${tagName}>`;
  }
  return result;
}

/**
 * Sanitize untrusted RawOutput HTML. Uses DOMParser when available (browser
 * hydration) and falls back to a pure-JS allowlist tokenizer elsewhere.
 */
export function sanitizeHtml(html: string): string {
  if (typeof html !== "string" || html.length === 0) return "";
  if (typeof DOMParser !== "undefined") {
    try {
      return sanitizeHtmlWithDom(html);
    } catch (error) {
      console.warn("mirror: DOMParser sanitization failed, using fallback:", error);
    }
  }
  return sanitizeHtmlFallback(html);
}
