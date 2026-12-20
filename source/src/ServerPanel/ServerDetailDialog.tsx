import React, { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import IconButton from "@mui/material/IconButton";
import Typography from "@mui/material/Typography";
import ArticleOutlinedIcon from "@mui/icons-material/ArticleOutlined";
import CloseIcon from "@mui/icons-material/Close";

import { GetServer } from "../Server/AllServers";
import type { BaseServer } from "../Server/BaseServer";
import { Settings } from "../Settings/Settings";
import { listServerFiles } from "../FileManager/fileManagerUtils";
import { useRerender } from "../ui/React/hooks";
import { logBoxBaseZIndex } from "../ui/React/Constants";
import { LogBoxEvents } from "../ui/React/LogBoxManager";
import { formatRam } from "../ui/formatNumber";
import { CollapsibleSection } from "./CollapsibleSection";
import { ServerFileTree } from "./ServerFileTree";
import {
  formatOptionalNumber,
  formatPercentText,
  formatStatNumber,
  getRamPercent,
  getRunningScripts,
  getServerTypeLabel,
  ramUsageColor,
} from "./serverPanelUtils";

interface ServerDetailDialogProps {
  hostname: string;
  onClose: () => void;
}

function detailLineSx() {
  return {
    fontSize: "0.8rem",
    lineHeight: 1.5,
    color: Settings.theme.secondary,
  } as const;
}

function tagSx(color: string) {
  return {
    display: "inline-flex",
    alignItems: "center",
    px: 0.75,
    py: 0.125,
    borderRadius: 1,
    border: `1px solid ${Settings.theme.welllight}`,
    backgroundColor: Settings.theme.well,
    color,
    fontSize: "0.7rem",
    lineHeight: 1.5,
    whiteSpace: "nowrap",
  } as const;
}

export function ServerDetailDialog({ hostname, onClose }: ServerDetailDialogProps): React.ReactElement | null {
  useRerender(400);
  const [scriptsOpen, setScriptsOpen] = useState(false);
  const [filesOpen, setFilesOpen] = useState(false);
  const [networkOpen, setNetworkOpen] = useState(false);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => new Set());

  const server = GetServer(hostname);

  useEffect(() => {
    if (!server) onClose();
  }, [server, onClose]);

  if (!server) return null;

  const runningScripts = getRunningScripts(server);
  const files = listServerFiles(server);
  const networkServers = Array.from(new Set(server.serversOnNetwork))
    .map((neighborHostname) => GetServer(neighborHostname))
    .filter((neighbor): neighbor is BaseServer => neighbor !== null)
    .sort((a, b) => a.hostname.localeCompare(b.hostname));
  const ramPercent = getRamPercent(server);
  const typeLabel = getServerTypeLabel(server);
  const organization = server.organizationName?.trim();

  function toggleFolder(path: string): void {
    setExpandedFolders((previous) => {
      const next = new Set(previous);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  return (
    <Dialog
      open
      onClose={onClose}
      sx={{ zIndex: logBoxBaseZIndex - 1 }}
      PaperProps={{
        sx: {
          width: "fit-content",
          minWidth: "min(440px, 92vw)",
          maxWidth: "min(760px, 92vw)",
          maxHeight: "82vh",
          display: "flex",
          flexDirection: "column",
          backgroundColor: Settings.theme.backgroundsecondary,
          border: `1px solid ${Settings.theme.welllight}`,
          borderRadius: 2,
          color: Settings.theme.primary,
        },
      }}
    >
      {/* Fixed header with server summary */}
      <Box
        sx={{
          flexShrink: 0,
          p: 2,
          borderBottom: `1px solid ${Settings.theme.welllight}`,
          display: "flex",
          flexDirection: "column",
          gap: 0.75,
          minWidth: 0,
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
          <Typography
            component="h2"
            title={server.hostname}
            sx={{
              flex: 1,
              minWidth: 0,
              fontWeight: 700,
              fontSize: "1.15rem",
              color: Settings.theme.primary,
              wordBreak: "break-all",
            }}
          >
            {server.hostname}
          </Typography>
          <Box component="span" sx={{ ...tagSx(Settings.theme.secondary), flexShrink: 0 }}>
            {typeLabel}
          </Box>
          <IconButton
            size="small"
            aria-label="关闭"
            onClick={onClose}
            sx={{
              flexShrink: 0,
              color: Settings.theme.secondary,
              "&:hover": { color: Settings.theme.primary, backgroundColor: Settings.theme.well },
            }}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </Box>

        <Typography component="div" sx={detailLineSx()}>
          黑客等级需求 {formatOptionalNumber(server.requiredHackingSkill, true)} · 端口需求{" "}
          {formatOptionalNumber(server.numOpenPortsRequired, true)} · CPU 核心 {formatOptionalNumber(server.cpuCores)}
        </Typography>

        <Typography component="div" sx={detailLineSx()}>
          安全等级 {formatStatNumber(server.hackDifficulty)}（最低 {formatStatNumber(server.minDifficulty)}） · RAM{" "}
          {formatRam(server.ramUsed)} / {formatRam(server.maxRam)}（
          <Box component="span" sx={{ color: ramUsageColor(ramPercent), fontWeight: 700 }}>
            {formatPercentText(ramPercent)}%
          </Box>
          ） · 运行脚本 {runningScripts.length}
        </Typography>

        <Typography component="div" sx={detailLineSx()}>
          文件总数 {files.length}
          {organization ? ` · 组织 ${organization}` : ""}
        </Typography>
      </Box>

      {/* Scrollable body */}
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          p: 2,
          display: "flex",
          flexDirection: "column",
          gap: 1.5,
        }}
      >
        <CollapsibleSection
          title="正在运行的脚本"
          count={runningScripts.length}
          open={scriptsOpen}
          onToggle={() => setScriptsOpen((open) => !open)}
        >
          {runningScripts.length === 0 ? (
            <Typography variant="body2" sx={{ color: Settings.theme.secondary }}>
              暂无运行中的脚本
            </Typography>
          ) : (
            <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
              {runningScripts.map((script) => {
                const argsText = script.args.length > 0 ? script.args.map((arg) => String(arg)).join(" ") : "无参数";
                return (
                  <Box
                    key={`${script.filename}:${script.pid}`}
                    sx={{
                      p: 1,
                      borderRadius: 1,
                      border: `1px solid ${Settings.theme.welllight}`,
                      backgroundColor: Settings.theme.backgroundsecondary,
                      minWidth: 0,
                      display: "flex",
                      alignItems: "flex-start",
                      gap: 1,
                    }}
                  >
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography
                        component="div"
                        sx={{
                          fontSize: "0.85rem",
                          color: Settings.theme.primary,
                          wordBreak: "break-all",
                        }}
                      >
                        {script.filename} · PID {script.pid} · 线程 {script.threads}
                      </Typography>
                      <Typography
                        component="div"
                        sx={{
                          mt: 0.25,
                          fontSize: "0.8rem",
                          color: Settings.theme.secondary,
                          wordBreak: "break-all",
                        }}
                      >
                        参数：{argsText} · 占用 {formatRam(script.ramUsage * script.threads)}
                      </Typography>
                    </Box>
                    <Button
                      size="small"
                      onClick={() => LogBoxEvents.emit(script)}
                      aria-label={`查看 ${script.filename} 的日志`}
                      title="查看日志"
                      startIcon={<ArticleOutlinedIcon fontSize="small" />}
                      sx={{
                        flexShrink: 0,
                        minWidth: 0,
                        px: 1,
                        py: 0.25,
                        borderRadius: 1,
                        border: `1px solid ${Settings.theme.welllight}`,
                        backgroundColor: Settings.theme.well,
                        color: Settings.theme.primary,
                        fontSize: "0.75rem",
                        lineHeight: 1.5,
                        textTransform: "none",
                        whiteSpace: "nowrap",
                        "& .MuiButton-startIcon": { mr: 0.5, ml: 0 },
                        "&:hover": {
                          borderColor: Settings.theme.primary,
                          backgroundColor: Settings.theme.button,
                        },
                        "&:focus-visible": {
                          outline: `2px solid ${Settings.theme.primary}`,
                          outlineOffset: "2px",
                        },
                      }}
                    >
                      日志
                    </Button>
                  </Box>
                );
              })}
            </Box>
          )}
        </CollapsibleSection>

        <CollapsibleSection
          title="所有文件"
          count={files.length}
          open={filesOpen}
          onToggle={() => setFilesOpen((open) => !open)}
        >
          <ServerFileTree server={server} expandedFolders={expandedFolders} onToggleFolder={toggleFolder} />
        </CollapsibleSection>

        <CollapsibleSection
          title="可连接到的服务器"
          count={networkServers.length}
          open={networkOpen}
          onToggle={() => setNetworkOpen((open) => !open)}
        >
          {networkServers.length === 0 ? (
            <Typography variant="body2" sx={{ color: Settings.theme.secondary }}>
              没有可连接的服务器
            </Typography>
          ) : (
            <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
              {networkServers.map((neighbor) => (
                <Box
                  key={neighbor.hostname}
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 1,
                    p: 1,
                    borderRadius: 1,
                    border: `1px solid ${Settings.theme.welllight}`,
                    backgroundColor: Settings.theme.backgroundsecondary,
                    minWidth: 0,
                  }}
                >
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography
                      component="div"
                      title={neighbor.hostname}
                      sx={{
                        fontSize: "0.85rem",
                        color: Settings.theme.primary,
                        wordBreak: "break-all",
                      }}
                    >
                      {neighbor.hostname}
                    </Typography>
                    {neighbor.ip && (
                      <Typography
                        component="div"
                        sx={{ mt: 0.25, fontSize: "0.8rem", color: Settings.theme.secondary }}
                      >
                        IP {neighbor.ip}
                      </Typography>
                    )}
                  </Box>
                  <Box
                    component="span"
                    sx={{
                      ...tagSx(neighbor.hasAdminRights ? Settings.theme.success : Settings.theme.warning),
                      flexShrink: 0,
                    }}
                  >
                    {neighbor.hasAdminRights ? "已 root" : "未 root"}
                  </Box>
                </Box>
              ))}
            </Box>
          )}
        </CollapsibleSection>
      </Box>
    </Dialog>
  );
}
