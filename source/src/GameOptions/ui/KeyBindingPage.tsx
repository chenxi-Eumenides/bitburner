import {
  Box,
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import React, { useCallback, useEffect, useState } from "react";
import { Settings } from "../../Settings/Settings";
import { getRecordKeys } from "../../Types/Record";
import { Modal } from "../../ui/React/Modal";
import { ComplexPage } from "../../ui/Enums";
import { KEY } from "../../utils/KeyboardEventKey";
import {
  areDifferentKeyCombinations,
  convertKeyboardEventToKeyCombination,
  CurrentKeyBindings,
  DefaultKeyBindings,
  determineKeyBindingTypes,
  getKeyCombination,
  isKeyCombinationPressed,
  isSpoilerKeyBindingType,
  KeyBindingEvents,
  KeyBindingEventType,
  mergePlayerDefinedKeyBindings,
  parseKeyCombinationToString,
  type PlayerDefinedKeyBindingsType,
  ScriptEditorAction,
  SpoilerKeyBindingTypes,
  type KeyBindingType,
  type KeyCombination,
} from "../../utils/KeyBindingUtils";
import { GameOptionsPage } from "./GameOptionsPage";
import { dialogBoxCreate } from "../../ui/React/DialogBox";
import { knowAboutBitverse } from "../../BitNode/BitNodeUtils";
import { pageLabel } from "../../Sidebar/ui/PageLabels";
import type { Page } from "../../ui/Router";
import { SettingsRow, SettingsSection, settingsButtonSx } from "./SettingsSection";

function keyBindingLabel(keyBindingType: string): string {
  switch (keyBindingType) {
    case ScriptEditorAction.Save:
      return "脚本编辑器：保存";
    case ScriptEditorAction.GoToTerminal:
      return "脚本编辑器：前往终端";
    case ScriptEditorAction.Run:
      return "脚本编辑器：运行";
    case "Terminal-ClearScreen":
      return "终端：清除屏幕";
    default:
      return pageLabel(keyBindingType as Page);
  }
}

function determineConflictKeys(
  keyBindingType: KeyBindingType,
  isPrimary: boolean,
  newCombination: KeyCombination,
): Set<string> {
  const conflicts: Set<string> = determineKeyBindingTypes(CurrentKeyBindings, newCombination);
  // Check if the new combination is the same as the current key binding.
  if (conflicts.has(keyBindingType)) {
    const currentKeyBinding = getKeyCombination(CurrentKeyBindings, keyBindingType, isPrimary);
    if (
      currentKeyBinding &&
      currentKeyBinding.control === newCombination.control &&
      currentKeyBinding.alt === newCombination.alt &&
      currentKeyBinding.shift === newCombination.shift &&
      currentKeyBinding.meta === newCombination.meta &&
      currentKeyBinding.key === newCombination.key
    ) {
      conflicts.delete(keyBindingType);
    }
  }
  // Common single-key hotkeys.
  if (
    isKeyCombinationPressed(newCombination, { key: KEY.ESC }) ||
    isKeyCombinationPressed(newCombination, { key: KEY.ENTER }) ||
    isKeyCombinationPressed(newCombination, { key: KEY.TAB })
  ) {
    conflicts.add("常用快捷键");
  }
  // Copy - Paste - Cut
  if (window.navigator.userAgent.includes("Mac")) {
    if (
      isKeyCombinationPressed(newCombination, { meta: true, key: KEY.C }) ||
      isKeyCombinationPressed(newCombination, { meta: true, key: KEY.V }) ||
      isKeyCombinationPressed(newCombination, { meta: true, key: KEY.X })
    ) {
      conflicts.add("常用快捷键");
    }
  } else {
    if (
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.C }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.V }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.X })
    ) {
      conflicts.add("常用快捷键");
    }
  }
  // Terminal-ClearScreen
  if (isKeyCombinationPressed(newCombination, { control: true, key: KEY.L })) {
    conflicts.add("Terminal-ClearScreen");
  }
  // Bash hotkeys
  if (
    Settings.EnableBashHotkeys &&
    (isKeyCombinationPressed(newCombination, { control: true, key: KEY.M }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.P }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.C }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.A }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.E }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.B }) ||
      isKeyCombinationPressed(newCombination, { alt: true, key: KEY.B }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.F }) ||
      isKeyCombinationPressed(newCombination, { alt: true, key: KEY.F }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.H }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.D }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.W }) ||
      isKeyCombinationPressed(newCombination, { alt: true, key: KEY.D }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.U }) ||
      isKeyCombinationPressed(newCombination, { control: true, key: KEY.K }))
  ) {
    conflicts.add("Bash 快捷键");
  }
  // Remove spoilers in the list
  if (!knowAboutBitverse()) {
    for (const conflict of conflicts) {
      if (!isSpoilerKeyBindingType(conflict)) {
        continue;
      }
      conflicts.delete(conflict);
      conflicts.add("终局内容");
    }
  }
  return conflicts;
}

