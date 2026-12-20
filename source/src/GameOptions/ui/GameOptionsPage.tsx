import { Box, Typography } from "@mui/material";
import React from "react";

interface IProps {
  children: React.ReactNode;
  // Localized display title of the tab. Tab identifiers (OptionsTabName) are kept untranslated.
  title: string;
}

export const GameOptionsPage = (props: IProps): React.ReactElement => {
  return (
    <Box
      component="section"
      sx={{
        minWidth: 0,
        width: "100%",
        maxWidth: "100%",
        display: "flex",
        flexDirection: "column",
        gap: 1.5,
      }}
    >
      <Typography
        variant="h5"
        component="h2"
        sx={{ fontWeight: 700, lineHeight: 1.3, overflowWrap: "anywhere" }}
      >
        {props.title}
      </Typography>
      {props.children}
    </Box>
  );
};
