# Terminal RawOutput HTML sanitization

## Problem

`ns.tprintRaw` / `ns.printRaw` can attach arbitrary HTML via
`dangerouslySetInnerHTML`. `headless/view.ts` copies that HTML into the
`ViewSnapshot`, and `mirror/hydrate.ts` used to inject it into every connected
client's DOM. A script on one client (or a malicious engine/state) could
therefore run HTML/JS on all other clients.

## Defense layers

1. **Engine (Node, no DOM)**: `headless/view.ts` runs `sanitizeHtml()` on
   collected HTML before putting it into the snapshot. In Node there is no
   `DOMParser`, so the module uses its pure-JS allowlist tokenizer
   (`sanitizeHtmlFallback`).
2. **Browser hydration (authoritative)**: `mirror/hydrate.ts` calls
   `sanitizeHtml()` again before `dangerouslySetInnerHTML`. In the browser this
   parses with `DOMParser` and re-serializes only allowlisted tags/attributes
   (`sanitizeHtmlWithDom`). The DOM parse is inert; nothing is executed.

## Policy (`mirror/sanitizeHtml.ts`)

Allowed tags: basic text/formatting (`span`, `div`, `b`, `strong`, `i`, `em`,
`u`, `s`, `strike`, `del`, `ins`, `sub`, `sup`, `small`, `mark`, `br`, `hr`,
`p`, `pre`, `code`, `blockquote`, lists, headings, simple tables, `a`, `font`).

Dropped with content: `script`, `style`, `iframe`, `frame`, `object`, `embed`,
`svg`, `math`, `template`, `noscript`, `link`, `meta`, `base`, forms/controls,
media/canvas, `img`/`picture`, etc.

Unknown tags are unwrapped to their sanitized children/text (no tag emitted).

Allowed attributes:
- `style`: only validated declarations for `color`, `background-color`
  (`background` accepted only as a plain color), `font-weight`, `font-style`,
  `text-decoration(-line)`, `text-align`, `white-space`, `font-size`,
  `line-height`, `font-family` (identifier characters only), `opacity`.
  Values containing CSS escapes, `url(`, `expression(`, `var(`, `attr(`,
  `@import`, `javascript:`, comments, quotes/braces are rejected.
- `a[href]`: only `http://`, `https://`, `mailto:`, `#...` or single-slash
  relative paths after normalizing/removing control characters and whitespace
  (entities decoded first in the DOM path). Always adds
  `rel="noopener noreferrer nofollow"`.
- `font[color]`: validated color value.
- No event handlers (`on*`), no `class`, no `id`, no `src`, no `srcdoc`.

## Intentionally not preserved

Arbitrary layout/CSS (`position`, `display`, margins, external images/fonts,
custom classes) and non-allowlisted tags are not kept; they degrade to safe
text/formatting. This keeps the common tprintRaw color/emphasis/formatting use
cases while prioritizing safety.

## Tests

`mirror/sanitizeHtml.test.ts` exercises both the DOMParser path and the Node
fallback with dangerous payloads and safe formatting cases. Run with the
project's jest command, e.g.:

```
cd source && node node_modules/jest/bin/jest.js --runTestsByPath src/mirror/sanitizeHtml.test.ts
```