export function isCustomKeyCombination(keyBindingType: KeyBindingType, isPrimary: boolean): boolean {
  const slot = isPrimary ? 0 : 1;
  // Check if the player sets a binding.
  if (!Settings.KeyBindings[keyBindingType] || !Settings.KeyBindings[keyBindingType][slot]) {
    return false;
  }
  // If there is not a default binding, this binding is a custom one.
  if (!DefaultKeyBindings[keyBindingType][slot]) {
    return true;
  }
  return areDifferentKeyCombinations(
    DefaultKeyBindings[keyBindingType][slot],
    Settings.KeyBindings[keyBindingType][slot],
  );
}

function SettingUpKeyBindingModal({
  open,
  onClose,
  keyBindingType,
  isPrimary,
}: {
  open: boolean;
  onClose: () => void;
  keyBindingType: KeyBindingType;
  isPrimary: boolean;
}): React.ReactElement {
  const [combination, setCombination] = useState(getKeyCombination(CurrentKeyBindings, keyBindingType, isPrimary));
  const [conflicts, setConflicts] = useState(
    combination ? determineConflictKeys(keyBindingType, isPrimary, combination) : new Set<string>(),
  );
  const handler = useCallback(
    (event: KeyboardEvent) => {
      event.preventDefault();
      if (event.getModifierState(event.key)) {
        return;
      }

      const newCombination = convertKeyboardEventToKeyCombination(event);
      setCombination(newCombination);
      setConflicts(determineConflictKeys(keyBindingType, isPrimary, newCombination));
    },
    [keyBindingType, isPrimary],
  );

  useEffect(() => {
    const currentKeyCombination = getKeyCombination(CurrentKeyBindings, keyBindingType, isPrimary);
    setCombination(currentKeyCombination);
    setConflicts(
      currentKeyCombination
        ? determineConflictKeys(keyBindingType, isPrimary, currentKeyCombination)
        : new Set<string>(),
    );
    /**
     * Add/remove handlers and emit an event that notifies subscribers if the player is setting up key bindings. When
     * they are doing that, we need to stop processing key events. For example, if they are setting key bindings and
     * they press Alt+T, we need to save that setting instead of going to the terminal.
     *
     * The action of going to a different page is handled in src\Sidebar\ui\SidebarRoot.tsx. When checking simple cases
     * (focusing on working, being in BitVerse, etc.), we can use the Player object and Router.page(). However, checking
     * if the player is setting key bindings is not easy for code in SidebarRoot, especially if we want to decouple
     * their logic and keep the dependency chain simple. It's best to do that by using the event system.
     */
    if (open) {
      document.addEventListener("keydown", handler);
      KeyBindingEvents.emit(KeyBindingEventType.StartSettingUp);
    } else {
      document.removeEventListener("keydown", handler);
      KeyBindingEvents.emit(KeyBindingEventType.StopSettingUp);
    }
  }, [open, keyBindingType, isPrimary, handler]);

  const onClickClear = () => {
    setCombination(null);
    setConflicts(new Set());
  };
  const onClickDefault = () => {
    const defaultKeyCombination = getKeyCombination(DefaultKeyBindings, keyBindingType, isPrimary);
    setCombination(defaultKeyCombination);
    setConflicts(
      defaultKeyCombination
        ? determineConflictKeys(keyBindingType, isPrimary, defaultKeyCombination)
        : new Set<string>(),
    );
  };
  const onClickOK = () => {
    // Build a new object so the Settings proxy forwards the change to the
    // server instead of mutating Settings.KeyBindings in place.
    const next = { ...Settings.KeyBindings } as PlayerDefinedKeyBindingsType;
    const existing = next[keyBindingType] ?? structuredClone(DefaultKeyBindings[keyBindingType]);
    const updated: [KeyCombination | null, KeyCombination | null] = [existing[0], existing[1]];
    updated[isPrimary ? 0 : 1] = combination;
    next[keyBindingType] = updated;
    Settings.KeyBindings = next;
    // Merge key bindings with DefaultKeyBindings.
    mergePlayerDefinedKeyBindings(next);
    onClose();
  };
  const onClickCancel = () => {
    onClose();
  };

  const modalButtonSx = [settingsButtonSx(), { minWidth: "100px" }] as const;

  return (
    <Modal open={open} onClose={onClose}>
      <Box
        sx={{
          width: "320px",
          maxWidth: "70vw",
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "stretch",
          gap: 1.5,
          textAlign: "center",
        }}
      >
        <Typography sx={{ px: 1 }}>请按下你想使用的按键</Typography>
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            minHeight: "100px",
            px: 2,
            py: 1.5,
            border: `1px solid ${Settings.theme.primary}`,
            borderRadius: "8px",
            backgroundColor: Settings.theme.well,
            color: Settings.theme.primary,
            fontSize: "1.1em",
            overflowWrap: "anywhere",
          }}
        >
          {parseKeyCombinationToString(combination)}
        </Box>
        <Typography
          role="status"
          sx={{
            color: conflicts.size > 0 ? Settings.theme.warning : Settings.theme.primary,
            overflowWrap: "anywhere",
          }}
        >
          {conflicts.size === 0 ? "未检测到冲突" : `冲突：${[...conflicts].map(keyBindingLabel).join("、")}`}
        </Typography>
        <Box sx={{ display: "flex", gap: 1, justifyContent: "center", flexWrap: "wrap" }}>
          <Button onClick={onClickClear} sx={modalButtonSx}>
            清除
          </Button>
          <Button onClick={onClickDefault} sx={modalButtonSx}>
            默认
          </Button>
        </Box>
        <Box sx={{ display: "flex", gap: 1, justifyContent: "center", flexWrap: "wrap" }}>
          <Button onClick={onClickOK} sx={modalButtonSx}>
            确定
          </Button>
          <Button onClick={onClickCancel} sx={modalButtonSx}>
            取消
          </Button>
        </Box>
      </Box>
    </Modal>
  );
}

