import { GetAllServers } from "../Server/AllServers";
import type { BaseServer } from "../Server/BaseServer";
import { DarknetServer } from "../Server/DarknetServer";
import { SpecialServers } from "../Server/data/SpecialServers";
import { resolveDirectory, root } from "../Paths/Directory";
import { resolveFilePath } from "../Paths/FilePath";
import { hasScriptExtension, validScriptExtensions } from "../Paths/ScriptFilePath";
import { hasTextExtension, validTextExtensions } from "../Paths/TextFilePath";

export type PanelPosition =
  | { kind: "servers" }
  | {
      kind: "directory";
      hostname: string;
      /** Directory path relative to the server root, without leading or trailing slashes. Root is "". */
      path: string;
    };

export type FileKind = "script" | "text" | "program" | "contract" | "message" | "cache";

export interface ServerFileEntry {
  /** Full path on the server (no leading slash). */
  path: string;
  kind: FileKind;
  editable: boolean;
}

export interface DirectoryEntry {
  name: string;
  /** Full path on the server (no leading slash), or directory path without trailing slash. */
  fullPath: string;
  isDirectory: boolean;
  kind?: FileKind;
  editable?: boolean;
}

export interface DragFilePayload {
  hostname: string;
  filename: string;
  name: string;
}

export interface FileDragState extends DragFilePayload {
  sourcePanel: number;
}

export const DRAG_FILE_MIME = "application/x-bitburner-file";

export const SERVER_LIST_POSITION: PanelPosition = { kind: "servers" };

/** Servers the player can manage: admin rights, excluding the hidden darkweb server. Home comes first. */
export function getAccessibleServers(): BaseServer[] {
  return GetAllServers()
    .filter((server) => server.hasAdminRights && server.hostname !== SpecialServers.DarkWeb)
    .sort((a, b) => {
      if (a.hostname === SpecialServers.Home) return -1;
      if (b.hostname === SpecialServers.Home) return 1;
      return a.hostname.localeCompare(b.hostname);
    });
}

/** Collect all files visible on a server without mutating the server object. */
export function listServerFiles(server: BaseServer): ServerFileEntry[] {
  const files = new Map<string, ServerFileEntry>();

  for (const path of server.scripts.keys()) {
    const editable = hasScriptExtension(path) && server.getContentFile(path) !== null;
    files.set(path, { path, kind: "script", editable });
  }
  for (const path of server.textFiles.keys()) {
    const editable = hasTextExtension(path) && server.getContentFile(path) !== null;
    files.set(path, { path, kind: "text", editable });
  }
  for (const program of server.programs) {
    const path = String(program);
    if (!files.has(path)) files.set(path, { path, kind: "program", editable: false });
  }
  for (const contract of server.contracts) {
    const path = String(contract.fn);
    if (!files.has(path)) files.set(path, { path, kind: "contract", editable: false });
  }
  for (const message of server.messages) {
    const path = String(message);
    if (!files.has(path)) files.set(path, { path, kind: "message", editable: false });
  }
  if (server instanceof DarknetServer) {
    for (const cache of server.caches) {
      const path = String(cache);
      if (!files.has(path)) files.set(path, { path, kind: "cache", editable: false });
    }
  }

  return [...files.values()];
}

export function serverHasFile(server: BaseServer, filename: string): boolean {
  return listServerFiles(server).some((file) => file.path === filename);
}

/**
 * List direct children of a directory. Folders are derived from the file paths, so empty directories never exist and
 * disappear automatically when their last file is removed.
 */
export function listDirectory(
  server: BaseServer,
  directoryPath: string,
): { folders: DirectoryEntry[]; files: DirectoryEntry[] } {
  const prefix = directoryPath ? `${directoryPath}/` : "";
  const folderMap = new Map<string, DirectoryEntry>();
  const files: DirectoryEntry[] = [];

  for (const file of listServerFiles(server)) {
    if (prefix && !file.path.startsWith(prefix)) continue;
    const rest = prefix ? file.path.slice(prefix.length) : file.path;
    if (!rest) continue;

    const slashIndex = rest.indexOf("/");
    if (slashIndex === -1) {
      files.push({
        name: rest,
        fullPath: file.path,
        isDirectory: false,
        kind: file.kind,
        editable: file.editable,
      });
      continue;
    }

    const folderName = rest.slice(0, slashIndex);
    const folderPath = prefix + folderName;
    if (!folderMap.has(folderPath)) {
      folderMap.set(folderPath, {
        name: folderName,
        fullPath: folderPath,
        isDirectory: true,
      });
    }
  }

  const folders = [...folderMap.values()].sort((a, b) => a.name.localeCompare(b.name));
  files.sort((a, b) => a.name.localeCompare(b.name));
  return { folders, files };
}

