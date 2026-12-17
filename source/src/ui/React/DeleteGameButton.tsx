import React, { useState } from "react";
import { deleteGame } from "../../db";
import { ConfirmationModal } from "./ConfirmationModal";
import Button from "@mui/material/Button";
import { Tooltip } from "@mui/material";

import DeleteIcon from "@mui/icons-material/Delete";
import { pushDisableRestore } from "../../Electron";
import { IS_CLIENT } from "../../mirror/bypass";
import { dialogBoxCreate } from "./DialogBox";

async function deleteGameOnServer(): Promise<void> {
  const response = await fetch("/api/command", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "game.reset", payload: {} }),
  });
  const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
  if (!response.ok || !data?.ok) {
    throw new Error(data?.error ?? `HTTP ${response.status}`);
  }
}

interface IProps {
  color?: "primary" | "warning" | "error";
}

export function DeleteGameButton({ color = "primary" }: IProps): React.ReactElement {
  const [modalOpened, setModalOpened] = useState(false);

  return (
    <>
      <Tooltip title="This will permanently delete your local save game. Did you export it before?">
        <Button startIcon={<DeleteIcon />} color={color} onClick={() => setModalOpened(true)}>
          Delete Save
        </Button>
      </Tooltip>
      <ConfirmationModal
        onConfirm={() => {
          setModalOpened(false);
          if (IS_CLIENT) {
            // Server deletes the current save and restarts the engine. The
            // request is async because the engine exits; reload afterwards.
            deleteGameOnServer()
              .then(() => {
                pushDisableRestore();
                setTimeout(() => location.reload(), 1500);
              })
              .catch((r: unknown) => {
                console.error("Could not delete game: %o", r);
                dialogBoxCreate(`Could not delete game: ${String(r)}`);
              });
            return;
          }
          deleteGame()
            .then(() => {
              pushDisableRestore();
              setTimeout(() => location.reload(), 0);
            })
            .catch((r) => console.error("Could not delete game: %o", r));
        }}
        open={modalOpened}
        onClose={() => setModalOpened(false)}
        confirmationText={"Really delete your game? (It's permanent!)"}
        additionalButton={<Button onClick={() => setModalOpened(false)}>Cancel</Button>}
      />
    </>
  );
}
