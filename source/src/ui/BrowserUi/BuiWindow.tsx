import React, { useCallback, useEffect, useRef, useState } from "react";
import Draggable, { type DraggableData, type DraggableEvent } from "react-draggable";
import { ResizableBox, type ResizeCallbackData } from "react-resizable";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import IconButton from "@mui/material/IconButton";
import CloseIcon from "@mui/icons-material/Close";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import ArrowForwardIosIcon from "@mui/icons-material/ArrowForwardIos";
import FullscreenIcon from "@mui/icons-material/Fullscreen";
import FullscreenExitIcon from "@mui/icons-material/FullscreenExit";

import { Settings } from "../../Settings/Settings";
import { GameCycleEvents } from "../../GameCycleEvents";
import { useRerender } from "../React/hooks";
import { sendCommand } from "../../mirror/client";
import {
  BUI_FILE_FETCH_PATH,
  BUI_IFRAME_MAX_MESSAGE_BYTES,
  BUI_MAX_PANELS,
  BUI_RNS_RATE_LIMIT_PER_SECOND,
  BUI_RNS_ALLOWED_PATHS,
  isAllowedBuiRnsPath,
  type BuiArg,
} from "./protocol";
import { BUI_IFRAME_BOOTSTRAP, BUI_IFRAME_CSP } from "./iframeBootstrap";

const HEADER_HEIGHT = 38;
const DEFAULT_WIDTH = 680;
const DEFAULT_HEIGHT = 580;
const MIN_WIDTH = 300;
const MIN_HEIGHT = 180;

const BUI_SRCDOC =
  "<!doctype html><html><head><meta charset=\"utf-8\">" +
  `<meta http-equiv="Content-Security-Policy" content="${BUI_IFRAME_CSP}">` +
  "<style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:auto;background:transparent;font-family:sans-serif;}</style>" +
  "</head><body>" +
  `<script>${BUI_IFRAME_BOOTSTRAP}</script>` +
  "</body></html>";

export interface BuiWindowProps {
  id: string;
  hostname: string;
  filename: string;
  args: BuiArg[];
  index: number;
  zIndex: number;
  hidden: boolean;
  onClose: () => void;
  onFocus: () => void;
}

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function themeSnapshot(): Record<string, string> {
  const theme = Settings.theme as unknown as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(theme)) {
    if (typeof value === "string") out[key] = value;
  }
  return out;
}

