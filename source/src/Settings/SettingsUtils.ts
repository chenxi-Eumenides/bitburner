import { toggleSuppressErrorModals } from "../ErrorHandling/ErrorState";
import {
  assertAndSanitizeEditorTheme,
  assertAndSanitizeKeyBindings,
  assertAndSanitizeMainTheme,
  assertAndSanitizeStyles,
} from "../JsonSchema/JSONSchemaAssertion";
import { mergePlayerDefinedKeyBindings } from "../utils/KeyBindingUtils";
import { assertObject } from "../utils/TypeAssertion";
import { Settings } from "./Settings";
import { Reviver } from "../utils/GenericReviver";

export function loadSettings(saveString: string) {
  const save: unknown = JSON.parse(saveString, Reviver);
  assertObject(save);
  save.overview && Object.assign(Settings.overview, save.overview);
  try {
    // Sanitize theme data. Invalid theme data may crash the game or make it stuck in the loading page.
    assertAndSanitizeMainTheme(save.theme);
    Object.assign(Settings.theme, save.theme);
  } catch (error) {
    console.error(error);
  }
  try {
    // Sanitize editor theme data. Invalid editor theme data may crash the game when the player opens the script editor.
    assertAndSanitizeEditorTheme(save.EditorTheme);
    Object.assign(Settings.EditorTheme, save.EditorTheme);
  } catch (error) {
    console.error(error);
  }
  try {
    // Sanitize styles.
    assertAndSanitizeStyles(save.styles);
    Object.assign(Settings.styles, save.styles);
  } catch (error) {
    console.error(error);
  }
  /**
   * KeyBindings data does not exist in old save files. Technically, this check is unnecessary. If KeyBindings is
   * undefined, assertAndSanitizeKeyBindings will throw an error, and that error will be caught here. However, it
   * means that there will be an error logged in the console every time the player loads an old save file, and this
   * logged error is kind of a "false positive" one.
   */
  if (save.KeyBindings !== undefined) {
    try {
      // Sanitize key bindings.
      assertAndSanitizeKeyBindings(save.KeyBindings);
      Object.assign(Settings.KeyBindings, save.KeyBindings);
    } catch (error) {
      console.error(error);
    }
  }
  Object.assign(Settings, save, {
    overview: Settings.overview,
    theme: Settings.theme,
    EditorTheme: Settings.EditorTheme,
    styles: Settings.styles,
    KeyBindings: Settings.KeyBindings,
  });
  // Legacy client-side Remote API settings were removed; drop them from old saves.
  const legacySettings = Settings as unknown as Record<string, unknown>;
  for (const legacyKey of [
    "RemoteFileApiAddress",
    "RemoteFileApiPort",
    "RemoteFileApiReconnectionDelay",
    "UseWssForRemoteFileApi",
  ]) {
    Reflect.deleteProperty(legacySettings, legacyKey);
  }
  // Merge Settings.KeyBindings with DefaultKeyBindings.
  mergePlayerDefinedKeyBindings(Settings.KeyBindings);

  // Set up initial state for error modal suppression
  toggleSuppressErrorModals(Settings.SuppressErrorModals, true);

  // Disable this feature for existing save files.
  if (save.MonacoAutoSaveOnFocusChange === undefined) {
    Settings.MonacoAutoSaveOnFocusChange = false;
  }
}
