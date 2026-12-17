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
        dialogBoxCreate(result.error ?? "更新自动等级设置失败。");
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
      <Tooltip title={<Typography>尽可能自动提升行动等级</Typography>}>
        <Typography> 自动升级：</Typography>
      </Tooltip>
      <Switch checked={action.autoLevel} onChange={onAutolevel} />
    </Box>
  );
}
