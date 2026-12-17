import type { Bladeburner } from "../Bladeburner";
import type { Action } from "../Types";

import React from "react";
import { ButtonWithTooltip } from "../../ui/Components/ButtonWithTooltip";
import { dialogBoxCreate } from "../../ui/React/DialogBox";
import { IS_CLIENT } from "../../mirror/bypass";
import { tryAction } from "../../mirror/actions";

interface StartButtonProps {
  bladeburner: Bladeburner;
  action: Action;
  rerender: () => void;
}
export function StartButton({ bladeburner, action, rerender }: StartButtonProps): React.ReactElement {
  const availability = action.getAvailability(bladeburner);
  const disabledReason = availability.available ? "" : availability.error;

  function onStart(): void {
    if (disabledReason) return;
    if (IS_CLIENT) {
      const result = tryAction("bladeburner.startAction", [action.type, action.name]);
      if (!result.ok) {
        dialogBoxCreate(result.error ?? `开始 ${action.name} 失败。`);
        return;
      }
      const startResult = result.result as { success?: boolean; message?: string } | undefined;
      if (startResult && !startResult.success) {
        dialogBoxCreate(startResult.message ?? `无法开始行动 ${action.name}。`);
      }
      rerender();
      return;
    }
    bladeburner.startAction(action.id);
    rerender();
  }

  return (
    <ButtonWithTooltip
      buttonProps={{ style: { marginLeft: "1rem" } }}
      disabledTooltip={disabledReason}
      onClick={onStart}
    >
      开始
    </ButtonWithTooltip>
  );
}
