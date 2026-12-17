import "./utils/Protections"; // Side-effect: Protect against certain unrecoverable errors

import React from "react";
import ReactDOM from "react-dom";

import { TTheme as Theme, ThemeEvents, refreshTheme } from "./Themes/ui/Theme";
import { LoadingScreen } from "./ui/LoadingScreen";
import { initElectron } from "./Electron";

import "./css/font.css";

initElectron();
globalThis.React = React;
globalThis.ReactDOM = ReactDOM;
ReactDOM.render(
  <Theme>
    <LoadingScreen />
  </Theme>,
  document.getElementById("root"),
);

// TODO: Remove this workaround when we get rid of material-ui-color and update to React 19+.
/**
 * With built-in MUI components, we usually customize the zIndex via styleOverrides in src\Themes\ui\Theme.tsx. However,
 * material-ui-color uses a prefix for all class names; for example, instead of "MuiPopover-root", it's
 * "ColorPicker-MuiPopover-root". This library does not provide good ways to customize its components extensively, so we
 * have to find a hacky way to work around this problem.
 */
const styleElement = document.createElement("style");
styleElement.textContent = `#color-popover {
  z-index: 20000 !important;
}`;
document.head.appendChild(styleElement);

/**
 * Mirror client: the in-game Remote File API client is not started here. The
 * server exposes the Remote API itself (PROTOCOL.md section 6), so connecting
 * out to external RFA servers from the page is neither needed nor wanted.
 */

function rerender(): void {
  refreshTheme();
  ReactDOM.render(
    <Theme>
      <LoadingScreen />
    </Theme>,
    document.getElementById("root"),
  );
}

(function () {
  ThemeEvents.subscribe(rerender);
})();

/**
 * No "Your work will be lost." unload warning: game state lives on the server
 * and every client re-syncs from the latest snapshot after a refresh.
 */

(function () {
  window.print = () => {
    throw new Error("You accidentally called window.print instead of ns.print");
  };
})();

(function () {
  window.prompt = () => {
    throw new Error("You accidentally called window.prompt instead of ns.prompt");
  };
})();
