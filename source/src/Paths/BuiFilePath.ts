import { Directory } from "./Directory";
import { FilePath } from "./FilePath";
import { TextFilePath, hasTextExtension, resolveTextFilePath } from "./TextFilePath";

/** Browser UI script file extension. Such files are stored as text files and
 * are never executed by the engine; the browser opens them in an isolated UI
 * window. */
export const BUI_EXTENSION = ".bui";

export function hasBuiExtension(path: string): boolean {
  return path.endsWith(BUI_EXTENSION);
}

/** Sanitize a path and require the .bui extension. */
export function resolveBuiFilePath(path: string, base = "" as FilePath | Directory): TextFilePath | null {
  const result = resolveTextFilePath(path, base);
  return result && hasTextExtension(result) && hasBuiExtension(result) ? result : null;
}
