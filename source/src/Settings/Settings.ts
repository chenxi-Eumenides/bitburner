import type { CursorBlinking, CursorStyle, Minimap, StickyScroll, WordWrapOptions } from "../ScriptEditor/ui/Options";
import { defaultMonacoTheme } from "../ScriptEditor/ui/themes";
import { defaultStyles } from "../Themes/Styles";
import { defaultTheme } from "../Themes/Themes";
import type { PlayerDefinedKeyBindingsType } from "../utils/KeyBindingUtils";
import { OwnedAugmentationsOrderSetting, PurchaseAugmentationsOrderSetting } from "./SettingEnums";
import { IS_CLIENT, isMirrorLoading } from "../mirror/bypass";

/**
 * Avoid a static import of mirror/client here: Settings is imported by
 * formatNumber during module initialization, while mirror/client imports
 * hydrate/formatting modules. A static import creates a circular dependency
 * and breaks initialization order. mirror/client installs this hook on load;
 * dynamic import is only a fallback for early calls.
 */
function sendSettingsCommand(payload: Record<string, unknown>): void {
  const hook = (globalThis as { __bitburnerSendCommand?: (type: string, payload: Record<string, unknown>) => Promise<unknown> })
    .__bitburnerSendCommand;
  if (typeof hook === "function") {
    void hook("settings.update", payload);
    return;
  }
  void import("../mirror/client").then((m) => m.sendCommand("settings.update", payload));
}

/** The raw settings object. On the browser client `Settings` (below) is a Proxy
 * around it that forwards writes to the server instead of applying them locally. */
const rawSettings = {
  /** How many servers per page */
  ActiveScriptsServerPageSize: 10,
  /** How many scripts per page */
  ActiveScriptsScriptPageSize: 10,
  /** Script + args to launch on game load */
  AutoexecScript: "",
  /** How often the game should autosave the player's progress, in seconds. */
  AutosaveInterval: 60,
  /** Whether to render city as list of buttons. */
  DisableASCIIArt: false,
  /** Whether global keyboard shortcuts should be disabled throughout the game. */
  DisableHotkeys: false,
  /** Whether text effects such as corruption should be disabled. */
  DisableTextEffects: false,
  /** Whether overview progress bars should be visible. */
  DisableOverviewProgressBars: false,
  /** Whether to enable bash hotkeys */
  EnableBashHotkeys: false,
  /** Whether to enable terminal history search */
  EnableHistorySearch: false,
  /** Whether to show IPvGO in a traditional stone-and-shell-on-wood style, or the cyberpunk style */
  GoTraditionalStyle: false,
  /** Timestamps format string */
  TimestampsFormat: "",
  /** Locale used for display numbers. */
  Locale: "en",
  /** Limit the number of recently killed script entries being tracked. */
  MaxRecentScriptsCapacity: 50,
  /** Limit the number of log entries for each script being executed on each server. */
  MaxLogCapacity: 50,
  /** Limit how many entries can be written to a Netscript Port before entries start to get pushed out. */
  MaxPortCapacity: 50,
  /** Limit the number of entries in the terminal. */
  MaxTerminalCapacity: 500,
  /** IP address the Remote File API client will try to connect to. Default localhost . */
  RemoteFileApiAddress: "localhost",
  /** Port the Remote File API client will try to connect to. 0 to disable. */
  RemoteFileApiPort: 0,
  /** Automatically reconnect to the Remote File API client after this delay. Set it 0 to disable. */
  RemoteFileApiReconnectionDelay: 0,
  /** Use wss instead of ws when connecting to RFA clients */
  UseWssForRemoteFileApi: false,
  /** Whether to save the game when the player saves any file. */
  SaveGameOnFileSave: true,
  /** Whether to hide the confirmation dialog for augmentation purchases. */
  SuppressBuyAugmentationConfirmation: false,
  /** Whether to hide the info dialog for script errors. */
  SuppressErrorModals: false,
  /** Whether to hide the dialog showing new faction invites. */
  SuppressFactionInvites: false,
  /** Whether to hide the dialog when the player receives a new message file. */
  SuppressMessages: false,
  /** Whether to hide the confirmation dialog when the player attempts to travel between cities. */
  SuppressTravelConfirmation: false,
  /** Whether to hide the dialog when the player's Bladeburner actions are cancelled. */
  SuppressBladeburnerPopup: false,
  /** Whether to hide dialogs for stock market actions. */
  SuppressTIXPopup: false,
  /** Whether to hide the toast alert when the game is saved. */
  SuppressSavedGameToast: false,
  /** Whether to skip the pop-ups shown on load (offline summary, beta changelog, focused work page). */
  SuppressLoadPopups: false,
  /** Whether to hide the toast warning when the autosave is disabled. */
  SuppressAutosaveDisabledWarnings: false,
  /** Whether to enable the save data backup reminder. */
  EnableSaveDataBackupReminder: true,
  /** Whether to GiB instead of GB. */
  UseIEC60027_2: false,
  /** Whether to display intermediary time unit when their value is null */
  ShowMiddleNullTimeUnit: false,
  /** Whether the game should skip saving the running scripts to the save file. */
  ExcludeRunningScriptsFromSave: false,
  /**  Whether the game's sidebar is opened. */
  IsSidebarOpened: true,
  /** Tail rendering interval in ms */
  TailRenderInterval: 1000,
  /** Theme colors. */
  theme: { ...defaultTheme },
  /** Interface styles. */
  styles: { ...defaultStyles },
  /** Character overview settings. */
  overview: { x: 0, y: 0, opened: true },
  /**  Script editor theme data. */
  EditorTheme: { ...defaultMonacoTheme },
  /** Order to display the player's owned Augmentations/Source Files. */
  OwnedAugmentationsOrder: OwnedAugmentationsOrderSetting.AcquisitionTime,
  /** What order the Augmentations should be displayed in when purchasing from a Faction. */
  PurchaseAugmentationsOrder: PurchaseAugmentationsOrderSetting.Default,
  /** Script editor theme. */
  MonacoTheme: "monokai",
  /** Whether to use spaces instead of tabs for indentation */
  MonacoInsertSpaces: true,
  /** Size of indentation */
  MonacoTabSize: 2,
  /** Whether to auto detect indentation settings per-file based on contents */
  MonacoDetectIndentation: false,
  /** Font Family for script editor. */
  MonacoFontFamily: "JetBrainsMono",
  /** Text size for script editor. */
  MonacoFontSize: 20,
  /** Whether to use font ligatures in the script editor */
  MonacoFontLigatures: false,
  /** Whether to use Vim mod by default in the script editor */
  MonacoDefaultToVim: false,
  /** Word wrap setting for Script Editor. */
  MonacoWordWrap: "off" as WordWrapOptions,
  /** Whether to run Beautify code formatter on save */
  MonacoBeautifyOnSave: false,
  /** Control the cursor style*/
  MonacoCursorStyle: "line" as CursorStyle,
  /** Control the cursor animation style */
  MonacoCursorBlinking: "blink" as CursorBlinking,
  /** Toggle use of Sticky Scroll in the Script Editor */
  MonacoStickyScroll: { enabled: false } as StickyScroll,
  /** Whether to show minimap in the script editor */
  MonacoMinimap: { enabled: true } as Minimap,
  /** Whether to autosave on focus change */
  MonacoAutoSaveOnFocusChange: true,
  /** Whether to hide trailing zeroes on fractional part of decimal */
  hideTrailingDecimalZeros: false,
  /** Whether to hide thousands separators. */
  hideThousandsSeparator: false,
  /** Whether to use engineering notation instead of scientific for exponential form. */
  useEngineeringNotation: false,
  /** Whether to disable suffixes and always use exponential form (scientific or engineering). */
  disableSuffixes: false,
  /** The default amount of digits displayed after the decimal separator. */
  fractionalDigits: 3,
  /** Currency symbol used for displaying money. */
  CurrencySymbol: "$",
  /** Whether to show the currency symbol after the money value. */
  CurrencySymbolAfterValue: false,
  /**
   * Player-defined key bindings. Don't use this property directly. It must be merged with DefaultKeyBindings in
   * src\utils\KeyBindingUtils.ts.
   */
  KeyBindings: {} as PlayerDefinedKeyBindingsType,
  /** Whether to sync Steam achievements */
  SyncSteamAchievements: true,
};

