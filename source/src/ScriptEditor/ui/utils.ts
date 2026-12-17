import { GetServer } from "../../Server/AllServers";
import { editor, Uri } from "monaco-editor";
import { OpenScript } from "./OpenScript";
import { getFileType, FileType } from "../../utils/ScriptTransformer";
import { throwIfReachable } from "../../utils/helpers/throwIfReachable";
import { dialogBoxCreate } from "../../ui/React/DialogBox";
import { SpecialServers } from "../../Server/data/SpecialServers";
import { SnackbarEvents } from "../../ui/React/Snackbar";
import { ToastVariant } from "../../Enums";
import { EditorEvents } from "../EditorData";
import { Settings } from "../../Settings/Settings";
import { saveGame } from "../../SaveObject";
import { exceptionAlert } from "../../utils/helpers/exceptionAlert";
import { IS_CLIENT } from "../../mirror/bypass";
import { rpcCommand } from "../../mirror/client";
import type { FileChangeAction } from "../../mirror/types";
import type { ContentFilePath } from "../../Paths/ContentFile";

export function getServerCode(scripts: OpenScript[], index: number): string | null {
  const openScript = scripts[index];
  if (!openScript) return null;
  const server = GetServer(openScript.hostname);
  if (server === null) {
    return null;
  }
  const file = server.getContentFile(openScript.path);
  if (file === null) return null;
  // Read the raw field directly; the content getter updates atime metadata.
  const raw = file as unknown as { code?: unknown; text?: unknown };
  if (typeof raw.code === "string") return raw.code;
  if (typeof raw.text === "string") return raw.text;
  return file.content;
}

export function isUnsavedFile(scripts: OpenScript[], index: number): boolean {
  const openScript = scripts[index];
  const serverData = getServerCode(scripts, index);
  if (serverData === null) {
    return true;
  }
  return serverData !== openScript.code;
}

export function reorder(list: unknown[], startIndex: number, endIndex: number): void {
  const [removed] = list.splice(startIndex, 1);
  list.splice(endIndex, 0, removed);
}

export function makeModel(hostname: string, filename: string, code: string): editor.ITextModel {
  const uri = Uri.from({
    scheme: "memory",
    path: `${hostname}/${filename}`,
  });
  // If there is a model with this URI and it's not disposed, return it.
  const model = editor.getModel(uri);
  if (model && !model.isDisposed()) {
    return model;
  }
  let language;
  const fileType = getFileType(filename);
  switch (fileType) {
    case FileType.PLAINTEXT:
      language = "plaintext";
      break;
    case FileType.JSON:
      language = "json";
      break;
    case FileType.JS:
    case FileType.JSX:
      language = "javascript";
      break;
    case FileType.TS:
    case FileType.TSX:
      language = "typescript";
      break;
    case FileType.NS1:
      language = "javascript";
      break;
    case FileType.CSS:
      language = "css";
      break;
    default:
      throwIfReachable(fileType);
  }
  return editor.createModel(code, language, uri);
}

export function getTabId(hostname: string, filePath: string): string {
  return `${hostname}:/${filePath}`;
}

function emitSavedFile(hostname: string, filePath: ContentFilePath): void {
  // EditorEvents is typed as (hostname, filePath); pass the optional action as
  // a runtime third argument (see mirror/events.ts).
  (EditorEvents.emit as (host: string, path: ContentFilePath, action?: FileChangeAction) => void)(
    hostname,
    filePath,
    "write",
  );
}

/** Save an open file. Returns false when the save failed (error already shown). */
export function saveScript(scriptToSave: OpenScript): boolean {
  const server = GetServer(scriptToSave.hostname);
  if (!server) {
    dialogBoxCreate(`Server ${scriptToSave.hostname} does not exist.`);
    return false;
  }
  // Show a warning message if the file is on a non-home server.
  if (scriptToSave.hostname !== SpecialServers.Home) {
    SnackbarEvents.emit("You saved a file on a non-home server!", ToastVariant.WARNING, 3000);
  }
  if (IS_CLIENT) {
    /**
     * Mirror client: files live on the server. The synchronous RPC writes the
     * file via `file.write` and returns the post-write snapshot, which is
     * applied to the mirror immediately, so code read back after this call sees
     * the saved content. The server handles the save-game-on-file-save behavior
     * itself (original Settings.SaveGameOnFileSave semantics).
     */
    const result = rpcCommand("file.write", {
      hostname: scriptToSave.hostname,
      filename: scriptToSave.path,
      content: scriptToSave.code,
    });
    if (!result.ok) {
      dialogBoxCreate(
        `Failed to save ${scriptToSave.path} on ${scriptToSave.hostname}: ${result.error ?? "unknown error"}`,
      );
      return false;
    }
    scriptToSave.serverCode = scriptToSave.code;
    scriptToSave.deletedOnServer = false;
    emitSavedFile(scriptToSave.hostname, scriptToSave.path);
    return true;
  }
  // This server helper already handles overwriting, etc.
  try {
    server.writeToContentFile(scriptToSave.path, scriptToSave.code);
  } catch (error) {
    dialogBoxCreate(
      `Failed to save ${scriptToSave.path} on ${scriptToSave.hostname}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return false;
  }
  scriptToSave.serverCode = scriptToSave.code;
  scriptToSave.deletedOnServer = false;

  emitSavedFile(scriptToSave.hostname, scriptToSave.path);

  if (Settings.SaveGameOnFileSave) {
    saveGame().catch((error) => exceptionAlert(error));
  }
  return true;
}
