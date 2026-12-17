# 教程代理阶段 0 + 阶段 1 验收结果（干净新档）

- 终端 `scan` / `connect n00dles` / `run NUKE.exe` / `analyze`：Root Access YES。
- 编辑器创建并保存 `first-hack.js`，`run first-hack.js -t 3` 启动。
- `first-hack.js` 运行中：PID 1，home，3 threads，单线程 2.40GB，共 7.20GB。
- 指标：money $1,262（起始未变，符合 n00dles 初始仅 $70k/$1.75m 的 grow 阶段）；hacking exp 0 → 0.825（手动 hack）→ 10.725；hacking level 1 → 2（随后继续增长）；n00dles Root NO → YES，money $70,000 → $95,869（grow 完成），安全性 1.000 → 1.012。
- 判定：阶段 0、阶段 1 全部 PASS（脚本保持运行，等待用户继续观察）。
- 发现并修正指南问题：终端 `analyze/hack/grow/weaken` 只作用于当前连接服务器且不带目标参数；n00dles 初始并非满钱，首轮脚本先 grow 约 2m37s 再 weaken 约 3m17s；脚本单线程 RAM 实测约 2.40GB。
- 截图：`/tmp/opencode/tutorial-0*.png`（已复制到本目录）。
