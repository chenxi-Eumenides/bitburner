import type { Page } from "../../ui/Router";

/**
 * Page enum values double as routing/wire identifiers and must stay English.
 * This map only provides the native Simplified Chinese display label.
 */
const PAGE_LABELS: Record<Page, string> = {
  "Recently Killed Scripts": "最近终止的脚本",
  "Recent Errors": "近期错误",
  Augmentations: "强化",
  Bladeburner: "Bladeburner",
  City: "城市",
  Corporation: "企业",
  "Create Program": "创建程序",
  "Dark Net": "暗网",
  Dev: "开发菜单",
  Factions: "派系",
  "File Manager": "文件管理器",
  Gang: "帮派",
  "IPvGO Subnet": "IPvGO 子网",
  Hacknet: "Hacknet 网络",
  Infiltration: "潜入",
  Milestones: "里程碑",
  Grafting: "移植",
  Sleeves: "分身",
  Stats: "属性",
  "Stock Market": "股票市场",
  Terminal: "终端",
  Travel: "旅行",
  Job: "工作",
  Work: "当前工作",
  "Bladeburner Cinematic": "Bladeburner 过场",
  Loading: "加载中",
  "Stanek's Gift": "Stanek 的赠礼",
  Recovery: "恢复",
  "Server Panel": "服务器面板",
  Achievements: "成就",
  "Theme Browser": "主题浏览器",
  "Active Scripts": "运行中的脚本",
  BitVerse: "BitVerse",
  Faction: "派系",
  "Faction Augmentations": "派系强化",
  "Script Editor": "脚本编辑器",
  Location: "地点",
  "Import Save": "导入存档",
  Documentation: "文档",
  Options: "设置",
  "Custom Page": "自定义页面",
  "Loading Screen": "加载界面",
};

export function pageLabel(page: Page): string {
  return PAGE_LABELS[page] ?? page;
}
