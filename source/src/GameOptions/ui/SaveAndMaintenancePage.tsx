import {
  BugReport,
  Chat,
  Download,
  Fingerprint,
  LibraryBooks,
  Palette,
  Reddit,
  Save,
  Upload,
} from "@mui/icons-material";
import { Box, Button, Tooltip, Typography } from "@mui/material";
import React, { useRef, useState } from "react";
import { FileDiagnosticModal } from "../../Diagnostic/FileDiagnosticModal";
import { ImportData, getSaveDataFromFile, getImportDataFromSaveData, importGame } from "../../SaveObject";
import { StyleEditorButton } from "../../Themes/ui/StyleEditorButton";
import { ThemeEditorButton } from "../../Themes/ui/ThemeEditorButton";
import { ConfirmationModal } from "../../ui/React/ConfirmationModal";
import { DeleteGameButton } from "../../ui/React/DeleteGameButton";
import { OptionSwitch } from "../../ui/React/OptionSwitch";
import { SnackbarEvents } from "../../ui/React/Snackbar";
import { ToastVariant } from "@enums";
import { SoftResetButton } from "../../ui/React/SoftResetButton";
import { Page, Router } from "../../ui/Router";
import { convertTimeMsToTimeElapsedString } from "../../utils/StringHelperFunctions";
import { Player } from "@player";
import { CONSTANTS } from "../../Constants";
import { GameOptionsPage } from "./GameOptionsPage";
import {
  SettingsSection,
  settingsActionWrapperSx,
  settingsButtonSx,
} from "./SettingsSection";
import { CreditsModal } from "./CreditsModal";

interface IProps {
  save: () => void;
  export: () => void;
  forceKill: () => void;
  softReset: () => void;
  reactivateTutorial: () => void;
}

function ActionItem({ children, span = false }: { children: React.ReactNode; span?: boolean }): React.ReactElement {
  return (
    <Box sx={[settingsActionWrapperSx(), span ? { gridColumn: "1 / -1" } : {}]}>{children}</Box>
  );
}

const actionGridSx = () => ({
  display: "grid",
  gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "repeat(2, minmax(0, 1fr))" },
  gap: 1,
  p: 1.5,
  minWidth: 0,
  alignItems: "stretch",
});

