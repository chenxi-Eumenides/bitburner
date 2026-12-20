import React, { useEffect, useState } from "react";
import { Box, TextField, Typography } from "@mui/material";
import { Settings } from "../../Settings/Settings";
import { GameOptionsPage } from "./GameOptionsPage";
import { formatTime } from "../../utils/helpers/formatTime";
import { SettingsRow, SettingsSection, SettingsSwitchRow, settingsInputSx } from "./SettingsSection";

export const InterfacePage = (): React.ReactElement => {
  const [timestampFormat, setTimestampFormat] = useState(Settings.TimestampsFormat);

  useEffect(() => {
    setTimestampFormat(Settings.TimestampsFormat);
  }, [Settings.TimestampsFormat]);

  function handleTimestampFormatChange(event: React.ChangeEvent<HTMLInputElement>): void {
    setTimestampFormat(event.target.value);
    Settings.TimestampsFormat = event.target.value;
  }

  const timestampIsInvalid = timestampFormat !== "" && formatTime(timestampFormat) === "format error";
  return (
    <GameOptionsPage title="界面">
      <SettingsSection title="显示效果">
        <SettingsSwitchRow
          checked={Settings.DisableASCIIArt}
          onChange={(newValue) => (Settings.DisableASCIIArt = newValue)}
          text="禁用 ASCII 艺术"
          tooltip={
            <>
              设置后，UI 元素的 ASCII 艺术将被禁用。此设置不影响派系描述中的 ASCII 艺术。
            </>
          }
        />
        <SettingsSwitchRow
          checked={Settings.DisableTextEffects}
          onChange={(newValue) => (Settings.DisableTextEffects = newValue)}
          text="禁用文字特效"
          tooltip={
            <>
              设置后，将不再显示文字特效。如果某些区域的文字难以阅读，这会有所帮助。
            </>
          }
        />
        <SettingsSwitchRow
          checked={Settings.DisableOverviewProgressBars}
          onChange={(newValue) => (Settings.DisableOverviewProgressBars = newValue)}
          text="禁用概览进度条"
          tooltip={<>设置后，角色概览中的进度条将被隐藏。</>}
        />
        <SettingsSwitchRow
          checked={Settings.ShowMiddleNullTimeUnit}
          onChange={(newValue) => (Settings.ShowMiddleNullTimeUnit = newValue)}
          text="显示所有中间时间单位（即使为 0）"
          tooltip={<>示例：1 小时 13 秒 将显示为 1 小时 0 分 13 秒。</>}
        />
      </SettingsSection>
      <SettingsSection title="时间戳格式">
        <SettingsRow
          label="时间戳格式"
          tooltip={
            <>
              终端命令和日志条目将附带时间戳。参见 https://date-fns.org/docs/Getting-Started/
            </>
          }
          controlFlex
          controlMaxWidth="460px"
        >
          <Box sx={{ width: "100%", minWidth: 0 }}>
            <TextField
              key="timestampFormat"
              fullWidth
              sx={settingsInputSx()}
              value={timestampFormat}
              onChange={handleTimestampFormatChange}
              placeholder="yyyy-MM-dd hh:mm:ss"
              inputProps={{ "aria-label": "时间戳格式" }}
            />
            <Typography
              variant="body2"
              sx={{
                mt: 0.75,
                color: timestampIsInvalid ? Settings.theme.error : Settings.theme.primary,
                overflowWrap: "anywhere",
              }}
            >
              时间戳示例：{timestampFormat !== "" ? formatTime(timestampFormat) : "无时间戳"}
            </Typography>
          </Box>
        </SettingsRow>
      </SettingsSection>
    </GameOptionsPage>
  );
};
