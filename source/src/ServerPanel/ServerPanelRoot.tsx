import React, { useCallback, useState } from "react";
import Box from "@mui/material/Box";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";

import { Settings } from "../Settings/Settings";
import { useRerender } from "../ui/React/hooks";
import { formatRam } from "../ui/formatNumber";
import { ServerCard } from "./ServerCard";
import { ServerDetailDialog } from "./ServerDetailDialog";
import {
  buildServerPanelEntries,
  filterServerPanelServers,
  formatPercentText,
  getServerCategory,
  getServerPanelServers,
  ramUsageColor,
  type ServerPanelFilter,
  type ServerSortKey,
} from "./serverPanelUtils";

const FILTER_OPTIONS: { value: ServerPanelFilter; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "purchased", label: "已购买" },
  { value: "rooted", label: "已 root" },
  { value: "darknet", label: "暗网" },
];

const SORT_OPTIONS: { value: ServerSortKey; label: string }[] = [
  { value: "name", label: "名称" },
  { value: "ram", label: "RAM 使用率" },
  { value: "hacking", label: "黑客等级" },
  { value: "scripts", label: "运行脚本数" },
  { value: "category", label: "分类" },
];

function toggleButtonSx() {
  return {
    textTransform: "none",
    px: 1.25,
    py: 0.375,
    fontSize: "0.8rem",
    color: Settings.theme.secondary,
    backgroundColor: Settings.theme.backgroundsecondary,
    borderColor: Settings.theme.welllight,
    "&.MuiToggleButton-root": {
      borderColor: Settings.theme.welllight,
    },
    "&:hover": {
      backgroundColor: Settings.theme.well,
      color: Settings.theme.primary,
    },
    "&.Mui-selected": {
      backgroundColor: Settings.theme.well,
      color: Settings.theme.primary,
      borderColor: Settings.theme.primary,
    },
    "&.Mui-selected:hover": {
      backgroundColor: Settings.theme.well,
      color: Settings.theme.primary,
    },
  } as const;
}

export function ServerPanelRoot(): React.ReactElement {
  useRerender(400);
  const [sortKey, setSortKey] = useState<ServerSortKey>("ram");
  const [filter, setFilter] = useState<ServerPanelFilter>("all");
  const [selectedHostname, setSelectedHostname] = useState<string | null>(null);

  const closeDialog = useCallback(() => setSelectedHostname(null), []);

  const servers = getServerPanelServers();

  // Filter counts are always computed from all controllable servers, not the filtered result.
  const filterCounts: Record<ServerPanelFilter, number> = {
    all: servers.length,
    purchased: 0,
    rooted: 0,
    darknet: 0,
  };
  for (const server of servers) {
    const category = getServerCategory(server);
    if (category !== "home") filterCounts[category] += 1;
  }

  const filteredServers = filterServerPanelServers(servers, filter);
  const entries = buildServerPanelEntries(filteredServers, sortKey);

  let totalMaxRam = 0;
  let totalUsedRam = 0;
  let totalRunning = 0;
  for (const entry of entries) {
    totalMaxRam += entry.server.maxRam;
    totalUsedRam += entry.server.ramUsed;
    totalRunning += entry.runningCount;
  }
  const totalRamPercent = totalMaxRam > 0 ? (totalUsedRam / totalMaxRam) * 100 : 0;

  return (
    <Box sx={{ p: { xs: 1.5, md: 2 }, maxWidth: 1700, mx: "auto", color: Settings.theme.primary }}>
      <Box sx={{ mb: 1.5, display: "flex", alignItems: "baseline", gap: 1.5, flexWrap: "wrap" }}>
        <Typography variant="h4" sx={{ fontWeight: 700, letterSpacing: 0.5, color: Settings.theme.primary }}>
          服务器面板
        </Typography>
        <Typography variant="body2" sx={{ color: Settings.theme.secondary }}>
          服务器 {entries.length} 台 · RAM {formatRam(totalUsedRam)} / {formatRam(totalMaxRam)}（
          <Box component="span" sx={{ color: ramUsageColor(totalRamPercent), fontWeight: 700 }}>
            {formatPercentText(totalRamPercent)}%
          </Box>
          ） · 运行脚本 {totalRunning} 个
        </Typography>
      </Box>

      <Box sx={{ mb: 2, display: "flex", alignItems: "center", gap: 1, rowGap: 1, flexWrap: "wrap" }}>
        <Typography variant="body2" sx={{ color: Settings.theme.secondary }}>
          筛选
        </Typography>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={filter}
          onChange={(__event, value: ServerPanelFilter | null) => {
            if (value) setFilter(value);
          }}
          aria-label="服务器筛选方式"
        >
          {FILTER_OPTIONS.map((option) => (
            <ToggleButton key={option.value} value={option.value} sx={toggleButtonSx()}>
              {option.label}（{filterCounts[option.value]}）
            </ToggleButton>
          ))}
        </ToggleButtonGroup>

        <Typography variant="body2" sx={{ color: Settings.theme.secondary, ml: { xs: 0, sm: 1 } }}>
          排序
        </Typography>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={sortKey}
          onChange={(__event, value: ServerSortKey | null) => {
            if (value) setSortKey(value);
          }}
          aria-label="服务器排序方式"
        >
          {SORT_OPTIONS.map((option) => (
            <ToggleButton key={option.value} value={option.value} sx={toggleButtonSx()}>
              {option.label}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </Box>

      {entries.length === 0 ? (
        <Box sx={{ p: 4, textAlign: "center" }}>
          <Typography variant="body1" sx={{ color: Settings.theme.primary }}>
            {filter === "all" ? "没有可用的服务器" : "该分类下暂无服务器"}
          </Typography>
        </Box>
      ) : (
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
            gap: "16px",
          }}
        >
          {entries.map((entry) => (
            <ServerCard key={entry.server.hostname} entry={entry} onOpen={setSelectedHostname} />
          ))}
        </Box>
      )}

      {selectedHostname && (
        <ServerDetailDialog key={selectedHostname} hostname={selectedHostname} onClose={closeDialog} />
      )}
    </Box>
  );
}
