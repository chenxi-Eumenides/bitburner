import React, { useCallback, useEffect, useRef, useState } from "react";
import { BuiOpenEvents } from "./BuiEvents";
import { BuiWindow } from "./BuiWindow";
import { BUI_MAX_PANELS, type BuiArg } from "./protocol";

interface PanelState {
  id: string;
  hostname: string;
  filename: string;
  args: BuiArg[];
  zIndex: number;
}

let panelSeq = 0;

export function BuiManager({ hidden }: { hidden: boolean }): React.ReactElement {
  const [panels, setPanels] = useState<PanelState[]>([]);
  const topZ = useRef(2000);

  useEffect(
    () =>
      BuiOpenEvents.subscribe((payload) => {
        setPanels((current) => {
          if (current.length >= BUI_MAX_PANELS) return current;
          const args = (payload.args ?? []).filter(
            (arg): arg is BuiArg =>
              typeof arg === "string" || typeof arg === "number" || typeof arg === "boolean",
          );
          topZ.current += 1;
          return [
            ...current,
            {
              id: `bui-${++panelSeq}`,
              hostname: payload.hostname,
              filename: payload.filename,
              args,
              zIndex: topZ.current,
            },
          ];
        });
      }),
    [],
  );

  const close = useCallback((id: string) => {
    setPanels((current) => current.filter((panel) => panel.id !== id));
  }, []);

  const focus = useCallback((id: string) => {
    setPanels((current) => {
      const target = current.find((panel) => panel.id === id);
      if (!target || target.zIndex === topZ.current) return current;
      topZ.current += 1;
      return current.map((panel) => (panel.id === id ? { ...panel, zIndex: topZ.current } : panel));
    });
  }, []);

  return (
    <>
      {panels.map((panel, index) => (
        <BuiWindow
          key={panel.id}
          id={panel.id}
          hostname={panel.hostname}
          filename={panel.filename}
          args={panel.args}
          index={index}
          zIndex={panel.zIndex}
          hidden={hidden}
          onClose={() => close(panel.id)}
          onFocus={() => focus(panel.id)}
        />
      ))}
    </>
  );
}