export type NewFileValidationResult = { ok: true; filename: string } | { ok: false; error: string };

/**
 * Validate the path typed into the create dialog. A leading "/" resolves from the server root; otherwise the path is
 * relative to the current directory. Slashes create nested folders implicitly, but empty folders cannot be created.
 * Extensions are required and never added.
 */
export function validateNewFileInput(rawInput: string, currentDirectory: string): NewFileValidationResult {
  const input = rawInput.trim();
  if (!input) {
    return { ok: false, error: "请输入文件名" };
  }
  if (input.endsWith("/")) {
    return { ok: false, error: "文件名不能以 / 结尾" };
  }

  const fromRoot = input.startsWith("/");
  const pathWithoutRootMarker = fromRoot ? input.slice(1) : input;
  if (!pathWithoutRootMarker) {
    return { ok: false, error: "请输入文件名" };
  }

  const segments = pathWithoutRootMarker.split("/");
  if (segments.some((segment) => segment.length === 0)) {
    return { ok: false, error: "路径中不能包含空目录段（例如 //）" };
  }
  if (segments.some((segment) => segment === "." || segment === "..")) {
    return { ok: false, error: "路径中不能包含 . 或 .. 段" };
  }

  if (!hasScriptExtension(input) && !hasTextExtension(input)) {
    const lastSegment = segments[segments.length - 1];
    const dotIndex = lastSegment.lastIndexOf(".");
    if (dotIndex <= 0 || dotIndex === lastSegment.length - 1) {
      return { ok: false, error: "必须填写带扩展名的文件名，例如 task.js 或 notes.txt" };
    }
    return {
      ok: false,
      error: `仅支持脚本（${validScriptExtensions.join("、")}）或文本（${validTextExtensions.join("、")}）文件扩展名`,
    };
  }

  let filename: string | null;
  if (fromRoot) {
    filename = resolveFilePath(input, root);
  } else {
    const baseDirectory = currentDirectory ? resolveDirectory(currentDirectory) : root;
    if (baseDirectory === null) {
      return { ok: false, error: `当前目录无效：${currentDirectory}` };
    }
    // resolveFilePath treats paths without a leading path marker as root-based;
    // prefix "./" so a bare input is resolved relative to currentDirectory.
    filename = resolveFilePath(`./${input}`, baseDirectory);
  }
  if (filename === null) {
    return { ok: false, error: "文件名包含非法字符或格式无效" };
  }
  if (!hasScriptExtension(filename) && !hasTextExtension(filename)) {
    return { ok: false, error: "只能创建脚本或文本文件" };
  }
  return { ok: true, filename };
}

export function formatDirectoryPath(hostname: string, directoryPath: string): string {
  return `${hostname}:/${directoryPath}`;
}

export function formatServerFile(hostname: string, filename: string): string {
  return `${hostname}:/${filename}`;
}

export function fileKindLabel(kind: FileKind | undefined): string {
  switch (kind) {
    case "script":
      return "脚本";
    case "text":
      return "文本";
    case "program":
      return "程序";
    case "contract":
      return "合约";
    case "message":
      return "消息";
    case "cache":
      return "缓存";
    default:
      return "";
  }
}

export function parseDragPayload(raw: string): DragFilePayload | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const record = parsed as Record<string, unknown>;
    if (
      typeof record.hostname !== "string" ||
      typeof record.filename !== "string" ||
      typeof record.name !== "string" ||
      record.hostname.length === 0 ||
      record.filename.length === 0
    ) {
      return null;
    }
    return { hostname: record.hostname, filename: record.filename, name: record.name };
  } catch {
    return null;
  }
}

export function getFilenameBasename(pathOrName: string): string {
  const slashIndex = pathOrName.lastIndexOf("/");
  return slashIndex === -1 ? pathOrName : pathOrName.slice(slashIndex + 1);
}
