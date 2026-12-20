import React, { useState, useRef } from "react";
import { Button, Container, Card, TextField, Typography } from "@mui/material";
import type { DarknetResult } from "@nsdefs";
import { DarknetEvents } from "../models/DarknetState";
import { LabyrinthSummary } from "./LabyrinthSummary";
import { getLabyrinthDetails, isLabyrinthServer } from "../effects/labyrinth";
import { ResponseCodeEnum } from "../Enums";
import { sleep } from "../../utils/Utility";
import { tryCommand } from "../../mirror/actions";
import { dnetStyles } from "./dnetStyles";
import type { DarknetServer } from "../../Server/DarknetServer";
import { formatObjectWithColoredKeys } from "./uiUtilities";
import { Settings } from "../../Settings/Settings";

type PublicDarknetFields = {
  passwordLength?: number;
  passwordFormat?: string;
};

function publicDarknetFields(server: DarknetServer): Required<PublicDarknetFields> {
  const fields = server as DarknetServer & PublicDarknetFields;
  return {
    passwordLength: typeof fields.passwordLength === "number" ? fields.passwordLength : 0,
    passwordFormat: typeof fields.passwordFormat === "string" ? fields.passwordFormat : "",
  };
}

export type PasswordPromptProps = {
  server: DarknetServer;
  onClose: () => void;
};

