import { Terminal } from "../../Terminal";
import type { BaseServer } from "../../Server/BaseServer";
import { GetServer } from "../../Server/AllServers";
import { exceptionAlert } from "../../utils/helpers/exceptionAlert";

export function scan(args: (string | number | boolean)[], currServ: BaseServer): undefined {
  if (args.length !== 0) {
    Terminal.error("scan 命令用法不正确。用法：scan");
    return;
  }
  const servers = [
    {
      hostname: "主机名",
      ip: "IP",
      hasRoot: "Root 权限",
    },
  ];
  for (const neighborHostname of currServ.serversOnNetwork) {
    const neighborServer = GetServer(neighborHostname);
    if (neighborServer === null) {
      exceptionAlert(
        new Error(`${neighborHostname} 位于 ${currServ.hostname} 的网络上，但找不到它的数据`),
      );
      continue;
    }
    servers.push({
      hostname: neighborServer.hostname,
      ip: neighborServer.ip,
      hasRoot: neighborServer.hasAdminRights ? "是" : "否",
    });
  }
  const maxHostname = Math.max(...servers.map((s) => s.hostname.length));
  const maxIP = Math.max(...servers.map((s) => s.ip.length));
  for (const server of servers) {
    if (!server) continue;
    let entry = server.hostname;
    entry += " ".repeat(maxHostname - server.hostname.length + 1);
    entry += server.ip;
    entry += " ".repeat(maxIP - server.ip.length + 1);
    entry += server.hasRoot;
    Terminal.print(entry);
  }
}
