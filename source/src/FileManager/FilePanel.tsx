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

const breadcrumbButtonSx = {
  minWidth: 0,
  px: 0.5,
  py: 0,
  textTransform: "none",
  fontSize: "0.875rem",
  fontWeight: 600,
  lineHeight: 1.4,
  whiteSpace: "nowrap",
} as const;

function iconForFileKind(kind: FileKind | undefined): React.ReactElement {
  switch (kind) {
    case "script":
      return <CodeIcon fontSize="small" color="info" />;
    case "text":
      return <DescriptionIcon fontSize="small" color="success" />;
    case "program":
      return <ExtensionIcon fontSize="small" color="secondary" />;
    case "contract":
      return <AssignmentIcon fontSize="small" color="warning" />;
    case "message":
      return <EmailIcon fontSize="small" color="action" />;
    case "cache":
      return <StorageIcon fontSize="small" color="action" />;
    default:
      return <DescriptionIcon fontSize="small" color="action" />;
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

  function renderBreadcrumb(): React.ReactElement {
    if (position.kind === "servers") {
      return (
        <Breadcrumbs separator={<ChevronRightIcon fontSize="small" />}>
          <Typography variant="body2" sx={{ fontWeight: 700 }}>
            服务器列表
          </Typography>
        </Breadcrumbs>
      );
    }
    const segments = position.path.split("/").filter(Boolean);
    const hostLabel = segments.length === 0 ? `${position.hostname}:/` : position.hostname;
    return (
      <Breadcrumbs
        separator={<ChevronRightIcon fontSize="small" />}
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
          <Typography variant="body1" sx={{ mb: 0.5 }}>
            没有可访问的服务器
          </Typography>
          <Typography variant="body2" color="text.secondary">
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
              onClick={() => onPositionChange({ kind: "directory", hostname: server.hostname, path: "" })}
            >
              <ListItemIcon sx={{ minWidth: 36 }}>
                <ComputerIcon fontSize="small" color="primary" />
              </ListItemIcon>
              <ListItemText
                primary={server.hostname}
                secondary="打开根目录"
                primaryTypographyProps={{ sx: { fontWeight: 600 } }}
              />
              <ChevronRightIcon fontSize="small" color="action" />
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
          <Typography variant="body1" sx={{ mb: 0.5 }}>
            服务器 {hostname} 不存在或当前不可用
          </Typography>
          <Typography variant="body2" color="text.secondary">
            可点击上方“服务器列表”返回并选择其他服务器。
          </Typography>
        </Box>
      );
    }

    const { folders, files } = listDirectory(server, directoryPath);
    if (folders.length === 0 && files.length === 0) {
      return (
        <Box sx={{ p: 4, textAlign: "center" }}>
          <Typography variant="body1" sx={{ mb: 0.5 }}>
            此目录为空
          </Typography>
          <Typography variant="body2" color="text.secondary">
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
              onClick={() => onPositionChange({ kind: "directory", hostname, path: folder.fullPath })}
            >
              <ListItemIcon sx={{ minWidth: 36 }}>
                <FolderIcon fontSize="small" color="warning" />
              </ListItemIcon>
              <ListItemText primary={folder.name} primaryTypographyProps={{ noWrap: true }} />
              <ChevronRightIcon fontSize="small" color="action" />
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
                    disabled={!editable}
                    onDragStart={(event) => {
                      if (editable) onFileDragStart(panelIndex, event, file);
                    }}
                    onDragEnd={onFileDragEnd}
                    onClick={() => openContentFile(file)}
                    sx={{
                      flex: 1,
                      minWidth: 0,
                      cursor: editable ? "grab" : undefined,
                      opacity: editable ? 1 : 0.65,
                    }}
                  >
                    <ListItemIcon sx={{ minWidth: 36 }}>{iconForFileKind(file.kind)}</ListItemIcon>
                    <ListItemText
                      primary={file.name}
                      secondary={meta}
                      primaryTypographyProps={{ noWrap: true }}
                      secondaryTypographyProps={{ noWrap: true, variant: "caption" }}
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
                    color: "text.secondary",
                    "&:hover": { color: "error.main" },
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
        borderWidth: isDropTarget ? 2 : 1,
        borderColor: isDropTarget ? "primary.main" : "divider",
        bgcolor: isDropTarget ? "action.hover" : "background.paper",
        transition: "border-color 120ms ease, box-shadow 120ms ease, background-color 120ms ease",
        boxShadow: isDropTarget ? 6 : 1,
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
          borderBottom: "1px solid",
          borderColor: "divider",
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
          borderBottom: "1px solid",
          borderColor: "divider",
          bgcolor: "background.default",
        }}
      >
        <Typography variant="caption" color="text.secondary" noWrap title={fullPathLabel}>
          {position.kind === "directory" ? `当前目录：${fullPathLabel}` : "选择服务器开始浏览文件"}
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ flexShrink: 0 }}>
          {position.kind === "directory" ? "文件夹在前 · 支持跨栏拖拽" : "管理员权限服务器"}
        </Typography>
      </Box>

      {isDropTarget && position.kind === "directory" && (
        <Box
          sx={{
            px: 2,
            py: 1,
            bgcolor: "primary.main",
            color: "primary.contrastText",
            borderBottom: "1px solid",
            borderColor: "primary.dark",
          }}
        >
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            松开以{dropVerb}到当前目录：{fullPathLabel}
          </Typography>
        </Box>
      )}

      <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
        {position.kind === "servers" ? renderServers() : renderDirectory(position.hostname, position.path)}
      </Box>

      {createDialogOpen && position.kind === "directory" && (
        <CreateFileDialog
          hostname={position.hostname}
          directory={position.path}
          onClose={() => setCreateDialogOpen(false)}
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