export const SaveAndMaintenancePage = (props: IProps): React.ReactElement => {
  const importInput = useRef<HTMLInputElement>(null);

  const [diagnosticOpen, setDiagnosticOpen] = useState(false);
  const [importSaveOpen, setImportSaveOpen] = useState(false);
  const [importData, setImportData] = useState<ImportData | null>(null);
  const [syncSteamAchievements, setSyncSteamAchievements] = useState(true);

  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [creditsOpen, setCreditsOpen] = useState(false);

  function startImport(): void {
    if (!window.File || !window.FileReader || !window.FileList || !window.Blob) return;
    const ii = importInput.current;
    if (ii === null) throw new Error("import input should not be null");
    ii.click();
  }

  async function onImport(event: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    try {
      const saveData = await getSaveDataFromFile(event.target.files);
      const data = await getImportDataFromSaveData(saveData);
      setImportData(data);
      setImportSaveOpen(true);
      setSyncSteamAchievements(data.playerData?.syncSteamAchievements ?? true);
    } catch (e: unknown) {
      console.error(e);
      SnackbarEvents.emit(String(e), ToastVariant.ERROR, 5000);
    } finally {
      // Re-trigger if we import the same save
      event.target.value = "";
    }
  }

  async function confirmedImportGame(): Promise<void> {
    if (!importData) return;

    try {
      let overrideSettings = undefined;
      if (syncSteamAchievements !== importData.playerData?.syncSteamAchievements) {
        overrideSettings = {
          SyncSteamAchievements: syncSteamAchievements,
        };
      }
      await importGame(importData.saveData, overrideSettings);
    } catch (e: unknown) {
      console.error(e);
      SnackbarEvents.emit(String(e), ToastVariant.ERROR, 5000);
    }

    setImportSaveOpen(false);
    setImportData(null);
  }

  function compareSaveGame(): void {
    if (!importData) return;
    Router.toPage(Page.ImportSave, { saveData: importData.saveData });
    setImportSaveOpen(false);
    setImportData(null);
  }

  return (
    <GameOptionsPage title="存档与维护">
      <SettingsSection title="存档管理">
        <Box sx={actionGridSx()}>
          <ActionItem>
            <Button onClick={() => props.save()} startIcon={<Save />}>
              存档
            </Button>
          </ActionItem>
          <ActionItem>
            <DeleteGameButton />
          </ActionItem>
          <ActionItem>
            <Tooltip title={<Typography>将游戏导出为文本文件。</Typography>}>
              <Button onClick={() => props.export()} startIcon={<Download />}>
                导出游戏
              </Button>
            </Tooltip>
          </ActionItem>
          <ActionItem>
            <Tooltip
              title={
                <Typography>
                  从文本文件导入游戏。
                  <br />
                  这将<strong>覆盖</strong>你当前的游戏。请先备份！
                </Typography>
              }
            >
              <Button onClick={startImport} startIcon={<Upload />}>
                导入游戏
                <input
                  ref={importInput}
                  id="import-game-file-selector"
                  type="file"
                  hidden
                  onChange={(event) => {
                    onImport(event).catch((error) => {
                      console.error(error);
                    });
                  }}
                />
              </Button>
            </Tooltip>
          </ActionItem>
        </Box>
        <Box sx={{ px: 2, py: 1.25, minWidth: 0 }}>
          <Typography variant="body2" sx={{ overflowWrap: "anywhere", wordBreak: "break-all", minWidth: 0 }}>
            存档 ID：{Player.identifier}
          </Typography>
        </Box>
      </SettingsSection>

      <SettingsSection title="游戏维护">
        <Box sx={actionGridSx()}>
          <ActionItem span>
            <Tooltip
              title={
                <Typography>
                  强制杀死所有正在运行的脚本，以应对游戏出现 bug 或意外问题的情况。使用后请保存游戏并重新加载页面。
                  这与普通杀死不同：普通杀死会通知脚本自行关闭，而强制杀死只是移除对脚本的引用（脚本应会自行崩溃）。
                  这不会删除你电脑上的文件，只会强制杀死所有脚本的运行实例。
                </Typography>
              }
            >
              <Button onClick={() => props.forceKill()}>强制杀死所有活动脚本</Button>
            </Tooltip>
          </ActionItem>
          <ActionItem>
            <SoftResetButton onTriggered={props.softReset} />
          </ActionItem>
          <ActionItem>
            <Tooltip
              title={
                <Typography>
                  如果你的存档文件过大，可以使用此按钮查看所有服务器上全部文件的映射情况。注意：其中可能包含剧透内容。
                </Typography>
              }
            >
              <Button onClick={() => setDiagnosticOpen(true)}>诊断文件</Button>
            </Tooltip>
          </ActionItem>
        </Box>
      </SettingsSection>

      <SettingsSection title="主题与外观">
        <Box sx={actionGridSx()}>
          <ActionItem span>
            <Tooltip title="前往主题浏览器查看预置主题合集。">
              <Button startIcon={<Palette />} onClick={() => Router.toPage(Page.ThemeBrowser)}>
                主题浏览器
              </Button>
            </Tooltip>
          </ActionItem>
          <ActionItem>
            <ThemeEditorButton />
          </ActionItem>
          <ActionItem>
            <StyleEditorButton />
          </ActionItem>
        </Box>
      </SettingsSection>

      <SettingsSection title="帮助与社区">
        <Box sx={actionGridSx()}>
          <ActionItem>
            <Button startIcon={<Fingerprint />} onClick={() => setCreditsOpen(true)}>
              制作人员
            </Button>
          </ActionItem>
          <ActionItem>
            <Tooltip title={<Typography>发起 GitHub issue，帮助开发者查找 bug！</Typography>}>
              <Button
                startIcon={<BugReport />}
                href="https://github.com/bitburner-official/bitburner-src/issues/new"
                target="_blank"
              >
                报告 Bug
              </Button>
            </Tooltip>
          </ActionItem>
          <ActionItem>
            <Button startIcon={<Chat />} href={CONSTANTS.DiscordURL} target="_blank">
              Discord
            </Button>
          </ActionItem>
          <ActionItem>
            <Button startIcon={<Reddit />} href="https://www.reddit.com/r/bitburner" target="_blank">
              Reddit
            </Button>
          </ActionItem>
          <ActionItem span>
            <Button startIcon={<LibraryBooks />} onClick={() => setConfirmResetOpen(true)}>
              重玩教程
            </Button>
          </ActionItem>
        </Box>
      </SettingsSection>

      <CreditsModal open={creditsOpen} onClose={() => setCreditsOpen(false)} />
      <FileDiagnosticModal open={diagnosticOpen} onClose={() => setDiagnosticOpen(false)} />

      <ConfirmationModal
        open={importSaveOpen}
        onClose={() => setImportSaveOpen(false)}
        onConfirm={() => {
          confirmedImportGame().catch((error) => {
            console.error(error);
          });
        }}
        additionalButton={<Button sx={settingsButtonSx()} onClick={compareSaveGame}>对比存档</Button>}
        confirmationText={
          <>
            导入新游戏将<strong>完全清除</strong>当前数据！
            <br />
            <br />
            导入前请确保已备份当前存档文件。
            <br />
            你尝试导入的文件似乎是有效的。
            {(importData?.playerData?.lastSave ?? 0) > 0 && (
              <>
                <br />
                <br />
                存档文件的导出时间为{" "}
                <strong>{new Date(importData?.playerData?.lastSave ?? 0).toLocaleString()}</strong>
              </>
            )}
            {(importData?.playerData?.totalPlaytime ?? 0) > 0 && (
              <>
                <br />
                <br />
                导入游戏的累计游戏时长：{" "}
                {convertTimeMsToTimeElapsedString(importData?.playerData?.totalPlaytime ?? 0)}
              </>
            )}
            <br />
            <br />
            <OptionSwitch
              checked={syncSteamAchievements}
              onChange={(newValue) => setSyncSteamAchievements(newValue)}
              text="同步 Steam 成就"
              tooltip={
                <>
                  此设置仅用于 Steam 版本。启用后，游戏会自动将你已解锁的 Steam 成就同步到 Steam 云端。
                </>
              }
            />
            <br />
          </>
        }
      />

      <ConfirmationModal
        open={confirmResetOpen}
        onClose={() => setConfirmResetOpen(false)}
        onConfirm={props.reactivateTutorial}
        confirmationText={"重新开始教程？运行中的脚本将被杀死。"}
        additionalButton={
          <Button sx={settingsButtonSx()} onClick={() => setConfirmResetOpen(false)}>
            取消
          </Button>
        }
      />
    </GameOptionsPage>
  );
};
