import type { LevelableAction } from "../Types";

import React from "react";
import { Box, Switch, Tooltip, Typography } from "@mui/material";
import { dialogBoxCreate } from "../../ui/React/DialogBox";
import { IS_CLIENT } from "../../mirror/bypass";
import { tryAction } from "../../mirror/actions";

interface AutoLevelProps {
  action: LevelableAction;
  rerender: () => void;
}

export function Autolevel({ action, rerender }: AutoLevelProps): React.ReactElement {
  function onAutolevel(event: React.ChangeEvent<HTMLInputElement>): void {
    if (IS_CLIENT) {
      const result = tryAction("bladeburner.setAutolevel", [action.type, action.name, event.target.checked]);
      if (!result.ok) {
        dialogBoxCreate(result.error ?? "Failed to update autolevel setting.");
        return;
      }
      rerender();
      return;
    }
    action.autoLevel = event.target.checked;
    rerender();
  }
  return (
    <Box display="flex" flexDirection="row" alignItems="center">
      <Tooltip title={<Typography>Automatically increase operation level when possible</Typography>}>
        <Typography> Autolevel:</Typography>
      </Tooltip>
      <Switch checked={action.autoLevel} onChange={onAutolevel} />
    </Box>
  );
}
