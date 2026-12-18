// 必须先导入终端入口：直接加载 Terminal/Terminal 会触发循环依赖，导致入口在模块加载途中被实例化
import { Terminal } from "../../../src/Terminal";
import { Output } from "../../../src/Terminal/OutputTypes";
import { help } from "../../../src/Terminal/commands/help";
import { getTabCompletionPossibilities } from "../../../src/Terminal/getTabCompletionPossibilities";
import { TerminalCommands } from "../../../src/Terminal/Terminal";
import { prestigeAllServers } from "../../../src/Server/AllServers";
import { Programs } from "../../../src/Programs/Programs";
import { knowAboutBitverse } from "../../../src/BitNode/BitNodeUtils";
import { CompletedProgramName } from "@enums";
import { Player } from "@player";
import {
  HelpTexts,
  findHelpTopic,
  getHelpOverview,
  helpOverviewCommands,
  visibleHelpTopics,
} from "../../../src/Terminal/HelpText";

/** 有意不出现在 help 里的命令：apr1 是彩蛋，mkdir 没有实际作用，changelog 是更新日志 */
const hiddenCommands = ["apr1", "changelog", "mkdir"];

/** 可以在“创建程序”页面编写的程序。其余程序（如 fl1ght.exe）通过别的途径获得，不进帮助 */
const creatablePrograms = Object.values(Programs)
  .filter((program) => program.create !== null)
  .map((program) => program.name);

/** 概览每行允许的最大显示宽度，超出后在较窄的窗口里会折行 */
const maxLineColumns = 70;

/** 终端按等宽字体显示，一个中文字符占两列 */
function displayColumns(text: string): number {
  return Array.from(text).reduce((width, char) => width + ((char.codePointAt(0) ?? 0) > 0x2e7f ? 2 : 1), 0);
}

/** 用给定的参数执行 help，返回它打印出来的文本 */
function runHelpAndCollect(args: string[]): string[] {
  Terminal.clear();
  help(args);
  // clear() 之后的第一行是版本号，不属于 help 的输出
  return Terminal.outputHistory.slice(1).map((item) => (item instanceof Output ? item.text : ""));
}

describe("terminal help overview", () => {
  const listed = helpOverviewCommands();

  it("is printed line by line by help", () => {
    expect(runHelpAndCollect([])).toEqual(getHelpOverview());
  });

  it("lists every command and creatable program except the hidden ones, without duplicates", () => {
    const commands = Object.keys(TerminalCommands).filter((command) => !hiddenCommands.includes(command));
    expect([...listed].sort()).toEqual([...commands, ...creatablePrograms].sort());
    expect(new Set(listed).size).toBe(listed.length);
  });

  it("gives every listed name a help topic and none to the hidden ones", () => {
    expect(new Set(Object.keys(HelpTexts))).toEqual(new Set(listed));
  });

  it("prints lines narrow enough to avoid wrapping", () => {
    for (const line of getHelpOverview()) {
      expect(displayColumns(line)).toBeLessThanOrEqual(maxLineColumns);
    }
  });
});

describe("help topics for programs", () => {
  it("are found regardless of case, like running programs", () => {
    expect(runHelpAndCollect(["nuke.exe"])).toEqual(HelpTexts["NUKE.exe"]);
    expect(runHelpAndCollect(["brutessh.exe"])).toEqual(HelpTexts["BruteSSH.exe"]);
  });
});

describe("help for b1t_flum3.exe", () => {
  const name = CompletedProgramName.bitFlume;
  // 拥有任意一个 Source 文件即视为已知晓 BitNode
  const ownedSourceFile = 1;

  beforeEach(() => {
    prestigeAllServers();
    Player.init();
  });

  afterEach(() => {
    Player.sourceFiles.delete(ownedSourceFile);
  });

  it("stays hidden until the player knows about the BitVerse, as on the create-program page", async () => {
    expect(knowAboutBitverse()).toBe(false);
    expect(getHelpOverview().join("\n")).not.toContain(name);
    expect(visibleHelpTopics()).not.toContain(name);
    expect(findHelpTopic(name)).toBeUndefined();
    expect(runHelpAndCollect([name])).toEqual([`没有匹配 '${name}' 的帮助主题`]);
    expect(await getTabCompletionPossibilities("help ")).not.toContain(name);
  });

  it("is shown everywhere once the player knows about the BitVerse", async () => {
    Player.sourceFiles.set(ownedSourceFile, 1);
    const overviewLine = getHelpOverview().find((line) => line.includes(name));
    expect(overviewLine).toBeDefined();
    expect(displayColumns(overviewLine ?? "")).toBeLessThanOrEqual(maxLineColumns);
    expect(visibleHelpTopics()).toContain(name);
    expect(runHelpAndCollect([name])).toEqual(HelpTexts[name]);
    expect(await getTabCompletionPossibilities("help ")).toContain(name);
  });
});
