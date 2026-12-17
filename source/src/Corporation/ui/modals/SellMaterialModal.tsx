import type { Division } from "../../Division";
import type { Material } from "../../Material";
import type { CityName } from "@enums";

import React, { useState } from "react";
import { Button, FormControlLabel, Switch, TextField, Tooltip, Typography } from "@mui/material";
import { Modal } from "../../../ui/React/Modal";
import { dialogBoxCreate } from "../../../ui/React/DialogBox";

import * as actions from "../../Actions";
import { KEY } from "../../../utils/KeyboardEventKey";

import { formatMoney } from "../../../ui/formatNumber";
import { IS_CLIENT } from "../../../mirror/bypass";
import { tryAction } from "../../../mirror/actions";

interface IProps {
  open: boolean;
  onClose: () => void;
  mat: Material;
  div: Division;
  city: CityName;
}

// Create a popup that let the player manage sales of a material
export function SellMaterialModal(props: IProps): React.ReactElement {
  const [amt, setAmt] = useState<string>(String(props.mat.desiredSellAmount));
  const [price, setPrice] = useState<string>(String(props.mat.desiredSellPrice));

  function sellMaterial(): void {
    if (IS_CLIENT) {
      const result = tryAction("corp.sellMaterial", [props.div.name, props.city, props.mat.name, amt, price]);
      if (!result.ok) {
        dialogBoxCreate(result.error ?? "Failed to set material sale");
      }
      props.onClose();
      return;
    }
    try {
      actions.sellMaterial(props.mat, amt, price);
    } catch (error) {
      dialogBoxCreate(String(error));
    }
    props.onClose();
  }

  function setMarketTA(field: "ta1" | "ta2", on: boolean): void {
    if (IS_CLIENT) {
      const action = field === "ta1" ? "corp.setMaterialMarketTA1" : "corp.setMaterialMarketTA2";
      const result = tryAction(action, [props.div.name, props.city, props.mat.name, on]);
      if (!result.ok) {
        dialogBoxCreate(result.error ?? `Failed to update Market-TA for ${props.mat.name}`);
      }
      return;
    }
    if (field === "ta1") props.mat.marketTa1 = on;
    else props.mat.marketTa2 = on;
  }

  function onAmtChange(event: React.ChangeEvent<HTMLInputElement>): void {
    setAmt(event.target.value);
  }

  function onPriceChange(event: React.ChangeEvent<HTMLInputElement>): void {
    setPrice(event.target.value);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>): void {
    if (event.key === KEY.ENTER) sellMaterial();
  }

  return (
    <Modal open={props.open} onClose={props.onClose}>
      <Typography>
        Enter the maximum amount of {props.mat.name} you would like to sell per second, as well as the price at which
        you would like to sell.
        <br />
        <br />
        If the sell amount is set to 0, then the material will not be sold. If the sell price is set to 0, then the
        material will be discarded.
        <br />
        <br />
        Setting the sell amount to 'MAX' will result in you always selling the maximum possible amount of the material.
        <br />
        <br />
        When setting the sell amount, you can use the 'PROD' variable to designate a dynamically changing amount that
        depends on your production. For example, if you set the sell amount to 'PROD-5' then you will always sell 5 less
        of the material than you produce.
        <br />
        <br />
        When setting the sell price, you can use the 'MP' variable to designate a dynamically changing price that
        depends on the market price. For example, if you set the sell price to 'MP+10' then it will always be sold at{" "}
        {formatMoney(10)} above the market price.
      </Typography>
      <br />
      <TextField
        value={amt}
        autoFocus={true}
        type="text"
        placeholder="Sell amount"
        onChange={onAmtChange}
        onKeyDown={onKeyDown}
      />
      <TextField value={price} type="text" placeholder="Sell price" onChange={onPriceChange} onKeyDown={onKeyDown} />
      <Button onClick={sellMaterial} style={{ marginLeft: ".5rem", marginRight: ".5rem" }}>
        Confirm
      </Button>
      {props.div.hasResearch("Market-TA.I") && (
        <FormControlLabel
          style={{ marginRight: "1rem" }}
          control={
            <Switch checked={props.mat.marketTa1} onChange={(event) => setMarketTA("ta1", event.target.checked)} />
          }
          label={
            <Tooltip
              title={
                <Typography>
                  If this is enabled, then this Material will automatically be sold at market price + markup.
                  <br />
                  This overrides player set pricing and gets overridden by an active TA2.
                </Typography>
              }
            >
              <Typography>Market-TA.I</Typography>
            </Tooltip>
          }
        />
      )}
      {props.div.hasResearch("Market-TA.II") && (
        <FormControlLabel
          control={
            <Switch checked={props.mat.marketTa2} onChange={(event) => setMarketTA("ta2", event.target.checked)} />
          }
          label={
            <Tooltip
              title={
                <Typography>
                  If this is enabled, then this Material will automatically be sold at the optimal price such that the
                  amount sold matches the amount specified.
                  <br />
                  This overrides player set pricing and TA1.
                </Typography>
              }
            >
              <Typography>Market-TA.II</Typography>
            </Tooltip>
          }
        />
      )}
    </Modal>
  );
}
