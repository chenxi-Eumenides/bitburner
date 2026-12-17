import React, { useState, useEffect } from "react";
import CircularProgress from "@mui/material/CircularProgress";
import Typography from "@mui/material/Typography";
import Grid from "@mui/material/Grid";

import { GameRoot } from "./GameRoot";

import { CONSTANTS } from "../Constants";
import { commitHash } from "../utils/helpers/commitHash";
import { ensureMirrorConnection, subscribeConnection, type MirrorStatus } from "../mirror/client";

const statusTexts: Record<MirrorStatus, string> = {
  connecting: "正在连接游戏服务器……",
  connected: "正在同步游戏状态……",
  reconnecting: "连接已断开，正在重新连接……",
  error: "连接失败，正在重试……",
};

export function LoadingScreen(): React.ReactElement {
  const [show, setShow] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [connection, setConnection] = useState<MirrorStatus>("connecting");
  const [errorText, setErrorText] = useState<string | null>(null);

  const version = `v${CONSTANTS.VersionString} (${commitHash()})`;
  if (process.env.NODE_ENV === "development") {
    document.title = `[dev] Bitburner ${version}`;
  } else {
    document.title = `Bitburner ${version}`;
  }

  document.body.style.fontVariantLigatures = "none";

  useEffect(() => {
    const id = setTimeout(() => {
      if (!loaded) setShow(true);
    }, 2000);
    return () => clearTimeout(id);
  });

  useEffect(() => subscribeConnection(setConnection), []);

  useEffect(() => {
    let cancelled = false;
    /**
     * Mirror client startup: connect to the server, receive the first full
     * snapshot and hydrate the original game globals. No IndexedDB, no local
     * engine, no Netscript — the server owns all of that (PROTOCOL.md section 7).
     */
    ensureMirrorConnection()
      .then(() => {
        if (!cancelled) setLoaded(true);
      })
      .catch((error) => {
        console.error(error);
        if (!cancelled) setErrorText(String(error));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (loaded) return <GameRoot />;

  return (
    <Grid container direction="column" justifyContent="center" alignItems="center" style={{ minHeight: "100vh" }}>
      <Grid item>
        <CircularProgress size={150} color="primary" />
      </Grid>
      <Grid item>
        <Typography variant="h3">Bitburner 加载中 {version}</Typography>
      </Grid>
      <Grid item>
        <Typography>{errorText ?? statusTexts[connection]}</Typography>
      </Grid>
      {show && (
        <Grid item>
          <Typography>
            如果无法建立连接，请检查游戏服务器是否正在运行。
            <br />
            页面将持续重试，连接成功后会自动同步最新的游戏状态。
          </Typography>
        </Grid>
      )}
    </Grid>
  );
}
