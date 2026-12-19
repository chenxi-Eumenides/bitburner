import React from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";

import { Settings } from "../Settings/Settings";
import { formatRam } from "../ui/formatNumber";
import {
  formatOptionalNumber,
  formatPercentText,
  formatStatNumber,
  getServerTypeLabel,
  ramUsageColor,
  type ServerPanelEntry,
} from "./serverPanelUtils";

interface ServerCardProps {
  entry: ServerPanelEntry;
  onOpen: (hostname: string) => void;
}

function tagSx() {
  return {
    display: "inline-flex",
    alignItems: "center",
    px: 0.75,
    py: 0.125,
    borderRadius: 1,
    border: `1px solid ${Settings.theme.welllight}`,
    backgroundColor: Settings.theme.well,
    fontSize: "0.7rem",
    lineHeight: 1.5,
    whiteSpace: "nowrap",
  } as const;
}

function lineSx() {
  return {
    fontSize: "0.8rem",
    lineHeight: 1.45,
    color: Settings.theme.secondary,
  } as const;
}

export function ServerCard({ entry, onOpen }: ServerCardProps): React.ReactElement {
  const { server, runningCount, ramPercent } = entry;
  const typeLabel = getServerTypeLabel(server);

  return (
    <Box
      component="button"
      type="button"
      onClick={() => onOpen(server.hostname)}
      title={server.hostname}
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: 0.75,
        width: "100%",
        minWidth: 0,
        p: 1.75,
        borderRadius: 2,
        border: `1px solid ${Settings.theme.welllight}`,
        backgroundColor: Settings.theme.backgroundsecondary,
        color: Settings.theme.primary,
        cursor: "pointer",
        textAlign: "left",
        fontFamily: "inherit",
        transition: "border-color 120ms ease",
        "&:hover": { borderColor: Settings.theme.primary },
        "&:focus-visible": {
          outline: `2px solid ${Settings.theme.primary}`,
          outlineOffset: "2px",
        },
      }}
    >
      {/* Row 1: hostname + type tag */}
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
        <Typography
          component="span"
          title={server.hostname}
          noWrap
          sx={{ flex: 1, minWidth: 0, fontWeight: 700, fontSize: "0.95rem", color: Settings.theme.primary }}
        >
          {server.hostname}
        </Typography>
        <Box component="span" sx={{ ...tagSx(), color: Settings.theme.secondary, flexShrink: 0 }}>
          {typeLabel}
        </Box>
      </Box>

      {/* Row 2: hacking level + port requirement */}
      <Typography component="span" sx={lineSx()}>
        黑客等级 {formatOptionalNumber(server.requiredHackingSkill, true)} · 端口需求{" "}
        {formatOptionalNumber(server.numOpenPortsRequired, true)}
      </Typography>

      {/* Row 3: security + cpu cores */}
      <Typography component="span" sx={lineSx()}>
        安全等级 {formatStatNumber(server.hackDifficulty)}（最低 {formatStatNumber(server.minDifficulty)}） · CPU 核心{" "}
        {formatOptionalNumber(server.cpuCores)}
      </Typography>

      {/* Row 4: RAM usage + running scripts */}
      <Typography component="span" sx={lineSx()}>
        RAM {formatRam(server.ramUsed)} / {formatRam(server.maxRam)}（
        <Box component="span" sx={{ color: ramUsageColor(ramPercent), fontWeight: 700 }}>
          {formatPercentText(ramPercent)}%
        </Box>
        ） · 运行脚本 {runningCount}
      </Typography>
    </Box>
  );
}
