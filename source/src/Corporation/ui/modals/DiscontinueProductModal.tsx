import React from "react";

import { Product } from "../../Product";
import { Modal } from "../../../ui/React/Modal";
import { useDivision } from "../Context";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import { dialogBoxCreate } from "../../../ui/React/DialogBox";
import { IS_CLIENT } from "../../../mirror/bypass";
import { tryAction } from "../../../mirror/actions";

interface IProps {
  open: boolean;
  onClose: () => void;
  product: Product;
  rerender: () => void;
}

// Create a popup that lets the player discontinue a product
export function DiscontinueProductModal(props: IProps): React.ReactElement {
  const division = useDivision();
  function discontinue(): void {
    if (IS_CLIENT) {
      const result = tryAction("corp.discontinueProduct", [division.name, props.product.name]);
      if (!result.ok) {
        dialogBoxCreate(result.error ?? "Failed to discontinue product");
        return;
      }
      props.onClose();
      props.rerender();
      return;
    }
    division.discontinueProduct(props.product.name);
    props.onClose();
    props.rerender();
  }

  return (
    <Modal open={props.open} onClose={props.onClose}>
      <Typography>
        Are you sure you want to do this? Discontinuing a product removes it completely and permanently. You will no
        longer produce this product and all of its existing stock will be removed and left unsold
      </Typography>
      <Button onClick={discontinue}>Discontinue</Button>
    </Modal>
  );
}