export function KeyBindingPage(): React.ReactElement {
  const [popupOpen, setPopupOpen] = useState(false);
  const [keyBindingType, setKeyBindingType] = useState<KeyBindingType>(ComplexPage.Options);
  const [isPrimary, setIsPrimary] = useState(true);

  const showModal = (keyBindingType: KeyBindingType, isPrimary: boolean) => {
    setPopupOpen(true);
    setKeyBindingType(keyBindingType);
    setIsPrimary(isPrimary);
  };

  const onClickHowToUse = () => {
    dialogBoxCreate(
      <>
        <Typography>
          每个“操作”最多可分配 2 个按键组合。如果同一按键组合被分配给多个操作，按下该组合将执行所有这些操作。
        </Typography>
        <br />
        <Typography>
          某些按键组合无法使用。操作系统和浏览器通常内置了一些无法覆盖的按键绑定。例如在 Windows 上，Windows+R
          始终会打开“运行”对话框。
        </Typography>
        <br />
        <Typography>
          设置按键绑定时，冲突列表中可能出现“终局内容”。这表示该按键组合当前正被你尚未解锁的功能使用。
        </Typography>
        <br />
        <Typography>
          在非 Apple 键盘上，“Windows”键（其他名称：win、start、super、meta 等）显示为 ⊞。在 Apple 键盘上，
          command 键显示为 ⌘。
        </Typography>
      </>,
    );
  };

  const cellBorder = `1px solid ${Settings.theme.well}`;
  const keyBindingRows = getRecordKeys(CurrentKeyBindings)
    .filter(
      (keyBindingType) =>
        knowAboutBitverse() || !(SpoilerKeyBindingTypes as unknown as string[]).includes(keyBindingType),
    )
    .map((keyBindingType) => {
      return (
        <TableRow
          key={keyBindingType}
          sx={{
            transition: "background-color 120ms ease",
            "&:hover": { backgroundColor: Settings.theme.well },
            "&:focus-within": { backgroundColor: Settings.theme.well },
          }}
        >
          <TableCell
            sx={{
              px: { xs: 1, sm: 1.5 },
              py: 1,
              width: "38%",
              borderBottom: cellBorder,
              color: Settings.theme.primary,
              overflowWrap: "anywhere",
            }}
          >
            <Typography component="span" sx={{ fontWeight: 500, overflowWrap: "anywhere" }}>
              {keyBindingLabel(keyBindingType)}
            </Typography>
          </TableCell>
          {[0, 1].map((value) => {
            const isPrimary = value === 0;
            const custom = isCustomKeyCombination(keyBindingType, isPrimary);
            return (
              <TableCell
                key={`${keyBindingType}-${value}`}
                sx={{
                  px: { xs: 0.75, sm: 1.5 },
                  py: 1,
                  width: "31%",
                  minWidth: 0,
                  borderBottom: cellBorder,
                }}
              >
                <Button
                  onClick={() => showModal(keyBindingType, isPrimary)}
                  sx={[
                    settingsButtonSx(custom ? Settings.theme.warning : undefined),
                    {
                      width: "100%",
                      minWidth: 0,
                      minHeight: "36px",
                      px: 1,
                      py: 0.75,
                      justifyContent: "center",
                      overflowWrap: "anywhere",
                    },
                  ]}
                >
                  {CurrentKeyBindings[keyBindingType][value] ? (
                    parseKeyCombinationToString(CurrentKeyBindings[keyBindingType][value])
                  ) : (
                    // Use a non-breaking space to make the button fit to the parent cell element.
                    <>&nbsp;</>
                  )}
                </Button>
              </TableCell>
            );
          })}
        </TableRow>
      );
    });

  return (
    <GameOptionsPage title="按键绑定">
      <SettingsSection title="使用说明">
        <SettingsRow
          label="按键绑定说明"
          tooltip={
            <>
              每个操作最多可分配 2 个按键组合。点击下方表格中的按键即可修改绑定。
            </>
          }
        >
          <Button
            onClick={onClickHowToUse}
            sx={[settingsButtonSx(), { whiteSpace: "nowrap" }]}
          >
            使用说明
          </Button>
        </SettingsRow>
      </SettingsSection>
      <SettingsSection title="按键绑定">
        <Box sx={{ width: "100%", maxWidth: "100%", minWidth: 0 }}>
          <Table
            sx={{
              width: "100%",
              maxWidth: "100%",
              minWidth: 0,
              tableLayout: "fixed",
              "& .MuiTableCell-root": { boxSizing: "border-box" },
            }}
          >
            <TableHead>
              <TableRow>
                {[
                  { label: "操作", width: "38%" },
                  { label: "主按键", width: "31%" },
                  { label: "备用按键", width: "31%" },
                ].map((heading) => (
                  <TableCell
                    key={heading.label}
                    sx={{
                      px: { xs: 1, sm: 1.5 },
                      py: 1,
                      width: heading.width,
                      borderBottom: cellBorder,
                      color: Settings.theme.secondary,
                      fontWeight: 600,
                      fontSize: "0.875rem",
                    }}
                  >
                    {heading.label}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>{keyBindingRows}</TableBody>
          </Table>
        </Box>
      </SettingsSection>
      <SettingUpKeyBindingModal
        open={popupOpen}
        onClose={() => setPopupOpen(false)}
        keyBindingType={keyBindingType}
        isPrimary={isPrimary}
      />
    </GameOptionsPage>
  );
}