export const PasswordPrompt = ({ server, onClose }: PasswordPromptProps): React.ReactElement => {
  const [inputPassword, setInputPassword] = useState("");
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [lastDarknetResultFromAuth, setLastDarknetResultFromAuth] = useState<DarknetResult | null>(null);
  const { classes } = dnetStyles({});
  const publicFields = publicDarknetFields(server);

  const passwordInput = useRef<HTMLInputElement>(null);
  const isLabServer = isLabyrinthServer(server.hostname);
  const canEnterLabManually = getLabyrinthDetails().manual;
  const disablePasswordInput = (!canEnterLabManually && isLabServer) || server.hasAdminRights;

  if (isLabServer && !canEnterLabManually) {
    return (
      <>
        <div className={classes.inlineFlexBox}>
          <div style={{ width: "50%", marginLeft: "60%" }}>
            <Container disableGutters>
              <div style={{ color: Settings.theme.maplocation }}>
                <pre style={{ whiteSpace: "pre-wrap", margin: 0 }}>
                  <span className={classes.serverDetailsText}>所需魅力：</span> {server.requiredCharismaSkill}
                </pre>
              </div>
            </Container>
          </div>
        </div>
        <br />
        <br />
        <Typography>
          深网的重量压在你的身上。这个地方似乎要挑战你，让你自己打造工具……
        </Typography>
        <br />
        <br />
        <LabyrinthSummary isAuthenticating={isAuthenticating} />
      </>
    );
  }

  async function attemptPassword(passwordAttempted: string): Promise<void> {
    setIsAuthenticating(true);

    const rpc = tryCommand("darknet.authenticate", {
      hostname: server.hostname,
      password: passwordAttempted,
    });
    if (!rpc.ok) {
      setIsAuthenticating(false);
      setLastDarknetResultFromAuth({
        success: false,
        code: ResponseCodeEnum.AuthFailure,
        message: rpc.error ?? "认证失败",
      });
      return;
    }
    const payload = rpc.result as { result: DarknetResult; responseTime?: number } | undefined;
    const authResult: DarknetResult = payload?.result ?? {
      success: false,
      code: ResponseCodeEnum.AuthFailure,
      message: "认证失败",
    };
    const responseTime = typeof payload?.responseTime === "number" ? payload.responseTime : 0;
    if (responseTime > 0) await sleep(responseTime);
    // Cancel if the component unmounted while waiting
    if (passwordInput.current === null) {
      return;
    }

    // Do NOT carelessly move these setters, especially when moving them to after DarknetEvents.emit().
    // DarknetEvents.emit() makes the parent component rerender, so this component may be unmounted. In that case,
    // these calls will set the states of an unmounted component.
    setIsAuthenticating(false);
    setLastDarknetResultFromAuth(authResult);

    if (authResult.success) {
      DarknetEvents.emit();
      onClose();
    } else {
      // This selects the text inside the password input field so that the player can immediately start typing a new
      // guess without needing to clear out the old one.
      // Do NOT move this line below DarknetEvents.emit(). DarknetEvents.emit() may make this component unmounted, so
      // passwordInput.current may become null unexpectedly. Using the optional chaining operator for accessing
      // passwordInput.current is specifically for the case in which somebody mistakenly moves this line.
      passwordInput.current?.querySelector("input")?.select();
      DarknetEvents.emit();
    }
  }

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    if (server.hasAdminRights) {
      onClose();
      return;
    }
    if (!isAuthenticating) {
      attemptPassword(inputPassword).catch((error) => console.error(error));
    }
  };

  let authFeedback;
  if (isAuthenticating) {
    authFeedback = "正在检查密码……";
  } else {
    if (lastDarknetResultFromAuth === null) {
      authFeedback = "（尚无响应）";
    } else {
      authFeedback = formatObjectWithColoredKeys(lastDarknetResultFromAuth, ["success", "message", "code"]);
    }
  }

  return (
    <>
      <div className={classes.inlineFlexBox}>
        <div>
          <form onSubmit={(e) => handleSubmit(e)}>
            <TextField
              ref={passwordInput}
              label="密码"
              type="text"
              value={inputPassword}
              onChange={(e) => setInputPassword(e.target.value)}
              variant="outlined"
              autoComplete="off"
              autoFocus={!server.hasAdminRights}
              disabled={disablePasswordInput}
            />
          </form>
          <br />
          <Button onClick={(e) => handleSubmit(e)} disabled={isAuthenticating}>
            提交密码
          </Button>
          <br />
          <br />
          <br />
          {!isLabServer && (
            <Typography variant="caption" color="secondary">
              通过 <pre style={{ display: "inline" }}>ns.dnet.heartbleed</pre> 抓取的日志：
            </Typography>
          )}
        </div>
        <div style={{ width: "50%" }}>
          <Container disableGutters>
            {isLabServer ? (
              <div style={{ color: Settings.theme.maplocation }}>
                <pre style={{ whiteSpace: "pre-wrap", margin: 0 }}>
                  <span className={classes.serverDetailsText}>提示：</span> {server.staticPasswordHint}
                  <br />
                  <span className={classes.serverDetailsText}>型号：</span> {server.modelId}
                  <br />
                  <span className={classes.serverDetailsText}>所需魅力：</span> {server.requiredCharismaSkill}
                  <br />
                </pre>
              </div>
            ) : (
              <div style={{ color: Settings.theme.maplocation }}>
                <pre style={{ whiteSpace: "pre-wrap", margin: 0 }}>
                  <span className={classes.serverDetailsText}>提示：</span> {server.staticPasswordHint}
                  <br />
                  {!!server.passwordHintData && (
                    <>
                      <span className={classes.serverDetailsText}>数据：</span> {server.passwordHintData}
                      <br />
                    </>
                  )}
                  <span className={classes.serverDetailsText}>长度：</span> {publicFields.passwordLength}
                  <br />
                  <span className={classes.serverDetailsText}>格式：</span> {publicFields.passwordFormat}
                  <br />
                  <span className={classes.serverDetailsText}>型号：</span> {server.modelId}
                  <br />
                </pre>
              </div>
            )}
          </Container>
          <br />
          {!isLabServer && (
            <Card style={{ padding: "8px", minHeight: "60px", marginBottom: "8px" }}>
              <div style={{ color: Settings.theme.maplocation }}>
                {typeof authFeedback !== "string" ? (
                  authFeedback
                ) : (
                  <pre style={{ whiteSpace: "pre-wrap", margin: 0 }}>{authFeedback}</pre>
                )}
              </div>
            </Card>
          )}
        </div>
      </div>
      <br />
      {isLabServer && <LabyrinthSummary isAuthenticating={isAuthenticating} />}
    </>
  );
};
