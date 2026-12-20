import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import { Box, Tooltip, Typography } from "@mui/material";
import type { Theme } from "@mui/material/styles";
import type { SystemStyleObject } from "@mui/system";
import React from "react";
import { Settings } from "../../Settings/Settings";
import { OptionSwitch } from "../../ui/React/OptionSwitch";

export const settingsCardSx = (): SystemStyleObject<Theme> => ({
  minWidth: 0,
  maxWidth: "100%",
  backgroundColor: Settings.theme.backgroundsecondary,
  border: `1px solid ${Settings.theme.welllight}`,
  borderRadius: "8px",
  overflow: "hidden",
  boxSizing: "border-box",
});

export const settingsRowSx = (): SystemStyleObject<Theme> => ({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  justifyContent: "space-between",
  columnGap: 2,
  rowGap: 1,
  px: 2,
  py: 1.5,
  minWidth: 0,
  transition: "background-color 120ms ease",
  "&:hover": { backgroundColor: Settings.theme.well },
  "&:focus-within": { backgroundColor: Settings.theme.well },
});

export const settingsInputSx = (): SystemStyleObject<Theme> => ({
  width: "100%",
  maxWidth: "100%",
  minWidth: 0,
  "& .MuiInputBase-root": {
    width: "100%",
    maxWidth: "100%",
    minWidth: 0,
    boxSizing: "border-box",
    backgroundColor: Settings.theme.well,
    color: Settings.theme.primary,
    border: `1px solid ${Settings.theme.welllight}`,
    borderRadius: "6px",
    padding: "2px 8px",
    transition: "border-color 120ms ease, box-shadow 120ms ease",
    "&:hover": { borderColor: Settings.theme.primary },
    "&.Mui-focused": {
      borderColor: Settings.theme.primary,
      boxShadow: `0 0 0 1px ${Settings.theme.primary}`,
    },
    "&::before, &::after": { display: "none" },
  },
  "& .MuiInputBase-input": {
    color: Settings.theme.primary,
    minWidth: 0,
    "&::placeholder": { color: Settings.theme.primarydark, opacity: 1 },
  },
  "& .MuiSelect-icon": {
    color: Settings.theme.primary,
    right: "6px",
  },
  "& .MuiInputAdornment-root": {
    color: Settings.theme.primary,
    flexShrink: 0,
  },
});

export const settingsButtonSx = (color?: string): SystemStyleObject<Theme> => ({
  minWidth: 0,
  color: color ?? Settings.theme.primary,
  backgroundColor: Settings.theme.button,
  border: `1px solid ${color ?? Settings.theme.welllight}`,
  borderRadius: "6px",
  px: 1.5,
  py: 0.75,
  lineHeight: 1.3,
  whiteSpace: "normal",
  transition: "background-color 120ms ease, border-color 120ms ease",
  "&:hover": {
    backgroundColor: Settings.theme.well,
    borderColor: Settings.theme.primary,
  },
  "&:focus-visible": {
    outline: `2px solid ${Settings.theme.primary}`,
    outlineOffset: 2,
  },
});

export const settingsActionWrapperSx = (): SystemStyleObject<Theme> => ({
  display: "flex",
  minWidth: 0,
  width: "100%",
  boxSizing: "border-box",
  "& .MuiButton-root": {
    width: "100%",
    minWidth: 0,
    minHeight: "36px",
    height: "100%",
    justifyContent: "flex-start",
    textAlign: "left",
    px: 1,
    py: 0.75,
    color: Settings.theme.primary,
    backgroundColor: Settings.theme.button,
    border: `1px solid ${Settings.theme.welllight}`,
    borderRadius: "6px",
    whiteSpace: "normal",
    lineHeight: 1.3,
    transition: "background-color 120ms ease, border-color 120ms ease",
    "& .MuiButton-startIcon": {
      mr: 0.75,
      ml: 0,
      color: Settings.theme.primary,
      flexShrink: 0,
    },
    "&:hover": {
      backgroundColor: Settings.theme.well,
      borderColor: Settings.theme.primary,
    },
    "&:focus-visible": {
      outline: `2px solid ${Settings.theme.primary}`,
      outlineOffset: 2,
    },
  },
});

interface SettingsSectionProps {
  title: string;
  children?: React.ReactNode;
}

export function SettingsSection({ title, children }: SettingsSectionProps): React.ReactElement {
  return (
    <Box component="section" sx={settingsCardSx()}>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1,
          px: 2,
          py: 1.25,
          backgroundColor: Settings.theme.backgroundprimary,
          borderBottom: `1px solid ${Settings.theme.well}`,
          minWidth: 0,
        }}
      >
        <Box
          aria-hidden="true"
          sx={{
            width: "3px",
            height: "18px",
            borderRadius: "2px",
            backgroundColor: Settings.theme.primary,
            flexShrink: 0,
          }}
        />
        <Typography
          variant="subtitle1"
          component="h3"
          sx={{ fontWeight: 700, lineHeight: 1.2, overflowWrap: "anywhere" }}
        >
          {title}
        </Typography>
      </Box>
      <Box
        sx={{
          minWidth: 0,
          "& > * + *": { borderTop: `1px solid ${Settings.theme.well}` },
        }}
      >
        {children}
      </Box>
    </Box>
  );
}

