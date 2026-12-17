import React, { useState } from "react";
import Box from "@mui/material/Box";
import Breadcrumbs from "@mui/material/Breadcrumbs";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Paper from "@mui/material/Paper";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";

import AddIcon from "@mui/icons-material/Add";
import AssignmentIcon from "@mui/icons-material/Assignment";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import CodeIcon from "@mui/icons-material/Code";
import ComputerIcon from "@mui/icons-material/Computer";
import DeleteIcon from "@mui/icons-material/Delete";
import DescriptionIcon from "@mui/icons-material/Description";
import EmailIcon from "@mui/icons-material/Email";
import ExtensionIcon from "@mui/icons-material/Extension";
import FolderIcon from "@mui/icons-material/Folder";
import StorageIcon from "@mui/icons-material/Storage";

import { ToastVariant } from "@enums";
import { GetServer } from "../Server/AllServers";
import type { ScriptFilePath } from "../Paths/ScriptFilePath";
import type { TextFilePath } from "../Paths/TextFilePath";
import { Page, Router } from "../ui/Router";
import { Settings } from "../Settings/Settings";
import { SnackbarEvents } from "../ui/React/Snackbar";
import { CreateFileDialog, DeleteFileDialog } from "./FileDialogs";
import {
  SERVER_LIST_POSITION,
  fileKindLabel,
  formatDirectoryPath,
  getAccessibleServers,
  listDirectory,
  type DirectoryEntry,
  type FileDragState,
  type FileKind,
  type PanelPosition,
} from "./fileManagerUtils";

export interface FilePanelProps {
  panelIndex: number;
  position: PanelPosition;
  onPositionChange: (position: PanelPosition) => void;
  onFileDragStart: (panelIndex: number, event: React.DragEvent<HTMLElement>, file: DirectoryEntry) => void;
  onFileDragEnd: () => void;
  onPanelDragOver: (panelIndex: number, event: React.DragEvent<HTMLElement>) => void;
  onPanelDragLeave: (panelIndex: number, event: React.DragEvent<HTMLElement>) => void;
  onPanelDrop: (panelIndex: number, event: React.DragEvent<HTMLElement>) => void;
  isDropTarget: boolean;
  dragState: FileDragState | null;
}

function iconForFileKind(kind: FileKind | undefined): React.ReactElement {
  switch (kind) {
    case "script":
      return <CodeIcon fontSize="small" sx={{ color: Settings.theme.info }} />;
    case "text":
      return <DescriptionIcon fontSize="small" sx={{ color: Settings.theme.success }} />;
    case "program":
      return <ExtensionIcon fontSize="small" sx={{ color: Settings.theme.secondary }} />;
    case "contract":
      return <AssignmentIcon fontSize="small" sx={{ color: Settings.theme.warning }} />;
    case "message":
      return <EmailIcon fontSize="small" sx={{ color: Settings.theme.info }} />;
    case "cache":
      return <StorageIcon fontSize="small" sx={{ color: Settings.theme.disabled }} />;
    default:
      return <DescriptionIcon fontSize="small" sx={{ color: Settings.theme.secondary }} />;
  }
}

