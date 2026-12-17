import React from "react";
import Typography from "@mui/material/Typography";

/**
 * Development menu pages mutate arbitrary game state, which is not allowed on
 * the mirror client. Server actions are intentionally not exposed for these
 * debugging tools; the page renders this notice instead of interactive writes.
 */
const SECTION_LABELS: Record<string, string> = {
  AchievementsDev: "成就",
  AugmentationsDev: "强化",
  BladeburnerDev: "Bladeburner",
  CodingContractsDev: "编程合约",
  CompaniesDev: "公司",
  CorporationDev: "企业",
  DarknetDev: "暗网",
  EntropyDev: "熵",
  FactionsDev: "派系",
  GangDev: "帮派",
  GeneralDev: "常规",
  ProgramsDev: "程序",
  ServersDev: "服务器",
  SleevesDev: "分身",
  SourceFilesDev: "源文件",
  StanekDev: "Stanek 的礼物",
  StatsDev: "经验 / 属性",
  StockMarketDev: "股票市场",
  TimeSkipDev: "时间跳跃",
};

export function DevMenuDisabled({ name }: { name: string }): React.ReactElement {
  const label = SECTION_LABELS[name] ?? name;
  return (
    <Typography>
      开发菜单的“{label}”分区在镜像客户端中已禁用。请改用服务端工具，或通过受支持的导入/导出流程修改存档。
    </Typography>
  );
}
