import React from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";

import { Settings } from "../Settings/Settings";

interface CollapsibleSectionProps {
  title: string;
  count: number;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}

export function CollapsibleSection({
  title,
  count,
  open,
  onToggle,
  children,
}: CollapsibleSectionProps): React.ReactElement {
  return (
    <Box
      sx={{
        flexShrink: 0,
        minWidth: 0,
        border: `1px solid ${Settings.theme.welllight}`,
        borderRadius: 2,
        backgroundColor: Settings.theme.backgroundsecondary,
        overflow: "hidden",
      }}
    >
      <Box
        component="button"
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1,
          width: "100%",
          minWidth: 0,
          px: 1.5,
          py: 1,
          border: 0,
          backgroundColor: Settings.theme.backgroundsecondary,
          color: Settings.theme.primary,
          cursor: "pointer",
          textAlign: "left",
          fontFamily: "inherit",
          "&:hover": { backgroundColor: Settings.theme.well },
          "&:focus-visible": {
            outline: `1px solid ${Settings.theme.primary}`,
            outlineOffset: "-1px",
          },
        }}
      >
        <ExpandMoreIcon
          fontSize="small"
          sx={{
            color: Settings.theme.secondary,
            transform: open ? "rotate(0deg)" : "rotate(-90deg)",
            transition: "transform 120ms ease",
          }}
        />
        <Typography
          component="span"
          sx={{ flex: 1, minWidth: 0, fontWeight: 700, fontSize: "0.875rem", color: Settings.theme.primary }}
        >
          {title}（{count}）
        </Typography>
      </Box>
      {open && (
        <Box
          sx={{
            borderTop: `1px solid ${Settings.theme.welllight}`,
            px: 1.5,
            py: 1.25,
            backgroundColor: Settings.theme.backgroundsecondary,
          }}
        >
          {children}
        </Box>
      )}
    </Box>
  );
}