export function FilePanel(props: FilePanelProps): React.ReactElement {
  const {
    panelIndex,
    position,
    onPositionChange,
    onFileDragStart,
    onFileDragEnd,
    onPanelDragOver,
    onPanelDragLeave,
    onPanelDrop,
    isDropTarget,
    dragState,
  } = props;
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DirectoryEntry | null>(null);
  const [, setDirectoryRevision] = useState(0);

  const breadcrumbButtonSx = {
    minWidth: 0,
    px: 0.5,
    py: 0,
    textTransform: "none",
    fontSize: "0.875rem",
    fontWeight: 600,
    lineHeight: 1.4,
    whiteSpace: "nowrap",
    color: Settings.theme.primary,
    backgroundColor: "transparent",
    border: "none",
    "&:hover": { backgroundColor: Settings.theme.button, color: Settings.theme.white },
  } as const;

  const listButtonSx = {
    color: Settings.theme.primary,
    backgroundColor: "transparent",
    "&:hover": { backgroundColor: Settings.theme.button },
    "&.Mui-focusVisible": {
      backgroundColor: Settings.theme.button,
      outline: `1px solid ${Settings.theme.primary}`,
    },
  } as const;

  function renderBreadcrumb(): React.ReactElement {
    if (position.kind === "servers") {
      return (
        <Breadcrumbs separator={<ChevronRightIcon fontSize="small" sx={{ color: Settings.theme.secondary }} />}>
          <Typography variant="body2" sx={{ fontWeight: 700, color: Settings.theme.primary }}>
            服务器列表
          </Typography>
        </Breadcrumbs>
      );
    }
    const segments = position.path.split("/").filter(Boolean);
    const hostLabel = segments.length === 0 ? `${position.hostname}:/` : position.hostname;
    return (
      <Breadcrumbs
        separator={<ChevronRightIcon fontSize="small" sx={{ color: Settings.theme.secondary }} />}
        sx={{ "& .MuiBreadcrumbs-li": { minWidth: 0 }, "& .MuiBreadcrumbs-ol": { flexWrap: "wrap" } }}
      >
        <Button size="small" sx={breadcrumbButtonSx} onClick={() => onPositionChange(SERVER_LIST_POSITION)}>
          服务器列表
        </Button>
        <Button
          size="small"
          sx={breadcrumbButtonSx}
          onClick={() => onPositionChange({ kind: "directory", hostname: position.hostname, path: "" })}
        >
          {hostLabel}
        </Button>
        {segments.map((segment, index) => (
          <Button
            key={`${index}-${segment}`}
            size="small"
            sx={breadcrumbButtonSx}
            onClick={() =>
              onPositionChange({
                kind: "directory",
                hostname: position.hostname,
                path: segments.slice(0, index + 1).join("/"),
              })
            }
          >
            {segment}
          </Button>
        ))}
      </Breadcrumbs>
    );
  }

  function openContentFile(file: DirectoryEntry): void {
    if (position.kind !== "directory" || file.isDirectory || !file.editable) return;
    const server = GetServer(position.hostname);
    if (!server) {
      SnackbarEvents.emit(`服务器 ${position.hostname} 不存在`, ToastVariant.ERROR, 5000);
      return;
    }
    const contentPath = file.fullPath as ScriptFilePath | TextFilePath;
    const contentFile = server.getContentFile(contentPath);
    if (!contentFile) {
      SnackbarEvents.emit(`无法打开文件 ${file.fullPath}`, ToastVariant.ERROR, 5000);
      return;
    }
    const files = new Map<ScriptFilePath | TextFilePath, string>();
    files.set(contentPath, contentFile.content);
    Router.toPage(Page.ScriptEditor, {
      files,
      options: { vim: Settings.MonacoDefaultToVim, hostname: position.hostname },
    });
  }

  function renderServers(): React.ReactElement {
    const servers = getAccessibleServers();
    if (servers.length === 0) {
      return (
        <Box sx={{ p: 4, textAlign: "center" }}>
          <Typography variant="body1" sx={{ mb: 0.5, color: Settings.theme.primary }}>
            没有可访问的服务器
          </Typography>
          <Typography variant="body2" sx={{ color: Settings.theme.secondary }}>
            这里会显示拥有管理员权限的服务器（例如 home、已 root 的服务器和已购买的服务器）。
          </Typography>
        </Box>
      );
    }
    return (
      <List dense disablePadding>
        {servers.map((server) => (
          <ListItem key={server.hostname} data-file-manager-item disablePadding draggable={false}>
            <ListItemButton
              draggable={false}
              sx={listButtonSx}
              onClick={() => onPositionChange({ kind: "directory", hostname: server.hostname, path: "" })}
            >
              <ListItemIcon sx={{ minWidth: 36 }}>
                <ComputerIcon fontSize="small" sx={{ color: Settings.theme.primary }} />
              </ListItemIcon>
              <ListItemText
                primary={server.hostname}
                secondary="打开根目录"
                primaryTypographyProps={{ sx: { fontWeight: 600, color: Settings.theme.primary } }}
                secondaryTypographyProps={{ sx: { color: Settings.theme.secondary } }}
              />
              <ChevronRightIcon fontSize="small" sx={{ color: Settings.theme.secondary }} />
            </ListItemButton>
          </ListItem>
        ))}
      </List>
    );
  }

  function renderDirectory(hostname: string, directoryPath: string): React.ReactElement {
    const server = GetServer(hostname);
    if (!server) {
      return (
        <Box sx={{ p: 4, textAlign: "center" }}>
          <Typography variant="body1" sx={{ mb: 0.5, color: Settings.theme.primary }}>
            服务器 {hostname} 不存在或当前不可用
          </Typography>
          <Typography variant="body2" sx={{ color: Settings.theme.secondary }}>
            可点击上方“服务器列表”返回并选择其他服务器。
          </Typography>
        </Box>
      );
    }

    const { folders, files } = listDirectory(server, directoryPath);
    if (folders.length === 0 && files.length === 0) {
      return (
        <Box sx={{ p: 4, textAlign: "center" }}>
          <Typography variant="body1" sx={{ mb: 0.5, color: Settings.theme.primary }}>
            此目录为空
          </Typography>
          <Typography variant="body2" sx={{ color: Settings.theme.secondary }}>
            点击右上角“新建”创建一个文件。
          </Typography>
        </Box>
      );
    }

    return (
      <List dense disablePadding>
        {folders.map((folder) => (
          <ListItem key={`folder:${folder.fullPath}`} data-file-manager-item disablePadding draggable={false}>
            <ListItemButton
              draggable={false}
              sx={listButtonSx}
              onClick={() => onPositionChange({ kind: "directory", hostname, path: folder.fullPath })}
            >
              <ListItemIcon sx={{ minWidth: 36 }}>
                <FolderIcon fontSize="small" sx={{ color: Settings.theme.warning }} />
              </ListItemIcon>
              <ListItemText
                primary={folder.name}
                primaryTypographyProps={{ noWrap: true, sx: { color: Settings.theme.primary } }}
              />
              <ChevronRightIcon fontSize="small" sx={{ color: Settings.theme.secondary }} />
            </ListItemButton>
          </ListItem>
        ))}
        {files.map((file) => {
          const editable = file.editable === true;
          const meta = [fileKindLabel(file.kind), editable ? "可编辑" : "不可编辑"].filter(Boolean).join(" · ");
          const tooltipTitle = editable ? "点击打开；拖拽到另一面板的当前目录以移动或复制" : "不能在编辑器中打开";
          return (
            <ListItem
              key={`file:${file.fullPath}`}
              data-file-manager-item
              disablePadding
              draggable={false}
              sx={{ alignItems: "center" }}
            >
              <Tooltip title={tooltipTitle}>
                <Box component="span" sx={{ flex: 1, minWidth: 0, display: "flex" }}>
                  <ListItemButton
                    draggable={editable}
                    aria-disabled={!editable}
                    onDragStart={(event) => {
                      if (editable) onFileDragStart(panelIndex, event, file);
                    }}
                    onDragEnd={onFileDragEnd}
                    onClick={() => openContentFile(file)}
                    sx={{
                      flex: 1,
                      minWidth: 0,
                      color: Settings.theme.primary,
                      backgroundColor: "transparent",
                      cursor: editable ? "grab" : "not-allowed",
                      opacity: 1,
                      "&:hover": { backgroundColor: editable ? Settings.theme.button : Settings.theme.well },
                      "&.Mui-focusVisible": {
                        backgroundColor: editable ? Settings.theme.button : Settings.theme.well,
                        outline: `1px solid ${editable ? Settings.theme.primary : Settings.theme.welllight}`,
                      },
                    }}
                  >
                    <ListItemIcon sx={{ minWidth: 36 }}>{iconForFileKind(file.kind)}</ListItemIcon>
                    <ListItemText
                      primary={file.name}
                      secondary={meta}
                      primaryTypographyProps={{ noWrap: true, sx: { color: Settings.theme.primary } }}
                      secondaryTypographyProps={{
                        noWrap: true,
                        variant: "caption",
                        sx: { color: Settings.theme.secondary },
                      }}
                    />
                  </ListItemButton>
                </Box>
              </Tooltip>
              <Tooltip title={`删除 ${file.name}`}>
                <IconButton
                  size="small"
                  aria-label={`删除 ${file.name}`}
                  onClick={() => setDeleteTarget(file)}
                  sx={{
                    mr: 1,
                    ml: 0.5,
                    flexShrink: 0,
                    color: Settings.theme.secondary,
                    "&:hover": { color: Settings.theme.errorlight, backgroundColor: Settings.theme.button },
                  }}
                >
                  <DeleteIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </ListItem>
          );
        })}
      </List>
    );
  }

  const fullPathLabel =
    position.kind === "directory" ? formatDirectoryPath(position.hostname, position.path) : "服务器列表";
  const dropVerb =
    dragState && position.kind === "directory" && dragState.hostname !== position.hostname ? "复制" : "移动";

  return (
    <Paper
      variant="outlined"
      onDragOver={(event) => onPanelDragOver(panelIndex, event)}
      onDragLeave={(event) => onPanelDragLeave(panelIndex, event)}
      onDrop={(event) => onPanelDrop(panelIndex, event)}
      sx={{
        display: "flex",
        flexDirection: "column",
        minWidth: 0,
        minHeight: { xs: 320, md: 520 },
        maxHeight: { xs: 520, md: "min(74vh, 760px)" },
        overflow: "hidden",
        backgroundColor: isDropTarget ? Settings.theme.well : Settings.theme.backgroundsecondary,
        border: isDropTarget ? `2px solid ${Settings.theme.primary}` : `1px solid ${Settings.theme.welllight}`,
        boxShadow: isDropTarget ? `0 0 8px ${Settings.theme.primary}` : "none",
        transition: "border-color 120ms ease, box-shadow 120ms ease, background-color 120ms ease",
      }}
    >
      <Box
        sx={{
          px: 2,
          py: 1.25,
          display: "flex",
          alignItems: "center",
          gap: 1,
          flexWrap: "wrap",
          backgroundColor: Settings.theme.backgroundsecondary,
          borderBottom: `1px solid ${Settings.theme.welllight}`,
        }}
      >
        <Box sx={{ flex: 1, minWidth: 0 }}>{renderBreadcrumb()}</Box>
        <Tooltip title={position.kind === "servers" ? "请先进入一个服务器目录" : ""}>
          <span>
            <Button
              size="small"
              variant="outlined"
              startIcon={<AddIcon />}
              disabled={position.kind !== "directory"}
              onClick={() => setCreateDialogOpen(true)}
              aria-label="新建文件"
              sx={{
                color: Settings.theme.primary,
                backgroundColor: Settings.theme.button,
                borderColor: Settings.theme.welllight,
                "&:hover": { backgroundColor: Settings.theme.welllight, color: Settings.theme.primary },
                "&.Mui-disabled": {
                  color: Settings.theme.secondary,
                  backgroundColor: Settings.theme.well,
                  borderColor: Settings.theme.welllight,
                  opacity: 1,
                },
              }}
            >
              新建
            </Button>
          </span>
        </Tooltip>
      </Box>

      <Box
        sx={{
          px: 2,
          py: 0.75,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 2,
          backgroundColor: Settings.theme.well,
          borderBottom: `1px solid ${Settings.theme.welllight}`,
        }}
      >
        <Typography
          variant="caption"
          noWrap
          title={fullPathLabel}
          sx={{
            color: position.kind === "directory" ? Settings.theme.primary : Settings.theme.secondary,
          }}
        >
          {position.kind === "directory" ? `当前目录：${fullPathLabel}` : "选择服务器开始浏览文件"}
        </Typography>
        <Typography variant="caption" noWrap sx={{ flexShrink: 0, color: Settings.theme.secondary }}>
          {position.kind === "directory" ? "文件夹在前 · 支持跨栏拖拽" : "管理员权限服务器"}
        </Typography>
      </Box>

      {isDropTarget && position.kind === "directory" && (
        <Box
          sx={{
            px: 2,
            py: 1,
            backgroundColor: Settings.theme.button,
            color: Settings.theme.primary,
            borderBottom: `1px solid ${Settings.theme.welllight}`,
          }}
        >
          <Typography variant="body2" sx={{ fontWeight: 600, color: Settings.theme.primary }}>
            松开以{dropVerb}到当前目录：{fullPathLabel}
          </Typography>
        </Box>
      )}

      <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto", backgroundColor: Settings.theme.backgroundsecondary }}>
        {position.kind === "servers" ? renderServers() : renderDirectory(position.hostname, position.path)}
      </Box>

      {createDialogOpen && position.kind === "directory" && (
        <CreateFileDialog
          hostname={position.hostname}
          directory={position.path}
          onClose={() => setCreateDialogOpen(false)}
          onCreated={() => setDirectoryRevision((revision) => revision + 1)}
        />
      )}
      {deleteTarget && position.kind === "directory" && (
        <DeleteFileDialog
          hostname={position.hostname}
          filename={deleteTarget.fullPath}
          name={deleteTarget.name}
          onClose={() => setDeleteTarget(null)}
        />
      )}
    </Paper>
  );
}
