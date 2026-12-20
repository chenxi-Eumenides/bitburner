import React, { useMemo, useState } from "react";
import { Autocomplete, Box, TextField, Typography, type SxProps } from "@mui/material";
import { Settings } from "../../Settings/Settings";
import { searchDocumentation, type DocumentationSearchResult } from "./DocumentationSearch";

const MAX_SUGGESTIONS = 12;
const SEARCH_PLACEHOLDER = "搜索文档和 NS API";
const SEARCH_ARIA_LABEL = "搜索文档和 NS API";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function HighlightedText({ text, terms }: { text: string; terms: string[] }): React.ReactElement {
  const sortedTerms = useMemo(() => [...terms].filter(Boolean).sort((a, b) => b.length - a.length), [terms]);
  if (sortedTerms.length === 0) {
    return <>{text}</>;
  }
  const pattern = new RegExp(`(${sortedTerms.map(escapeRegExp).join("|")})`, "gi");
  const parts = text.split(pattern);
  return (
    <>
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <Box
            key={index}
            component="mark"
            sx={{
              backgroundColor: "transparent",
              color: Settings.theme.primarylight,
              fontWeight: 700,
              textDecoration: "underline",
              textDecorationColor: Settings.theme.primarylight,
            }}
          >
            {part}
          </Box>
        ) : (
          <React.Fragment key={index}>{part}</React.Fragment>
        ),
      )}
    </>
  );
}

type DocumentationAutocompleteProps = {
  sx?: SxProps;
  /**
   * "path" is "basic/reputation.md" for docs or "nsDoc/filename.md" for NS API pages.
   */
  onChange: (path: string, external: boolean) => void;
  width?: number;
};

function isExternalEvent(event: React.SyntheticEvent): boolean {
  const ctrlKey = "ctrlKey" in event && (event as React.MouseEvent | React.KeyboardEvent).ctrlKey;
  const metaKey = "metaKey" in event && (event as React.MouseEvent | React.KeyboardEvent).metaKey;
  return ctrlKey || metaKey;
}

export function DocumentationAutocomplete({ sx, onChange, width }: DocumentationAutocompleteProps) {
  const [searchValue, setSearchValue] = useState("");
  const results = useMemo(() => searchDocumentation(searchValue, MAX_SUGGESTIONS), [searchValue]);
  const highlightTerms = useMemo(() => searchValue.trim().split(/\s+/).filter(Boolean), [searchValue]);

  const inputWidthSx: SxProps =
    width !== undefined ? { width: `${width}px`, maxWidth: "100%", minWidth: 0 } : { width: "100%", minWidth: 0 };

  return (
    <Autocomplete<DocumentationSearchResult, false, true, true>
      autoHighlight
      freeSolo
      disableClearable
      clearOnBlur={false}
      // Keep value static so onChange is called every time an option is chosen (see the old AutoCompleteSearchBox
      // implementation).
      value=""
      sx={sx}
      options={results}
      inputValue={searchValue}
      getOptionLabel={(option) => (typeof option === "string" ? option : option.path)}
      isOptionEqualToValue={(option, value) =>
        typeof value === "string" ? option.path === value : option.path === value.path
      }
      filterOptions={(options) => options}
      noOptionsText="没有找到匹配的页面"
      onInputChange={(_, value, reason) => {
        if (reason === "input") {
          setSearchValue(value);
        }
      }}
      onChange={(event, selection, reason) => {
        if (reason !== "selectOption" && reason !== "createOption") {
          return;
        }
        let selected: DocumentationSearchResult | undefined;
        if (typeof selection === "string") {
          // Enter/freeSolo: prefer a result whose path exactly matches the input, otherwise use the first result.
          const normalized = selection.trim().toLowerCase();
          selected =
            results.find((option) => {
              const path = option.path.toLowerCase();
              return path === normalized || `en/${path}` === normalized;
            }) ?? results[0];
        } else if (selection) {
          selected = selection;
        }
        if (!selected) {
          return;
        }
        onChange(selected.path, isExternalEvent(event));
      }}
      renderOption={(props, option) => {
        // MUI's renderOption props type includes `key: any`, so it needs a cast. `key` is not a real component prop.
        // eslint-disable-next-line react/prop-types
        const { key, ...optionProps } = props as React.HTMLAttributes<HTMLLIElement> & { key: React.Key };
        return (
          <Box
            component="li"
            key={key}
            {...optionProps}
            sx={{
              display: "flex",
              flexDirection: "column",
              alignItems: "stretch",
              gap: "2px",
              width: "100%",
              minWidth: 0,
              padding: "8px 12px !important",
              boxSizing: "border-box",
              color: Settings.theme.primary,
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
              <Typography
                component="span"
                variant="body2"
                sx={{
                  color: Settings.theme.primary,
                  fontWeight: 600,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  minWidth: 0,
                }}
              >
                <HighlightedText text={option.title} terms={highlightTerms} />
              </Typography>
              <Box
                component="span"
                sx={{
                  flexShrink: 0,
                  padding: "1px 6px",
                  border: `1px solid ${Settings.theme.welllight}`,
                  backgroundColor: Settings.theme.well,
                  color: option.kind === "nsApi" ? Settings.theme.info : Settings.theme.primary,
                  fontSize: "0.7rem",
                  lineHeight: 1.4,
                  whiteSpace: "nowrap",
                }}
              >
                {option.kind === "nsApi" ? "NS API" : "文档"}
              </Box>
              <Typography
                component="span"
                variant="caption"
                sx={{
                  marginLeft: "auto",
                  color: Settings.theme.primary,
                  opacity: 0.65,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  minWidth: 0,
                  flexShrink: 1,
                  textAlign: "right",
                }}
              >
                {option.path}
              </Typography>
            </Box>
            {option.snippet && (
              <Typography
                component="div"
                variant="caption"
                sx={{
                  color: Settings.theme.primary,
                  opacity: 0.85,
                  overflow: "hidden",
                  display: "-webkit-box",
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: "vertical",
                  lineHeight: 1.5,
                }}
              >
                <HighlightedText text={option.snippet} terms={highlightTerms} />
              </Typography>
            )}
          </Box>
        );
      }}
      renderInput={(params) => (
        <TextField
          {...params}
          placeholder={SEARCH_PLACEHOLDER}
          inputProps={{ ...params.inputProps, "aria-label": SEARCH_ARIA_LABEL }}
          sx={inputWidthSx}
        />
      )}
      componentsProps={{
        paper: {
          sx: {
            backgroundColor: Settings.theme.backgroundsecondary,
            color: Settings.theme.primary,
            border: `1px solid ${Settings.theme.welllight}`,
            "& .MuiAutocomplete-option": {
              color: Settings.theme.primary,
              backgroundColor: Settings.theme.backgroundsecondary,
              borderBottom: `1px solid ${Settings.theme.well}`,
              alignItems: "flex-start",
            },
            "& .MuiAutocomplete-option[aria-selected='true']": {
              backgroundColor: Settings.theme.button,
            },
            "& .MuiAutocomplete-option.Mui-focused, & .MuiAutocomplete-option:hover": {
              backgroundColor: Settings.theme.well,
            },
            "& .MuiAutocomplete-noOptions": {
              color: Settings.theme.primary,
              opacity: 0.75,
            },
          },
        },
      }}
    />
  );
}