function initialRect(index: number): Rect {
  const x = Math.max(8, Math.min(96 + (index % 6) * 28, Math.max(8, window.innerWidth - DEFAULT_WIDTH - 8)));
  const y = Math.max(8, Math.min(56 + (index % 5) * 24, Math.max(8, window.innerHeight - DEFAULT_HEIGHT - 8)));
  return { x, y, width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function BuiWindow(props: BuiWindowProps): React.ReactElement {
  const { hostname, filename, args, hidden, onClose, onFocus } = props;
  const rerender = useRerender();
  const [source, setSource] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [title, setTitle] = useState(filename);
  const [minimized, setMinimized] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [rect, setRect] = useState<Rect>(() => initialRect(props.index));
  const restoreRectRef = useRef<Rect | null>(null);
  const nodeRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const portRef = useRef<MessagePort | null>(null);
  const closedRef = useRef(false);
  const sourceRef = useRef<string | null>(null);
  const argsRef = useRef(args);
  const themeRef = useRef<Record<string, string>>(themeSnapshot());
  const lastThemeSignatureRef = useRef(JSON.stringify(themeRef.current));

  sourceRef.current = source;
  argsRef.current = args;

  // Fetch the .bui file content through the public read-only file API.
  useEffect(() => {
    let cancelled = false;
    setSource(null);
    setLoadError(null);
    const query = new URLSearchParams({ hostname, filename });
    fetch(`${BUI_FILE_FETCH_PATH}?${query.toString()}`)
      .then(async (response) => {
        let body: { ok?: boolean; error?: string; result?: { content?: unknown } };
        try {
          body = (await response.json()) as typeof body;
        } catch {
          throw new Error(`无法读取 UI 脚本（HTTP ${response.status}）`);
        }
        if (!body?.ok) throw new Error(body?.error ?? `无法读取 UI 脚本 ${filename}`);
        if (typeof body.result?.content !== "string") throw new Error(`UI 脚本内容无效：${filename}`);
        if (!cancelled) setSource(body.result.content);
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(errorMessage(error));
      });
    return () => {
      cancelled = true;
    };
  }, [hostname, filename]);

  // Keep the iframe document alive while hidden/minimized; only close/unmount
  // terminates the script.
  useEffect(() => {
    closedRef.current = false;
    const onWindowMessage = (event: MessageEvent) => {
      const frame = iframeRef.current;
      if (!frame || event.source !== frame.contentWindow) return;
      const msg = event.data as { type?: unknown } | null;
      if (!msg || msg.type !== "bui:ready") return;
      if (portRef.current) return;
      const channel = new MessageChannel();
      const port = channel.port1;
      portRef.current = port;
      const rateTimestamps: number[] = [];
      const postResult = (id: unknown, ok: boolean, payload: Record<string, unknown>) => {
        if (portRef.current !== port) return;
        try {
          port.postMessage({ type: "rpcResult", id, ok, ...payload });
        } catch {
          // The iframe may have been detached while replying.
        }
      };
      const callServer = async (
        path: string[],
        callArgs: unknown[],
      ): Promise<{ value: unknown; logs: string[] }> => {
        const response = await sendCommand("bui.rns", { hostname, filename, path, args: callArgs });
        if (!response.ok) throw new Error(response.error ?? "rns 调用失败");
        const result = response.result as { value?: unknown; logs?: unknown } | null | undefined;
        const logs = Array.isArray(result?.logs) ? result.logs.map((line) => String(line)) : [];
        return { value: result?.value, logs };
      };
      const pollNextWrite = async (portNumber: unknown): Promise<{ value: undefined; logs: string[] }> => {
        while (!closedRef.current && portRef.current === port) {
          const state = await callServer(["port", "isEmpty"], [portNumber]);
          if (state.value === false) return { value: undefined, logs: state.logs };
          await new Promise<void>((resolve) => setTimeout(resolve, 120));
        }
        throw new Error("窗口已关闭");
      };

      const runRpc = async (msg: { id?: unknown; path?: unknown; args?: unknown }) => {
        const id = msg.id;
        if (typeof id !== "number" || !Array.isArray(msg.path) || !msg.path.every((part) => typeof part === "string")) {
          postResult(id, false, { error: "无效的 rns 调用" });
          return;
        }
        const path = msg.path;
        const callArgs = Array.isArray(msg.args) ? msg.args : [];
        if (!isAllowedBuiRnsPath(path)) {
          postResult(id, false, { error: `rns.${path.join(".")} 不可用于浏览器 UI 脚本` });
          return;
        }
        let size: number;
        try {
          size = JSON.stringify({ path, args: callArgs }).length;
        } catch {
          postResult(id, false, { error: "rns 参数必须可序列化为 JSON" });
          return;
        }
        if (size > BUI_IFRAME_MAX_MESSAGE_BYTES) {
          postResult(id, false, { error: "rns 请求过大" });
          return;
        }
        const now = Date.now();
        while (rateTimestamps.length > 0 && now - rateTimestamps[0] > 1000) rateTimestamps.shift();
        if (rateTimestamps.length >= BUI_RNS_RATE_LIMIT_PER_SECOND) {
          postResult(id, false, { error: "rns 调用过于频繁，请降低刷新频率" });
          return;
        }
        rateTimestamps.push(now);
        try {
          const result = path.length === 2 && path[0] === "port" && path[1] === "nextWrite"
            ? await pollNextWrite(callArgs[0])
            : await callServer(path, callArgs);
          postResult(id, true, { value: result.value, logs: result.logs });
        } catch (error) {
          postResult(id, false, { error: errorMessage(error) });
        }
      };

      port.onmessage = (portEvent: MessageEvent) => {
        const msg = portEvent.data as { type?: unknown; id?: unknown; path?: unknown; args?: unknown; title?: unknown };
        if (!msg || typeof msg !== "object") return;
        if (msg.type === "rpc") {
          runRpc(msg).catch((error: unknown) => {
            if (typeof msg.id === "number") postResult(msg.id, false, { error: errorMessage(error) });
          });
        } else if (msg.type === "setTitle" && typeof msg.title === "string") {
          setTitle(msg.title.slice(0, 200));
        }
      };
      port.start?.();
      const theme = themeRef.current;
      const target = frame.contentWindow;
      target?.postMessage(
        {
          type: "bui:init",
          code: sourceRef.current ?? "",
          hostname,
          filename,
          args: argsRef.current,
          theme,
          allowed: Array.from(BUI_RNS_ALLOWED_PATHS),
        },
        "*",
        [channel.port2],
      );
      lastThemeSignatureRef.current = JSON.stringify(theme);
    };
    window.addEventListener("message", onWindowMessage);
    return () => {
      closedRef.current = true;
      window.removeEventListener("message", onWindowMessage);
      if (portRef.current) {
        try {
          portRef.current.close();
        } catch {
          // ignore
        }
        portRef.current = null;
      }
    };
  }, [hostname, filename, source]);

  // Mirror updates: notify iframe scripts (for `rns.onUpdate`) and refresh theme.
  useEffect(() => {
    const unsubscribe = GameCycleEvents.subscribe(() => {
      const port = portRef.current;
      if (!port) return;
      try {
        port.postMessage({ type: "update" });
      } catch {
        // ignore detached port
      }
      const theme = themeSnapshot();
      const signature = JSON.stringify(theme);
      if (signature !== lastThemeSignatureRef.current) {
        themeRef.current = theme;
        lastThemeSignatureRef.current = signature;
        try {
          port.postMessage({ type: "theme", theme });
        } catch {
          // ignore
        }
      }
      rerender();
    });
    return unsubscribe;
  }, [rerender]);

  // Keep an iframe's script context alive across maximize/restore; window
  // resize events only update the measured geometry.
  useEffect(() => {
    if (!maximized) return;
    const onResize = () => {
      setRect({
        x: 8,
        y: 8,
        width: Math.max(MIN_WIDTH, window.innerWidth - 16),
        height: Math.max(MIN_HEIGHT, window.innerHeight - 16),
      });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [maximized]);

  const toggleMinimize = useCallback(() => {
    setMinimized((value) => !value);
  }, []);

  const toggleMaximize = useCallback(() => {
    if (maximized) {
      if (restoreRectRef.current) setRect(restoreRectRef.current);
      setMaximized(false);
      return;
    }
    restoreRectRef.current = rect;
    setMinimized(false);
    setRect({
      x: 8,
      y: 8,
      width: Math.max(MIN_WIDTH, window.innerWidth - 16),
      height: Math.max(MIN_HEIGHT, window.innerHeight - 16),
    });
    setMaximized(true);
  }, [maximized, rect]);

  const onDrag = (_event: DraggableEvent, data: DraggableData) => {
    if (maximized) return;
    setRect((current) => ({ ...current, x: data.x, y: data.y }));
  };
  const onDragStop = (_event: DraggableEvent, data: DraggableData) => {
    if (maximized) return;
    const maxX = Math.max(0, window.innerWidth - 80);
    const maxY = Math.max(0, window.innerHeight - HEADER_HEIGHT);
    setRect((current) => ({
      ...current,
      x: Math.min(Math.max(-current.width + 80, data.x), maxX),
      y: Math.min(Math.max(0, data.y), maxY),
    }));
  };
  const onResize = (_event: React.SyntheticEvent, data: ResizeCallbackData) => {
    if (minimized || maximized) return;
    setRect((current) => ({ ...current, width: data.size.width, height: data.size.height }));
  };

  const border = Settings.theme.welllight;
  const buttonSx = {
    borderRadius: 0,
    height: "100%",
    padding: "0 5px",
    color: Settings.theme.primary,
    borderLeft: `1px solid ${border}`,
  } as const;
  const maxWidth = Math.max(MIN_WIDTH, window.innerWidth - 16);
  const maxHeight = Math.max(MIN_HEIGHT, window.innerHeight - 16);

  return (
    <Draggable
      nodeRef={nodeRef}
      handle=".bui-window-drag-handle"
      cancel=".bui-window-controls"
      position={{ x: rect.x, y: rect.y }}
      onDrag={onDrag}
      onStop={onDragStop}
      disabled={maximized}
    >
      <div
        ref={nodeRef}
        style={{
          position: "fixed",
          left: 0,
          top: 0,
          zIndex: props.zIndex,
          display: hidden ? "none" : "block",
        }}
      >
        <ResizableBox
          width={rect.width}
          height={minimized ? HEADER_HEIGHT : rect.height}
          minConstraints={[MIN_WIDTH, minimized ? HEADER_HEIGHT : MIN_HEIGHT]}
          maxConstraints={[maxWidth, maxHeight]}
          onResize={onResize}
          handle={
            <span
              className="bui-window-resize-handle"
              style={{
                position: "absolute",
                right: "-10px",
                bottom: "-16px",
                cursor: "nw-resize",
                zIndex: 1,
                display: maximized || minimized ? "none" : "inline-block",
              }}
            >
              <ArrowForwardIosIcon color="primary" style={{ transform: "rotate(45deg)", fontSize: "1.75rem" }} />
            </span>
          }
        >
          <Paper
            elevation={6}
            onMouseDown={onFocus}
            sx={{
              display: "flex",
              flexDirection: "column",
              height: "100%",
              overflow: "hidden",
              border: `1px solid ${border}`,
              borderRadius: "4px",
              background: Settings.theme.backgroundprimary,
              color: Settings.theme.primary,
            }}
          >
            <Box
              className="bui-window-drag-handle"
              sx={{
                display: "flex",
                alignItems: "center",
                height: `${HEADER_HEIGHT}px`,
                flexShrink: 0,
                cursor: maximized ? "default" : "grab",
                userSelect: "none",
                background: Settings.theme.well,
                borderBottom: minimized ? "none" : `1px solid ${border}`,
              }}
            >
              <Typography
                variant="subtitle2"
                title={title}
                sx={{
                  margin: "0 10px",
                  flex: 1,
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  fontWeight: 700,
                }}
              >
                {title}
              </Typography>
              <span
                className="bui-window-controls"
                style={{ display: "flex", alignItems: "stretch", height: "100%", flexShrink: 0 }}
              >
                <IconButton
                  size="small"
                  title={minimized ? "展开" : "最小化"}
                  onClick={toggleMinimize}
                  sx={buttonSx}
                >
                  {minimized ? <ExpandMoreIcon fontSize="small" /> : <ExpandLessIcon fontSize="small" />}
                </IconButton>
                <IconButton
                  size="small"
                  title={maximized ? "还原" : "最大化"}
                  onClick={toggleMaximize}
                  sx={buttonSx}
                >
                  {maximized ? <FullscreenExitIcon fontSize="small" /> : <FullscreenIcon fontSize="small" />}
                </IconButton>
                <IconButton size="small" title="关闭" onClick={onClose} sx={buttonSx}>
                  <CloseIcon fontSize="small" />
                </IconButton>
              </span>
            </Box>
            <Box
              sx={{
                flex: 1,
                minHeight: 0,
                position: "relative",
                display: minimized ? "none" : "flex",
                alignItems: "center",
                justifyContent: "center",
                overflow: "auto",
                background: Settings.theme.backgroundprimary,
              }}
            >
              {loadError ? (
                <Typography color="error" sx={{ p: 2, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                  {loadError}
                </Typography>
              ) : source === null ? (
                <Typography sx={{ p: 2, color: Settings.theme.secondary }}>正在加载 UI 脚本…</Typography>
              ) : (
                <iframe
                  ref={iframeRef}
                  title={title}
                  sandbox="allow-scripts"
                  referrerPolicy="no-referrer"
                  srcDoc={BUI_SRCDOC}
                  onFocus={onFocus}
                  style={{ width: "100%", height: "100%", border: 0, display: "block", background: "transparent" }}
                />
              )}
            </Box>
          </Paper>
        </ResizableBox>
      </div>
    </Draggable>
  );
}

/** Keep the rate-limit constants referenced for future tuning/documentation. */
export const BUI_WINDOW_LIMITS = { maxPanels: BUI_MAX_PANELS };
