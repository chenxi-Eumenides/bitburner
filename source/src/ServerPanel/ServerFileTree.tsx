import React from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";

import AssignmentIcon from "@mui/icons-material/Assignment";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import CodeIcon from "@mui/icons-material/Code";
import DescriptionIcon from "@mui/icons-material/Description";
import EmailIcon from "@mui/icons-material/Email";
import ExtensionIcon from "@mui/icons-material/Extension";
import FolderIcon from "@mui/icons-material/Folder";
import FolderOpenIcon from "@mui/icons-material/FolderOpen";
import StorageIcon from "@mui/icons-material/Storage";

import type { BaseServer } from "../Server/BaseServer";
import { Settings } from "../Settings/Settings";
import { fileKindLabel, listDirectory, type DirectoryEntry, type FileKind } from "../FileManager/fileManagerUtils";

interface ServerFileTreeProps {
  server: BaseServer;
  expandedFolders: Set<string>;
  onToggleFolder: (path: string) => void;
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

function fileKindTag(entry: DirectoryEntry): React.ReactElement | null {
  const label = fileKindLabel(entry.kind);
  if (!label) return null;
  return (
    <Box
      component="span"
      sx={{
        flexShrink: 0,
        px: 0.75,
        py: 0.125,
        borderRadius: 1,
        border: `1px solid ${Settings.theme.welllight}`,
        backgroundColor: Settings.theme.well,
        color: Settings.theme.secondary,
        fontSize: "0.7rem",
        lineHeight: 1.5,
      }}
    >
      {label}
    </Box>
  );
}

export function ServerFileTree({ server, expandedFolders, onToggleFolder }: ServerFileTreeProps): React.ReactElement {
  const renderEntries = (directoryPath: string, depth: number): React.ReactNode => {
    const { folders, files } = listDirectory(server, directoryPath);
    const indentStep = 16;
    const indent = depth * indentStep;
    const guideSx: Record<string, string> =
      depth > 0
        ? {
            backgroundImage: Array.from(
              { length: depth },
              () => `linear-gradient(${Settings.theme.welllight}, ${Settings.theme.welllight})`,
            ).join(", "),
            backgroundSize: Array.from({ length: depth }, () => "1px 100%").join(", "),
            backgroundPosition: Array.from({ length: depth }, (_, index) => `${index * indentStep + 7}px 0`).join(", "),
            backgroundRepeat: "no-repeat",
          }
        : {};

    return (
      <>
        {folders.map((folder) => {
          const expanded = expandedFolders.has(folder.fullPath);
          return (
            <Box key={`folder:${folder.fullPath}`}>
              <Box
                component="button"
                type="button"
                onClick={() => onToggleFolder(folder.fullPath)}
                aria-expanded={expanded}
                sx={{
                  ...guideSx,
                  display: "flex",
                  alignItems: "center",
                  gap: 0.75,
                  width: "100%",
                  minWidth: 0,
                  boxSizing: "border-box",
                  pl: `${indent}px`,
                  pr: 1,
                  py: 0.5,
                  border: 0,
                  borderRadius: 1,
                  backgroundColor: Settings.theme.backgroundsecondary,
                  color: Settings.theme.primary,
                  cursor: "pointer",
                  textAlign: "left",
                  fontFamily: "inherit",
                  "&:hover": { backgroundColor: Settings.theme.well },
                  "&:focus-visible": { outline: `1px solid ${Settings.theme.primary}`, outlineOffset: "-1px" },
                }}
              >
                <ChevronRightIcon
                  fontSize="small"
                  sx={{
                    color: Settings.theme.secondary,
                    transform: expanded ? "rotate(90deg)" : "rotate(0deg)",
                    transition: "transform 120ms ease",
                    flexShrink: 0,
                  }}
                />
                {expanded ? (
                  <FolderOpenIcon fontSize="small" sx={{ color: Settings.theme.warning, flexShrink: 0 }} />
                ) : (
                  <FolderIcon fontSize="small" sx={{ color: Settings.theme.warning, flexShrink: 0 }} />
                )}
                <Typography
                  component="span"
                  noWrap
                  title={folder.name}
                  sx={{ flex: 1, minWidth: 0, fontSize: "0.85rem", color: Settings.theme.primary }}
                >
                  {folder.name}
                </Typography>
              </Box>
              {expanded && <Box sx={{ minWidth: 0 }}>{renderEntries(folder.fullPath, depth + 1)}</Box>}
            </Box>
          );
        })}
        {files.map((file) => (
          <Box
            key={`file:${file.fullPath}`}
            sx={{
              ...guideSx,
              display: "flex",
              alignItems: "center",
              gap: 0.75,
              // 26px = chevron (20px) + gap (6px), so file icons line up with folder icons.
              pl: `${indent + 26}px`,
              pr: 1,
              py: 0.5,
              minWidth: 0,
            }}
          >
            <Box component="span" sx={{ display: "inline-flex", flexShrink: 0 }}>
              {iconForFileKind(file.kind)}
            </Box>
            <Typography
              component="span"
              noWrap
              title={file.name}
              sx={{ flex: 1, minWidth: 0, fontSize: "0.85rem", color: Settings.theme.primary }}
            >
              {file.name}
            </Typography>
            {fileKindTag(file)}
          </Box>
        ))}
      </>
    );
  };

  const { folders, files } = listDirectory(server, "");
  if (folders.length === 0 && files.length === 0) {
    return (
      <Typography variant="body2" sx={{ color: Settings.theme.secondary }}>
        该服务器上没有文件
      </Typography>
    );
  }

  return <Box>{renderEntries("", 0)}</Box>;
}
