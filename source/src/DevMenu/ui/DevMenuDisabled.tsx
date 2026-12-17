import React from "react";
import Typography from "@mui/material/Typography";

/**
 * Development menu pages mutate arbitrary game state, which is not allowed on
 * the mirror client. Server actions are intentionally not exposed for these
 * debugging tools; the page renders this notice instead of interactive writes.
 */
export function DevMenuDisabled({ name }: { name: string }): React.ReactElement {
  return (
    <Typography>
      Development menu section "{name}" is disabled on the mirror client. Use server-side tooling or edit the save
      through the supported import/export flow instead.
    </Typography>
  );
}
