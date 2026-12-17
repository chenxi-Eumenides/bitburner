import React, { useCallback, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Typography from "@mui/material/Typography";

import { ToastVariant } from "@enums";
import { GetServer } from "../Server/AllServers";
import { Settings } from "../Settings/Settings";
import { useRerender } from "../ui/React/hooks";
import { SnackbarEvents } from "../ui/React/Snackbar";
import { tryCommand } from "../mirror/actions";
import { FilePanel } from "./FilePanel";
import {
  DRAG_FILE_MIME,
  SERVER_LIST_POSITION,
  formatServerFile,
  getFilenameBasename,
  parseDragPayload,
  serverHasFile,
  type DirectoryEntry,
  type DragFilePayload,
  type FileDragState,
  type PanelPosition,
} from "./fileManagerUtils";

interface PendingTransfer {
  sourceHostname: string;
  sourceFilename: string;
  targetHostname: string;
  targetFilename: string;
  command: "file.move" | "file.copy";
}

function isInsideFileManagerItem(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("[data-file-manager-item]") !== null;
}

export function FileManagerRoot(): React.ReactElement {
  useRerender();
  const [positions, setPositions] = useState<[PanelPosition, PanelPosition]>([
    SERVER_LIST_POSITION,
    SERVER_LIST_POSITION,
  ]);
  const [dragState, setDragState] = useState<FileDragState | null>(null);
  const [hoverTarget, setHoverTarget] = useState<number | null>(null);
  const [pendingTransfer, setPendingTransfer] = useState<PendingTransfer | null>(null);

  const setPanelPosition = useCallback((panelIndex: number, position: PanelPosition) => {
    setPositions((previous) => {
      const next: [PanelPosition, PanelPosition] = [previous[0], previous[1]];
      next[panelIndex] = position;
      return next;
    });
  }, []);

  function handleFileDragStart(panelIndex: number, event: React.DragEvent<HTMLElement>, file: DirectoryEntry): void {
    const position = positions[panelIndex];
    if (position.kind !== "directory" || file.isDirectory || file.editable !== true) {
      event.preventDefault();
      return;
    }
    const payload: DragFilePayload = {
      hostname: position.hostname,
      filename: file.fullPath,
      name: file.name,
    };
    event.dataTransfer.setData(DRAG_FILE_MIME, JSON.stringify(payload));
    event.dataTransfer.effectAllowed = "copyMove";
    setDragState({ ...payload, sourcePanel: panelIndex });
    setHoverTarget(null);
  }

  function handleFileDragEnd(): void {
    setDragState(null);
    setHoverTarget(null);
  }

  function handlePanelDragOver(panelIndex: number, event: React.DragEvent<HTMLElement>): void {
    const position = positions[panelIndex];
    if (position.kind !== "directory") return;
    if (isInsideFileManagerItem(event.target) || !dragState || dragState.sourcePanel === panelIndex) {
      if (hoverTarget === panelIndex) setHoverTarget(null);
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = dragState.hostname === position.hostname ? "move" : "copy";
    if (hoverTarget !== panelIndex) setHoverTarget(panelIndex);
  }

  function handlePanelDragLeave(panelIndex: number, event: React.DragEvent<HTMLElement>): void {
    const nextTarget = event.relatedTarget;
    if (nextTarget instanceof Node && event.currentTarget.contains(nextTarget)) return;
    if (hoverTarget === panelIndex) setHoverTarget(null);
  }

  function runTransfer(transfer: PendingTransfer): boolean {
    const result = tryCommand(transfer.command, {
      sourceHostname: transfer.sourceHostname,
      sourceFilename: transfer.sourceFilename,
      targetHostname: transfer.targetHostname,
      targetFilename: transfer.targetFilename,
    });
    if (!result.ok) {
      SnackbarEvents.emit(
        result.error ?? (transfer.command === "file.move" ? "移动文件失败" : "复制文件失败"),
        ToastVariant.ERROR,
        5000,
      );
      return false;
    }
    SnackbarEvents.emit(transfer.command === "file.move" ? "已移动文件" : "已复制文件", ToastVariant.SUCCESS, 2000);
    return true;
  }

  function handlePanelDrop(panelIndex: number, event: React.DragEvent<HTMLElement>): void {
    const position = positions[panelIndex];
    if (position.kind !== "directory") return;
    // Any file/folder/server row is never a drop target. Only the panel's current directory accepts drops.
    if (isInsideFileManagerItem(event.target)) return;
    if (!dragState || dragState.sourcePanel === panelIndex) return;
    event.preventDefault();
    event.stopPropagation();

    const rawPayload = event.dataTransfer.getData(DRAG_FILE_MIME);
    const transferPayload = rawPayload ? parseDragPayload(rawPayload) : null;
    const payload: DragFilePayload | null =
      transferPayload ??
      (dragState ? { hostname: dragState.hostname, filename: dragState.filename, name: dragState.name } : null);
    setHoverTarget(null);
    if (!payload) return;

    const sourceServer = GetServer(payload.hostname);
    const targetServer = GetServer(position.hostname);
    if (!sourceServer) {
      SnackbarEvents.emit(`源服务器 ${payload.hostname} 不存在`, ToastVariant.ERROR, 5000);
      return;
    }
    if (!targetServer) {
      SnackbarEvents.emit(`目标服务器 ${position.hostname} 不存在`, ToastVariant.ERROR, 5000);
      return;
    }

    const basename = getFilenameBasename(payload.filename) || getFilenameBasename(payload.name);
    if (!basename) {
      SnackbarEvents.emit("无法识别拖拽的文件名", ToastVariant.ERROR, 5000);
      return;
    }
    const targetFilename = position.path ? `${position.path}/${basename}` : basename;
    const isSameServer = payload.hostname === position.hostname;

    if (isSameServer && targetFilename === payload.filename) {
      SnackbarEvents.emit("文件已在该目录中", ToastVariant.INFO, 3000);
      return;
    }

    const transfer: PendingTransfer = {
      sourceHostname: payload.hostname,
      sourceFilename: payload.filename,
      targetHostname: position.hostname,
      targetFilename,
      command: isSameServer ? "file.move" : "file.copy",
    };

    if (serverHasFile(targetServer, targetFilename)) {
      setPendingTransfer(transfer);
      return;
    }
    runTransfer(transfer);
  }

  function confirmPendingTransfer(): void {
    if (!pendingTransfer) return;
    if (runTransfer(pendingTransfer)) {
      setPendingTransfer(null);
    }
  }

  const pendingVerb = pendingTransfer?.command === "file.move" ? "移动" : "复制";

  return (
    <Box sx={{ p: { xs: 1.5, md: 2 }, maxWidth: 1700, mx: "auto", color: Settings.theme.primary }}>
      <Box sx={{ mb: 2, display: "flex", alignItems: "baseline", gap: 1.5, flexWrap: "wrap" }}>
        <Typography variant="h4" sx={{ fontWeight: 700, letterSpacing: 0.5, color: Settings.theme.primary }}>
          文件管理器
        </Typography>
        <Typography variant="body2" sx={{ color: Settings.theme.secondary }}>
          浏览和管理服务器文件；点击可编辑的脚本或文本文件在脚本编辑器中打开，拖拽文件到另一栏的当前目录可移动或复制
        </Typography>
      </Box>

      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
          gap: 2,
          alignItems: "start",
        }}
      >
        {[0, 1].map((panelIndex) => (
          <FilePanel
            key={panelIndex}
            panelIndex={panelIndex}
            position={positions[panelIndex]}
            onPositionChange={(position) => setPanelPosition(panelIndex, position)}
            onFileDragStart={handleFileDragStart}
            onFileDragEnd={handleFileDragEnd}
            onPanelDragOver={handlePanelDragOver}
            onPanelDragLeave={handlePanelDragLeave}
            onPanelDrop={handlePanelDrop}
            isDropTarget={
              hoverTarget === panelIndex &&
              dragState !== null &&
              dragState.sourcePanel !== panelIndex &&
              positions[panelIndex].kind === "directory"
            }
            dragState={dragState}
          />
        ))}
      </Box>

      {pendingTransfer && (
        <Dialog
          open
          onClose={() => setPendingTransfer(null)}
          maxWidth="sm"
          fullWidth
          PaperProps={{
            sx: {
              backgroundColor: Settings.theme.backgroundsecondary,
              border: `1px solid ${Settings.theme.welllight}`,
            },
          }}
        >
          <DialogTitle sx={{ color: Settings.theme.primary }}>覆盖文件</DialogTitle>
          <DialogContent dividers sx={{ borderColor: Settings.theme.welllight }}>
            <Typography variant="body2" sx={{ mb: 1.5, color: Settings.theme.secondary }}>
              目标位置已存在同名文件，确认后将把以下文件{pendingVerb}到目标位置并覆盖已有文件：
            </Typography>
            <Box
              sx={{
                p: 1.5,
                borderRadius: 1,
                backgroundColor: Settings.theme.well,
                border: `1px solid ${Settings.theme.welllight}`,
              }}
            >
              <Typography variant="body2" sx={{ mb: 0.5, color: Settings.theme.primary }}>
                来源：{formatServerFile(pendingTransfer.sourceHostname, pendingTransfer.sourceFilename)}
              </Typography>
              <Typography variant="body2" sx={{ wordBreak: "break-all", color: Settings.theme.primary }}>
                目标：{formatServerFile(pendingTransfer.targetHostname, pendingTransfer.targetFilename)}
              </Typography>
            </Box>
          </DialogContent>
          <DialogActions>
            <Button
              onClick={() => setPendingTransfer(null)}
              sx={{
                color: Settings.theme.primary,
                backgroundColor: Settings.theme.button,
                borderColor: Settings.theme.welllight,
                "&:hover": { backgroundColor: Settings.theme.welllight, color: Settings.theme.primary },
              }}
            >
              取消
            </Button>
            <Button
              variant="contained"
              color="warning"
              onClick={confirmPendingTransfer}
              sx={{
                backgroundColor: Settings.theme.warning,
                color: Settings.theme.black,
                border: `1px solid ${Settings.theme.welllight}`,
                "&:hover": { backgroundColor: Settings.theme.warninglight, color: Settings.theme.black },
              }}
            >
              确认覆盖
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </Box>
  );
}