/**
 * Universal client write-path for Settings (DESIGN.md section 6, PROTOCOL.md
 * section 7): on the browser client, every top-level UI assignment
 * (`Settings.X = ...`) is forwarded to the server as a `settings.update`
 * command instead of being applied locally; the server broadcasts the change
 * back and the mirror applies it. During snapshot hydration (and patch
 * application) writes go straight to the raw object, because that data comes
 * from the server already.
 *
 * Notes:
 * - Unknown keys (not present on the raw object) are written locally to keep
 *   internal bookkeeping working; the server validates keys of its own copy.
 * - Nested writes (`Settings.theme.x = ...`) are not observable by a top-level
 *   proxy. No such write exists in the codebase; whole-object replacement
 *   (`Settings.theme = {...}`) IS captured.
 */
const settingsProxyHandler: ProxyHandler<typeof rawSettings> = {
  set(target, property, value, receiver): boolean {
    if (typeof property !== "string" || !IS_CLIENT || isMirrorLoading()) {
      return Reflect.set(target, property, value, receiver);
    }
    if (!(property in target)) {
      // Not a known Settings key: apply locally (server keeps its own keys).
      return Reflect.set(target, property, value, receiver);
    }
    sendSettingsCommand({ key: property, value });
    return true;
  },
  deleteProperty(target, property): boolean {
    if (typeof property !== "string" || !IS_CLIENT || isMirrorLoading()) {
      return Reflect.deleteProperty(target, property);
    }
    sendSettingsCommand({ key: property, value: null });
    return true;
  },
};

/** The current options the player has customized to their play style. */
export const Settings = new Proxy(rawSettings, settingsProxyHandler) as typeof rawSettings;