interface SettingsRowProps {
  label: React.ReactNode;
  tooltip?: React.ReactNode;
  children?: React.ReactNode;
  controlFlex?: boolean;
  controlMaxWidth?: number | string;
  controlAlign?: "flex-start" | "flex-end" | "center";
}

export function SettingsRow({
  label,
  tooltip,
  children,
  controlFlex = false,
  controlMaxWidth = 560,
  controlAlign,
}: SettingsRowProps): React.ReactElement {
  const hasTooltip = tooltip !== undefined && tooltip !== null && tooltip !== false;
  const labelBody = (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 0.75,
        minWidth: 0,
        maxWidth: "100%",
      }}
    >
      <Typography component="span" sx={{ fontWeight: 500, overflowWrap: "anywhere" }}>
        {label}
      </Typography>
      {hasTooltip && (
        <InfoOutlinedIcon
          aria-hidden="true"
          fontSize="small"
          sx={{ color: Settings.theme.secondary, flexShrink: 0 }}
        />
      )}
    </Box>
  );

  return (
    <Box sx={settingsRowSx()}>
      <Box
        sx={{
          flex: "1 1 220px",
          minWidth: 0,
          maxWidth: "100%",
          display: "flex",
          alignItems: "center",
        }}
      >
        {hasTooltip ? (
          <Tooltip title={<Typography component="div">{tooltip}</Typography>}>
            <Box
              component="span"
              tabIndex={0}
              sx={{
                display: "inline-flex",
                alignItems: "center",
                minWidth: 0,
                maxWidth: "100%",
                cursor: "help",
                borderRadius: "4px",
                "&:focus-visible": {
                  outline: `2px solid ${Settings.theme.primary}`,
                  outlineOffset: 2,
                },
              }}
            >
              {labelBody}
            </Box>
          </Tooltip>
        ) : (
          labelBody
        )}
      </Box>
      {children !== undefined && children !== null && (
        <Box
          sx={{
            flex: controlFlex ? { xs: "1 1 100%", sm: "1 1 240px" } : "0 0 auto",
            width: controlFlex ? { xs: "100%", sm: "auto" } : "auto",
            maxWidth: controlFlex ? { xs: "100%", sm: controlMaxWidth } : "100%",
            minWidth: 0,
            display: "flex",
            alignItems: "center",
            justifyContent:
              controlAlign ?? (controlFlex ? "flex-start" : "flex-end"),
            "& .MuiSlider-root": { width: "100%", maxWidth: "100%" },
            "& .MuiTextField-root": { width: "100%", maxWidth: "100%", minWidth: 0 },
            "& .MuiFormControl-root": { width: "100%", maxWidth: "100%", minWidth: 0 },
          }}
        >
          {children}
        </Box>
      )}
    </Box>
  );
}

interface SettingsSwitchRowProps {
  checked: boolean;
  onChange: (newValue: boolean, error?: string) => void;
  text: string;
  tooltip: React.ReactNode;
  promptOptions?: {
    shouldShowPrompt: (switchNewValue: boolean) => boolean;
    text: string;
  };
}

export function SettingsSwitchRow(props: SettingsSwitchRowProps): React.ReactElement {
  return (
    <Box
      sx={[
        settingsRowSx(),
        {
          py: 1.25,
          "& .MuiFormControlLabel-root": {
            m: 0,
            display: "flex",
            flexDirection: "row-reverse",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
            minWidth: 0,
            gap: 2,
            cursor: "pointer",
          },
          "& .MuiFormControlLabel-label": {
            flex: "1 1 auto",
            minWidth: 0,
            display: "flex",
            alignItems: "center",
          },
          "& .MuiTypography-root": {
            whiteSpace: "normal",
            overflowWrap: "anywhere",
            fontWeight: 500,
          },
          "& .MuiSwitch-root": { flex: "0 0 auto", mr: 0, ml: 0 },
          "& .MuiSwitch-switchBase.Mui-focusVisible": {
            outline: `2px solid ${Settings.theme.primary}`,
            outlineOffset: 1,
            borderRadius: "50%",
          },
        },
      ]}
    >
      <OptionSwitch
        checked={props.checked}
        onChange={props.onChange}
        text={
          <Box
            component="span"
            sx={{ display: "inline-flex", alignItems: "center", gap: 0.75, minWidth: 0 }}
          >
            <span>{props.text}</span>
            <InfoOutlinedIcon
              aria-hidden="true"
              fontSize="small"
              sx={{ color: Settings.theme.secondary, flexShrink: 0 }}
            />
          </Box>
        }
        tooltip={props.tooltip}
        promptOptions={props.promptOptions}
      />
    </Box>
  );
}
