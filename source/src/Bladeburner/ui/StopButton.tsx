import type { Bladeburner } from "../Bladeburner";

import React from "react";
import { Button } from "@mui/material";
import { dialogBoxCreate } from "../../ui/React/DialogBox";
import { IS_CLIENT } from "../../mirror/bypass";
import { tryAction } from "../../mirror/actions";

interface StopButtonProps {
  bladeburner: Bladeburner;
  rerender: () => void;
}
export function StopButton({ bladeburner, rerender }: StopButtonProps): React.ReactElement {
  function onClick(): void {
    if (IS_CLIENT) {
      const result = tryAction("bladeburner.stopAction");
      if (!result.ok) {
        dialogBoxCreate(result.error ?? "Failed to stop Bladeburner action.");
        return;
      }
      rerender();
      return;
    }
    bladeburner.resetAction();
    rerender();
  }

  return (
    <Button style={{ marginLeft: "1rem" }} onClick={onClick}>
      Stop
    </Button>
  );
}
