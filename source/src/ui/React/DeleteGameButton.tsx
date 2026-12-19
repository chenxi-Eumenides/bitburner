import React, { useState } from "react";
import { deleteGame } from "../../db";
import { ConfirmationModal } from "./ConfirmationModal";
import Button from "@mui/material/Button";
import { Tooltip } from "@mui/material";

import DeleteIcon from "@mui/icons-material/Delete";
import { pushDisableRestore } from "../../Electron";
import { IS_CLIENT } from "../../mirror/bypass";
import { getPageId } from "../../mirror/pageId";
import { dialogBoxCreate } from "./DialogBox";

async function deleteGameOnServer(): Promise<void> {
  const response = await fetch("/api/command", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Bitburner-Page-Id": getPageId() },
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
      <Tooltip title="这将永久删除你的本地存档。你之前导出过存档吗？">
        <Button startIcon={<DeleteIcon />} color={color} onClick={() => setModalOpened(true)}>
          删除存档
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
                console.error("删除游戏失败：%o", r);
                dialogBoxCreate(`删除游戏失败：${String(r)}`);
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
        confirmationText={"真的要删除你的游戏吗？（此操作不可恢复！）"}
        additionalButton={<Button onClick={() => setModalOpened(false)}>取消</Button>}
      />
    </>
  );
}
