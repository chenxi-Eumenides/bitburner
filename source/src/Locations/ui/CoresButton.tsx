import React from "react";
import Button from "@mui/material/Button";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";

import { Player } from "@player";
import { purchaseHomeCores } from "../../Server/ServerPurchases";

import { Money } from "../../ui/React/Money";
import MathNotation from "../../Documentation/data/MathNotation.json";
import { MathNotationOutput } from "../../Documentation/ui/MathNotationOutput";

interface IProps {
  rerender: () => void;
}

export function CoresButton(props: IProps): React.ReactElement {
  const homeComputer = Player.getHomeComputer();
  const reachMaxCore = Player.bitNodeOptions.restrictHomePCUpgrade || homeComputer.cpuCores >= 8;

  const cost = Player.getUpgradeHomeCoresCost();

  function buy(): void {
    // Do NOT reuse reachMaxCore - it is cached (and possibly stale) at button creation time.
    // The client branch inside purchaseHomeCores also re-validates on the server.
    if (purchaseHomeCores()) {
      props.rerender();
    }
  }

  return (
    <Tooltip title={<MathNotationOutput notation={MathNotation.CoreCost} />}>
      <span>
        <br />
        <Typography>
          <i>“核心可提高服务器上 grow()、weaken() 和 share() 的效果”</i>
        </Typography>
        <br />
        <Button disabled={!Player.canAfford(cost) || reachMaxCore} onClick={buy}>
          升级 'home' 核心数&nbsp;
          {reachMaxCore ? (
            "- 已达上限"
          ) : (
            <>
              ({homeComputer.cpuCores} -&gt; {homeComputer.cpuCores + 1}) -&nbsp;
              <Money money={cost} forPurchase={true} />
            </>
          )}
        </Button>
      </span>
    </Tooltip>
  );
}
