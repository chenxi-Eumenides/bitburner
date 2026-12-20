import { Box, Container, Typography } from "@mui/material";
import React, { useEffect, useState } from "react";
import { GameOptionsSidebar } from "./GameOptionsSidebar";
import { GameplayPage } from "./GameplayPage";
import { InterfacePage } from "./InterfacePage";
import { MiscPage } from "./MiscPage";
import { NumericDisplayPage } from "./NumericDisplayOptions";
import { SystemPage } from "./SystemPage";
import { KeyBindingPage } from "./KeyBindingPage";
import { SaveAndMaintenancePage } from "./SaveAndMaintenancePage";
import { EventEmitter } from "../../utils/EventEmitter";
import { Settings } from "../../Settings/Settings";

export type OptionsTabName =
  | "System"
  | "Interface"
  | "Numeric Display"
  | "Gameplay"
  | "Misc"
  | "Key Binding"
  | "Save & Maintenance";

interface IProps {
  tab?: OptionsTabName;
  save: () => void;
  export: () => void;
  forceKill: () => void;
  softReset: () => void;
  reactivateTutorial: () => void;
}

// Store component references, not pre-built elements. Static element objects
// are referentially identical across parent rerenders, so React would skip
// re-rendering the active options page when a mirrored Settings update arrives
// from another client (PROTOCOL.md section 7).
type OptionsPageProps = Pick<IProps, "save" | "export" | "forceKill" | "softReset" | "reactivateTutorial">;

const tabs: Record<OptionsTabName, React.ComponentType<OptionsPageProps>> = {
  System: SystemPage,
  Interface: InterfacePage,
  "Numeric Display": NumericDisplayPage,
  Gameplay: GameplayPage,
  Misc: MiscPage,
  "Key Binding": KeyBindingPage,
  "Save & Maintenance": SaveAndMaintenancePage,
};

export const GameOptionsPageEvents = new EventEmitter<[OptionsTabName]>();

export function GameOptionsRoot(props: IProps): React.ReactElement {
  const [currentTab, setCurrentTab] = useState<OptionsTabName>(props.tab ?? "System");

  useEffect(
    () =>
      GameOptionsPageEvents.subscribe((tab: OptionsTabName) => {
        setCurrentTab(tab);
      }),
    [],
  );

  return (
    <Container
      disableGutters
      maxWidth="lg"
      sx={{ mx: 0, minWidth: 0, width: "100%", maxWidth: "100%" }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1.25,
          mb: 1.5,
          minWidth: 0,
        }}
      >
        <Box
          aria-hidden="true"
          sx={{
            width: "4px",
            height: "26px",
            borderRadius: "2px",
            backgroundColor: Settings.theme.primary,
            flexShrink: 0,
          }}
        />
        <Typography variant="h4" component="h1" sx={{ fontWeight: 700, overflowWrap: "anywhere" }}>
          设置
        </Typography>
      </Box>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "220px minmax(0, 1fr)" },
          gap: { xs: 1.5, lg: 2 },
          alignItems: "start",
          minWidth: 0,
          width: "100%",
          maxWidth: "100%",
        }}
      >
        <GameOptionsSidebar tab={currentTab} setTab={setCurrentTab} />
        <Box sx={{ minWidth: 0, width: "100%", maxWidth: "100%" }}>
          {React.createElement(tabs[currentTab], {
            save: props.save,
            export: props.export,
            forceKill: props.forceKill,
            softReset: props.softReset,
            reactivateTutorial: props.reactivateTutorial,
          })}
        </Box>
      </Box>
    </Container>
  );
}
