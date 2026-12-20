import { Box, List, ListItemButton, Typography } from "@mui/material";
import { default as React } from "react";
import { Settings } from "../../Settings/Settings";
import { OptionsTabName } from "./GameOptionsRoot";
import { settingsCardSx } from "./SettingsSection";

interface IProps {
  tab: OptionsTabName;
  setTab: (tab: OptionsTabName) => void;
}

interface ITabProps {
  sideBarProps: IProps;
  tabName: OptionsTabName;
}

const TAB_LABELS: Record<OptionsTabName, string> = {
  System: "系统",
  Gameplay: "游戏玩法",
  Interface: "界面",
  "Numeric Display": "数字显示",
  Misc: "杂项",
  "Key Binding": "按键绑定",
  "Save & Maintenance": "存档与维护",
};

const SideBarTab = (props: ITabProps): React.ReactElement => {
  const selected = props.sideBarProps.tab === props.tabName;
  return (
    <ListItemButton
      selected={selected}
      aria-current={selected ? "page" : undefined}
      onClick={() => props.sideBarProps.setTab(props.tabName)}
      sx={{
        position: "relative",
        width: "100%",
        minWidth: 0,
        px: 1.25,
        py: 0.85,
        borderRadius: "6px",
        border: "1px solid transparent",
        color: Settings.theme.primary,
        transition: "background-color 120ms ease, border-color 120ms ease",
        "&:hover": {
          backgroundColor: Settings.theme.well,
          borderColor: Settings.theme.welllight,
        },
        "&.Mui-selected": {
          backgroundColor: Settings.theme.button,
          borderColor: Settings.theme.primary,
        },
        "&.Mui-selected:hover": {
          backgroundColor: Settings.theme.button,
        },
        "&.Mui-selected::before": {
          content: '""',
          position: "absolute",
          left: "3px",
          top: "22%",
          bottom: "22%",
          width: "3px",
          borderRadius: "2px",
          backgroundColor: Settings.theme.primary,
        },
        "&:focus-visible": {
          outline: `2px solid ${Settings.theme.primary}`,
          outlineOffset: 2,
        },
      }}
    >
      <Typography
        component="span"
        sx={{ fontWeight: selected ? 700 : 500, whiteSpace: "normal", overflowWrap: "anywhere" }}
      >
        {TAB_LABELS[props.tabName]}
      </Typography>
    </ListItemButton>
  );
};

export const GameOptionsSidebar = (props: IProps): React.ReactElement => {
  return (
    <Box
      component="nav"
      aria-label="设置分类"
      sx={[settingsCardSx(), { p: 0.75, width: "100%" }]}
    >
      <List
        disablePadding
        sx={{
          display: "flex",
          flexDirection: "column",
          gap: 0.75,
          minWidth: 0,
        }}
      >
        <SideBarTab sideBarProps={props} tabName="System" />
        <SideBarTab sideBarProps={props} tabName="Gameplay" />
        <SideBarTab sideBarProps={props} tabName="Interface" />
        <SideBarTab sideBarProps={props} tabName="Numeric Display" />
        <SideBarTab sideBarProps={props} tabName="Misc" />
        <SideBarTab sideBarProps={props} tabName="Key Binding" />
        <SideBarTab sideBarProps={props} tabName="Save & Maintenance" />
      </List>
    </Box>
  );
};
