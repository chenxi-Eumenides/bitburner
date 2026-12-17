/**
 * React Component for displaying all of the player's installed Augmentations and
 * Source-Files.
 *
 * It also contains 'configuration' buttons that allow you to change how the
 * Augs/SF's are displayed
 */
import { Box, ListItemButton, Paper, Typography } from "@mui/material";
import Button from "@mui/material/Button";
import List from "@mui/material/List";
import Tooltip from "@mui/material/Tooltip";
import TextField from "@mui/material/TextField";
import Search from "@mui/icons-material/Search";
import React, { useState } from "react";
import { OwnedAugmentationsOrderSetting } from "../../Settings/SettingEnums";
import { Settings } from "../../Settings/Settings";
import { Player } from "@player";
import { Augmentations } from "../Augmentations";
import { AugmentationName } from "@enums";
import { useRerender } from "../../ui/React/hooks";
import type { PlayerOwnedAugmentation } from "../PlayerOwnedAugmentation";

export function InstalledAugmentations(): React.ReactElement {
  const rerender = useRerender();
  const sourceAugs = Player.augmentations.slice().filter((aug) => aug.name !== AugmentationName.NeuroFluxGovernor);

  const [selectedAug, setSelectedAug] = useState<PlayerOwnedAugmentation | undefined>(sourceAugs[0]);

  const [filterText, setFilterText] = useState("");
  const matches = (s1: string, s2: string) => s1.toLowerCase().includes(s2.toLowerCase());
  const filteredSourceAugs = sourceAugs.filter((aug) => {
    if (filterText === "") {
      return true;
    }
    return (
      matches(Augmentations[aug.name].name, filterText) ||
      matches(Augmentations[aug.name].info, filterText) ||
      matches(Augmentations[aug.name].stats, filterText)
    );
  });

  if (Settings.OwnedAugmentationsOrder === OwnedAugmentationsOrderSetting.Alphabetically) {
    filteredSourceAugs.sort((aug1, aug2) => {
      return aug1.name.localeCompare(aug2.name);
    });
  }

  function sortByAcquisitionTime(): void {
    Settings.OwnedAugmentationsOrder = OwnedAugmentationsOrderSetting.AcquisitionTime;
    rerender();
  }

  function sortInOrder(): void {
    Settings.OwnedAugmentationsOrder = OwnedAugmentationsOrderSetting.Alphabetically;
    rerender();
  }

  let selectedAugDetail;
  if (selectedAug) {
    const aug = Augmentations[selectedAug.name];
    selectedAugDetail = (
      <Box sx={{ m: 1 }}>
        <Typography variant="h6" sx={{ display: "flex", alignItems: "center", flexWrap: "wrap" }}>
          {selectedAug.name}
        </Typography>
        <Typography sx={{ maxHeight: 350, overflowY: "scroll", whiteSpace: "pre-wrap" }}>
          {typeof aug.info === "string" ? <span>{aug.info}</span> : aug.info}
          <br />
          <br />
          {aug.stats}
        </Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ width: "100%" }}>
      <Paper sx={{ p: 1 }}>
        <Typography variant="h5">已安装的强化</Typography>
        <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr" }}>
          <Tooltip title={"按字母顺序排列强化"}>
            <Button sx={{ width: "100%" }} onClick={sortInOrder}>
              按顺序排列
            </Button>
          </Tooltip>
          <Tooltip title={"按照获得时间排列强化（与默认相同）"}>
            <Button sx={{ width: "100%" }} onClick={sortByAcquisitionTime}>
              按获得时间排序
            </Button>
          </Tooltip>
        </Box>
      </Paper>
      {sourceAugs.length > 0 ? (
        <Paper sx={{ display: "grid", gridTemplateColumns: "1fr 3fr" }}>
          <Box>
            <TextField
              style={{ width: "100%" }}
              value={filterText}
              onChange={(e) => {
                setFilterText(e.target.value);
              }}
              InputProps={{ startAdornment: <Search /> }}
            />
            <List sx={{ height: 400, overflowY: "scroll", borderRight: `1px solid ${Settings.theme.welllight}` }}>
              {filteredSourceAugs.map((k, i) => (
                <ListItemButton key={i + 1} onClick={() => setSelectedAug(k)} selected={selectedAug === k}>
                  <Typography>{k.name}</Typography>
                </ListItemButton>
              ))}
            </List>
          </Box>
          {selectedAugDetail}
        </Paper>
      ) : (
        <Paper sx={{ p: 1 }}>
          <Typography>尚未安装任何强化</Typography>
        </Paper>
      )}
    </Box>
  );
}
