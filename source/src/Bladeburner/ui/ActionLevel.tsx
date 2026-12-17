import type { Bladeburner } from "../Bladeburner";
import type { LevelableAction } from "../Types";

import React from "react";
import { Box, IconButton, Tooltip, Typography } from "@mui/material";
import ArrowDropUpIcon from "@mui/icons-material/ArrowDropUp";
import ArrowDropDownIcon from "@mui/icons-material/ArrowDropDown";

import { BladeburnerConstants } from "../data/Constants";
import { Contract } from "../Actions/Contract";
import { dialogBoxCreate } from "../../ui/React/DialogBox";
import { IS_CLIENT } from "../../mirror/bypass";
import { tryAction } from "../../mirror/actions";

interface ActionLevelProps {
  action: LevelableAction;
  isActive: boolean;
  bladeburner: Bladeburner;
  rerender: () => void;
}

export function ActionLevel({ action, isActive, bladeburner, rerender }: ActionLevelProps): React.ReactElement {
  const canIncrease = action.level < action.maxLevel;
  const canDecrease = action.level > 1;
  const successesNeededForNextLevel = action.getSuccessesNeededForNextLevel(
    action instanceof Contract
      ? BladeburnerConstants.ContractSuccessesPerLevel
      : BladeburnerConstants.OperationSuccessesPerLevel,
  );

  function changeLevel(delta: 1 | -1): void {
    if (IS_CLIENT) {
      const result = tryAction("bladeburner.setActionLevel", [action.type, action.name, delta]);
      if (!result.ok) {
        dialogBoxCreate(result.error ?? "Failed to change action level.");
        return;
      }
      rerender();
      return;
    }
    if (delta > 0) {
      if (!canIncrease) return;
      ++action.level;
    } else {
      if (!canDecrease) return;
      --action.level;
    }
    if (isActive) bladeburner.startAction(bladeburner.action);
    rerender();
  }

  function increaseLevel(): void {
    changeLevel(1);
  }

  function decreaseLevel(): void {
    changeLevel(-1);
  }

  return (
    <Box display="flex" flexDirection="row" alignItems="center">
      <Box display="flex">
        <Tooltip title={<Typography>{successesNeededForNextLevel} successes needed for next level</Typography>}>
          <Typography>
            Level: {action.level} / {action.maxLevel}
          </Typography>
        </Tooltip>
      </Box>
      <Tooltip title={isActive ? <Typography>WARNING: changing the level will restart the Operation</Typography> : ""}>
        <span>
          <IconButton disabled={!canIncrease} onClick={increaseLevel}>
            <ArrowDropUpIcon />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip title={isActive ? <Typography>WARNING: changing the level will restart the Operation</Typography> : ""}>
        <span>
          <IconButton disabled={!canDecrease} onClick={decreaseLevel}>
            <ArrowDropDownIcon />
          </IconButton>
        </span>
      </Tooltip>
    </Box>
  );
}
