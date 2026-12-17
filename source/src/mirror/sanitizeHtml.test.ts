/**
 * Self-checks for the terminal RawOutput HTML sanitizer.
 *
 * Security policy covered here:
 *  - allowed formatting tags + limited safe style/color are preserved
 *  - script/style/svg/iframe/img payloads, on* handlers and javascript: URLs
 *    are removed; unknown tags degrade to their text children
 *  - both the browser DOMParser path and the pure-JS Node fallback behave the
 *    same way (the engine runs view.ts in Node without a DOM)
 */
/// <reference types="jest" />
import { sanitizeHtml, sanitizeHtmlFallback } from "./sanitizeHtml";

const cases: Array<[name: string, input: string, check: (output: string) => boolean]> = [
  [
    "keeps safe span/style",
    '<span style="color: red; font-weight: bold">hi</span>',
    (o) => o.includes("<span") && o.includes("color:red") && o.includes("font-weight:bold") && o.includes(">hi</span>"),
  ],
  [
    "drops script payload",
    "<span>ok</span><script>alert(1)</script>",
    (o) => !/script|alert/i.test(o) && o.includes("ok"),
  ],
  [
    "drops img/onerror",
    "<img src=x onerror=alert(1)>",
    (o) => !/img|onerror|alert/i.test(o),
  ],
  [
    "removes event handlers",
    '<div onclick="alert(1)" style="background-color:#123456">x</div>',
    (o) => !/onclick|alert/i.test(o) && o.includes("background-color:#123456") && o.includes(">x</div>"),
  ],
  [
    "removes javascript: href",
    '<a href="javascript:alert(1)" onclick="x">click</a>',
    (o) => !/javascript|onclick|href/i.test(o) && o.includes("<a>click</a>"),
  ],
  [
    "removes entity-obfuscated javascript: href",
    '<a href="java&#x73;cript:alert(1)">x</a>',
    (o) => !/javascript|href/i.test(o) && o.includes(">x</a>"),
  ],
  [
    "keeps safe https href with rel",
    '<a href="https://example.com/a">ok</a>',
    (o) => o.includes('href="https://example.com/a"') && o.includes('rel="noopener noreferrer nofollow"'),
  ],
  [
    "drops svg/iframe content",
    '<svg onload=alert(1)><script>alert(2)</script></svg><iframe src="x">bad</iframe>after',
    (o) => !/svg|script|iframe|onload|alert/i.test(o) && o.includes("after"),
  ],
  [
    "drops style tag and unsafe css functions",
    '<style>body{background:url(x)}</style><span style="background-image:url(javascript:alert(1)); color: rgb(1, 2, 3)">x</span>',
    (o) =>
      !/<style|url|javascript|background-image|body/i.test(o) &&
      o.includes("color:rgb(1, 2, 3)") &&
      o.includes(">x</span>"),
  ],
  [
    "drops css expression",
    '<span style="color: expression(alert(1)); color:blue">x</span>',
    (o) => !/expression|alert/i.test(o) && o.includes("color:blue"),
  ],
  [
    "unwraps unknown tags",
    '<custom data-x="1">text <b>bold</b></custom>',
    (o) => !/custom|data-x/i.test(o) && o.includes("text") && o.includes("<b>bold</b>"),
  ],
  ["keeps font color", '<font color="red">x</font>', (o) => o.includes('<font color="red">x</font>')],
];

describe("mirror/sanitizeHtml", () => {
  test.each(cases)("DOM path: %s", (_name, input, check) => {
    const output = sanitizeHtml(input);
    expect(check(output)).toBe(true);
  });

  test.each(cases)("fallback path: %s", (_name, input, check) => {
    const output = sanitizeHtmlFallback(input);
    expect(check(output)).toBe(true);
  });
});
