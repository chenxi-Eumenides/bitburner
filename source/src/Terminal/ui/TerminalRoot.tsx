import React, { useState, useEffect, useLayoutEffect, useRef } from "react";
import { Typography } from "@mui/material";
import { Theme } from "@mui/material/styles";
import { makeStyles } from "tss-react/mui";
import _ from "lodash";

import { Output, Link, RawOutput } from "../OutputTypes";
import { Terminal } from "../../Terminal";
import { TerminalInput } from "./TerminalInput";
import { TerminalEvents, TerminalClearEvents, TerminalScrollToBottomEvents } from "../TerminalEvents";
import { BitFlumeModal } from "../../BitNode/ui/BitFlumeModal";
import { CodingContractModal } from "../../ui/React/CodingContractModal";

import { ANSIITypography } from "../../ui/React/ANSIITypography";
import { useRerender } from "../../ui/React/hooks";
import { TerminalActionTimer } from "./TerminalActionTimer";
import { ConnectLink } from "./ConnectLink";

const useStyles = makeStyles()((theme: Theme) => ({
  container: {
    display: "flex",
    flexDirection: "column",
    height: "calc(100vh - 16px)",
  },
  entries: {
    padding: 0,
    overflow: "scroll",
    flex: "0 1 auto",
    margin: "auto 0 0",
  },
  preformatted: {
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    margin: theme.spacing(0),
    width: "100%",
  },
}));

export function TerminalRoot(): React.ReactElement {
  const scrollHook = useRef<HTMLUListElement>(null);
  const stickToBottom = useRef(true);
  const rerender = useRerender();
  const [key, setKey] = useState(0);

  useEffect(() => {
    const debounced = _.debounce(() => rerender(), 25, { maxWait: 50 });
    const unsubscribe = TerminalEvents.subscribe(debounced);
    return () => {
      debounced.cancel();
      unsubscribe();
    };
  }, [rerender]);

  useEffect(() => {
    return TerminalScrollToBottomEvents.subscribe(() => {
      stickToBottom.current = true;
      const hook = scrollHook.current;
      if (hook !== null) {
        hook.scrollTop = hook.scrollHeight;
      }
    });
  }, []);

  useEffect(() => {
    const clear = () => {
      stickToBottom.current = true;
      setKey((key) => key + 1);
    };
    const debounced = _.debounce(() => clear(), 25, { maxWait: 50 });
    const unsubscribe = TerminalClearEvents.subscribe(debounced);
    return () => {
      debounced.cancel();
      unsubscribe();
    };
  }, []);

  // Follow new output only while the user is at the bottom. The parent
  // rerenders on every mirror update, so scroll on layout instead of relying
  // on render-time side effects; scrolling up must keep the user's position.
  useLayoutEffect(() => {
    const hook = scrollHook.current;
    if (hook !== null && stickToBottom.current) {
      hook.scrollTop = hook.scrollHeight;
    }
  });

  function handleScroll(): void {
    const hook = scrollHook.current;
    if (hook === null) return;
    const distanceToBottom = hook.scrollHeight - hook.scrollTop - hook.clientHeight;
    stickToBottom.current = distanceToBottom <= 24;
  }

  const { classes } = useStyles();
  return (
    <div className={classes.container}>
      <ul key={key} id="terminal" className={classes.entries} ref={scrollHook} onScroll={handleScroll}>
        {Terminal.outputHistory.map((item, i) => (
          <li key={i}>
            {item instanceof Output && <ANSIITypography text={item.text} color={item.color} />}
            {item instanceof RawOutput && (
              <Typography component="div" classes={{ root: classes.preformatted }} paragraph={false}>
                {item.raw}
              </Typography>
            )}
            {item instanceof Link && (
              <Typography component="div" classes={{ root: classes.preformatted }}>
                {item.dashes}
                <ConnectLink path={item.path} text={item.text} />
              </Typography>
            )}
          </li>
        ))}

        {Terminal.action !== null && (
          <li>
            <TerminalActionTimer />{" "}
          </li>
        )}
      </ul>
      <TerminalInput />
      <BitFlumeModal />
      <CodingContractModal />
    </div>
  );
}
