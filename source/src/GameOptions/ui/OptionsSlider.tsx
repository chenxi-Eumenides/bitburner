import { Slider, Typography } from "@mui/material";
import React, { useEffect, useState } from "react";
import { Settings } from "../../Settings/Settings";
import { SettingsRow } from "./SettingsSection";

interface IProps {
  initialValue: number;
  callback: (event: Event | React.SyntheticEvent, newValue: number | number[]) => void;
  step: number;
  min: number;
  max: number;
  tooltip: React.ReactElement;
  label: string;
  marks?: boolean;
}

export const OptionsSlider = (props: IProps): React.ReactElement => {
  const [value, setValue] = useState(props.initialValue);

  useEffect(() => {
    setValue(props.initialValue);
  }, [props.initialValue]);

  const onChange = (_evt: Event, newValue: number | number[]): void => {
    if (typeof newValue === "number") setValue(newValue);
  };

  return (
    <SettingsRow label={props.label} tooltip={props.tooltip} controlFlex controlMaxWidth="460px">
      <div style={{ display: "flex", alignItems: "center", gap: "12px", width: "100%", minWidth: 0 }}>
        <Slider
          value={value}
          onChange={onChange}
          onChangeCommitted={props.callback}
          step={props.step}
          min={props.min}
          max={props.max}
          valueLabelDisplay="auto"
          marks={props.marks}
          aria-label={props.label}
          sx={{
            flex: "1 1 auto",
            minWidth: 0,
            width: "100%",
            color: Settings.theme.primary,
            "& .MuiSlider-thumb": {
              height: "14px",
              width: "14px",
            },
            "& .MuiSlider-rail": {
              opacity: 1,
              backgroundColor: Settings.theme.welllight,
            },
            "& .MuiSlider-valueLabel": {
              backgroundColor: Settings.theme.well,
              color: Settings.theme.primary,
            },
          }}
        />
        <Typography
          component="span"
          variant="body2"
          sx={{
            minWidth: "4ch",
            textAlign: "right",
            fontVariantNumeric: "tabular-nums",
            flexShrink: 0,
          }}
        >
          {value}
        </Typography>
      </div>
    </SettingsRow>
  );
};
