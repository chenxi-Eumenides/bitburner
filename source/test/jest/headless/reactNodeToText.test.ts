import React from "react";
import { Typography } from "@mui/material";

import { reactNodeToText } from "../../../src/headless/view";
import { Money } from "../../../src/ui/React/Money";
import { Reputation } from "../../../src/ui/React/Reputation";
import { Hashes } from "../../../src/ui/React/Hashes";
import { Favor } from "../../../src/ui/React/Favor";
import { MoneyRate } from "../../../src/ui/React/MoneyRate";
import { ReputationRate } from "../../../src/ui/React/ReputationRate";
import { HashRate } from "../../../src/ui/React/HashRate";
import { formatFavor, formatHashes, formatMoney, formatReputation } from "../../../src/ui/formatNumber";

describe("reactNodeToText", () => {
  test("converts <br /> to a newline", () => {
    expect(reactNodeToText(React.createElement("br"))).toBe("\n");
    expect(reactNodeToText(React.createElement(React.Fragment, null, "a", React.createElement("br"), "b"))).toBe(
      "a\nb",
    );
  });

  test("formats <Money>", () => {
    const element = React.createElement(Money, { money: 1234 });
    expect(reactNodeToText(element)).toBe(formatMoney(1234));
  });

  test("formats <Reputation> for numbers and strings", () => {
    expect(reactNodeToText(React.createElement(Reputation, { reputation: 1234 }))).toBe(formatReputation(1234));
    expect(reactNodeToText(React.createElement(Reputation, { reputation: "已保存" }))).toBe("已保存");
  });

  test("formats <Hashes> for numbers and strings", () => {
    expect(reactNodeToText(React.createElement(Hashes, { hashes: 1234 }))).toBe(formatHashes(1234));
    expect(reactNodeToText(React.createElement(Hashes, { hashes: "12 h / s" }))).toBe("12 h / s");
  });

  test("formats <Favor>", () => {
    const element = React.createElement(Favor, { favor: 12.5 });
    expect(reactNodeToText(element)).toBe(formatFavor(12.5));
  });

  test("formats <MoneyRate>, <ReputationRate> and <HashRate>", () => {
    expect(reactNodeToText(React.createElement(MoneyRate, { money: 0.5 }))).toBe(`${formatMoney(0.5, false)}/秒`);
    expect(
      reactNodeToText(React.createElement(MoneyRate, { money: 0.0005, useExponentialFormForSmallValue: true })),
    ).toBe(`${formatMoney(0.0005, true)}/秒`);
    expect(reactNodeToText(React.createElement(ReputationRate, { reputation: 1000 }))).toBe(
      `${formatReputation(1000)} / 秒`,
    );
    expect(reactNodeToText(React.createElement(HashRate, { hashes: 1000 }))).toBe(`${formatHashes(1000)} h / s`);
  });

  test("formats nested Typography as block elements and empty Typography as empty string", () => {
    const nested = React.createElement(
      Typography,
      // MUI's polymorphic `component` prop is not reflected in this overload; tests only render the element.
      { component: "div" } as never,
      React.createElement(Typography, null, "第一行"),
      React.createElement(Typography, null, "第二行"),
    );
    expect(reactNodeToText(nested)).toBe("第一行\n第二行");
    expect(reactNodeToText(React.createElement(Typography))).toBe("");
  });

  test("formats MessageHelpers-style JSX without placeholder text", () => {
    const element = React.createElement(
      React.Fragment,
      null,
      "收到来自未知发件人的消息：",
      React.createElement("br"),
      React.createElement("br"),
      React.createElement("i", null, "message body"),
      React.createElement("br"),
      React.createElement("br"),
      "这条消息已以 test.msg 的名义保存到你的家用电脑上。",
    );
    const text = reactNodeToText(element);
    expect(text).toBe("收到来自未知发件人的消息：\n\nmessage body\n\n这条消息已以 test.msg 的名义保存到你的家用电脑上。");
    expect(text).not.toContain("[ui element]");
  });

  test("formats Work finish-style text containing <br /> and <Reputation>", () => {
    const element = React.createElement(
      React.Fragment,
      null,
      "你获得了 ",
      React.createElement(Reputation, { reputation: 1234 }),
      " 声望。",
      React.createElement("br"),
      "该派系目前总共拥有 ",
      React.createElement(Reputation, { reputation: 5678 }),
      " 声望。",
    );
    expect(reactNodeToText(element)).toBe(
      `你获得了 ${formatReputation(1234)} 声望。\n该派系目前总共拥有 ${formatReputation(5678)} 声望。`,
    );
  });

  test("returns an empty string for unknown empty elements", () => {
    function UnknownEmpty(): null {
      return null;
    }
    expect(reactNodeToText(React.createElement(UnknownEmpty))).toBe("");
    expect(reactNodeToText(React.createElement("div"))).toBe("");
    expect(reactNodeToText(React.createElement("span"))).toBe("");
    expect(reactNodeToText(React.createElement("span"))).not.toContain("[ui element]");
  });

  test("recurses through unknown components that have children", () => {
    function UnknownWrapper({ children }: { children?: React.ReactNode }): React.ReactElement {
      return React.createElement("div", null, children);
    }
    expect(reactNodeToText(React.createElement(UnknownWrapper, null, "内容"))).toBe("内容");
  });
});
