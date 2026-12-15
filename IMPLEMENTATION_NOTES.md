# 实现变更说明：网页版斗蛐蛐 Demo

- 上游基线：`docs/PRD.md` v1.1、`docs/ARCHITECTURE.md` v1.1
- 当前轮次：第 1 轮（实现角色首次实现）
- 状态：实现完成，开发自测通过，可提交审计；无未决问题（验证限制见 §3.7）。审计结论尚未给出，不宣称审计已通过。
- 项目没有 `AGENTS.md`；按架构文档 §0、§3.1 的约定，下游验证用例目录 `tests/` 留给测试角色，本次开发自测放在 `dev-tests/`，变更说明放在本文件。
- 本文件不修改上游输入，也不替代测试、审计角色的产物。

## 1. 动手前固定的实现约定（用户已同意按此执行）

架构文档 §4.1 未写死下面两点；本轮先固定，再写实现。两项都不改变 PRD 的数值、范围或验收标准。

### P1：uint32 输出换算为 `[0,1)` 的 `rand`

- 每次需要 `rand` 时，从所属 Mulberry32 流取一个 `uint32`，按 `rand = 原始值 / 4294967296` 换算。
- 先手抽签：`rand < 0.5` 时己方先手，否则对手先手；等价于原始值 `< 2147483648` 时己方先手。
- 伤害：同一换算结果代入架构 §4.4 的公式；运算顺序按该式。
- 名字与属性的随机消费者顺序、每回合是否抽先手签、先手击杀后是否继续抽伤害随机数，全部按架构 §4.1、§4.3、§4.4，不另加抽取。
- Mulberry32 固定为：初始状态 `a = seed >>> 0`；每次输出先执行
  1. `a = (a + 0x6D2B79F5) | 0`
  2. `t = Math.imul(a ^ (a >>> 15), 1 | a)`
  3. `t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t`
  4. 返回 `(t ^ (t >>> 14)) >>> 0`。

### P2：名称词库与抽取顺序

- 本地固定词库（不来自网络、不来自输入、不写入存储）：
  - 前缀 8 个：`青`、`紫`、`玄`、`墨`、`金`、`玉`、`赤`、`白`
  - 后缀 8 个：`大牙`、`铁头`、`将军`、`霸王`、`闪电`、`旋风`、`战神`、`刀客`
- 单只生成器抽取顺序：按牙口、甲壳、身法、体力的顺序各抽 1 个区间整数；再从前缀抽 1 个下标、从后缀抽 1 个下标；名称为「前缀 + 后缀」。候选按下标 0、1、2 依次使用同一个单只生成器；对手使用同一个单只生成器，只输入对手流种子。
- 所有下标抽取都使用架构 §4.1 的拒绝采样；由于词库大小为 8，实际每次恰好消耗 1 个 `uint32`，但仍走同一套无偏抽样实现。

### P3：输入校验与错误类型

- 种子（局种子、三条子流种子）：必须是 `0 ≤ n ≤ 4294967295` 的整数，否则抛 `RangeError`。
- `generateCandidates` 的 `count`：必须是非负安全整数，否则抛 `RangeError`；`count = 0` 返回空数组。
- 战斗入参的 `stats.tooth/shell/speed/stamina`：必须是大于 0 的安全整数，否则抛 `RangeError`；`player`、`opponent` 不是对象或 `name` 不是字符串时抛 `TypeError`。`simulateBattle` 不要求 `id`，也不修改入参。
- 字段形状、id 规则按架构 §4.2：候选 `candidate-{下标}`，对手 `opponent`。

## 2. 改了什么、为什么、影响哪些 R*

全部是新增文件；没有修改 `docs/PRD.md`、`docs/ARCHITECTURE.md`，也没有创建或改动 `tests/` 下任何验收产物。

| 文件 | 改动与原因 | 影响需求 |
|---|---|---|
| `index.html` | 单页骨架、稳定 DOM 锚点、按依赖顺序加载本地经典脚本与样式 | R1–R4、R6 |
| `launch.cmd` | 定位本机 Chrome/Edge（标准安装路径 + App Paths 注册表回退），用 `file://` 打开 `index.html`，找不到时非零退出并报错；采用 CRLF 行尾 | R6、G3 |
| `src/core/rng.js` | Mulberry32 随机流、局种子派生子流、拒绝采样整数、`[0,1)` 换算 | R1.4、R3、R5 |
| `src/core/names.js` | 本地固定词库与名称抽取（按 §1 P2） | R1、R2 |
| `src/core/crickets.js` | 候选与对手共用的单只生成器、属性区间、id 规则 | R1、R2、R5.3 |
| `src/core/battle.js` | 纯函数战斗演算、输入校验、回合与日志 | R3、R4.1、R5.1–R5.2 |
| `src/ui/app.js` | 页面状态机、种子生命周期、DOM 文本渲染、150 ms 逐条揭示、重置、无持久化 | R1–R4、R6 |
| `src/ui/styles.css` | 本地样式；系统字体；无远程资源、无动画 | R6 |
| `README.md` | 只给一种启动方式：`.\launch.cmd`；说明玩法 | R6.3、G3 |
| `dev-tests/core-tests.js` | 核心无界面自测（公开契约、确定性、规则、边界、异常） | R5、R3、R1、R2 |
| `dev-tests/ui-e2e.js` | 真实 `file://` 页面 + 无头 Chrome/Edge 的界面自测（点击、日志、计时、5 局、刷新、无持久化） | R1–R4、R6、G2 |
| `dev-tests/launch-test.js` | 启动器参数传递、带空格路径、仅 Edge 回退、注册表 App Paths 回退、找不到浏览器的错误路径 | R6、G3 |
| `IMPLEMENTATION_NOTES.md` | 本变更说明 | 流程记录 |

局部取舍（均在架构允许范围内）：

- 选完候选后候选按钮禁用，避免在 READY 状态被再次点击而出现架构 §5.1 之外的转换；准备界面保留候选列表作为上下文，同时并排展示己方/对手属性。
- RESULT 状态隐藏「开战」，只显示结果与「再来一局」；BATTLE 状态「开战」禁用但保留可见。稳定锚点的状态关系与 §5.1 一致。
- 核心以非枚举的 `CricketCore._internal` 共享文件间内部辅助函数；公开可枚举契约仍只有 §4.2 的四个函数。界面只调用公开函数。
- `dev-tests/ui-e2e.js` 中的计时观测、错误收集代码仅注入测试页面，不在产品文件里。

## 3. 验证证据

### 3.1 需求版本与产物标识

- 需求文档：`docs/PRD.md` v1.1，SHA-256 `7deca6bc1bf04d06f563c866ebf608aab53cb74ddb9bf4389ac44a22803dbb08`
- 架构文档：`docs/ARCHITECTURE.md` v1.1，SHA-256 `bf02e2de0e1d8cda677582ee17199c834669b95f66a4551befc717e2722480c8`（入库前脱敏后的内容）
- 两份文档的 mtime 分别为 2026-12-15 19:00:23、19:34:14，早于本轮实现开始；本轮未改。
- 入库前脱敏说明：已替换架构文档与本文件中的本机用户名和仓库绝对路径；架构文档摘要与下列组合摘要已按脱敏后的内容重新计算，产品文件和验证结论未改动。
- 被测产物清单（产品文件 + 自测脚本 + 上游文档；无干净提交，使用内容摘要标识）：

```
cb2bcb340e2630a7d979cf224acc6219d6c3f658d94a0305b947792d5dbc992a  dev-tests/core-tests.js
72cfc112066826fd7c9ae115ef7ba7022395b1805f7fd5e4399ee0bee0ad951e  dev-tests/launch-test.js
9238fa8c519b8c60ef8f6fc23efe5a8073dc8f8e160f8f4fadb87800b4a00a8e  dev-tests/ui-e2e.js
bf02e2de0e1d8cda677582ee17199c834669b95f66a4551befc717e2722480c8  docs/ARCHITECTURE.md
7deca6bc1bf04d06f563c866ebf608aab53cb74ddb9bf4389ac44a22803dbb08  docs/PRD.md
498125897b7e08f1709ab76547b4797693f9ba6e8e81294a59b7c301af95ec39  index.html
4293e304d4891adb378870675e92270f74acc969e366622970a68a358e4e3e3e  launch.cmd
be550ac550c44ac272ef0dca019f75a9ebfe1a49c0eb31cb3756a0662112b51b  README.md
2a6ecfecab9ba935e3cba0cd21411d95817992a5bc0bcbc69be85e499767702f  src/core/battle.js
feb2fdb8902108f4bb1c34adfb9d59b905f1accd3df6b3819db0ae0fd9f712af  src/core/crickets.js
8cb94bdb030c3b5b9f642698fb6349ccadd068ea09003e6787dccd4016136635  src/core/names.js
9ecb53714290c829886a5e6516be8ee891841e5f4d4f31ba5c7ac3467a2888d2  src/core/rng.js
e55d33b654264e399f8ddb0cfdff4e72e65559487ace8d8df3fba43d3f6b915f  src/ui/app.js
a66a58043be920af1e6c54635909a16a08dd3f308660ec6562aa082bb87f4dca  src/ui/styles.css
```

- **COMBINED_SHA256 = `cb8742bc13e23e1face706df0cae7a1a258fb6ed9d00b66af6e4f7f4ec767082`**：以上 14 行按所列顺序以 LF 连接（每行末尾也带 LF）后，对 UTF-8 字节再取 SHA-256。`IMPLEMENTATION_NOTES.md` 本身不在这 14 个文件内。
- **产品文件单独摘要 PRODUCT_COMBINED_SHA256 = `40cb40c1cb44a0bfa3c0fb3b68fe585649f97616b6335d05804ea233a7553750`**：只含 `index.html`、`launch.cmd`、`README.md`、`src/**` 共 9 个产品文件，按相对路径排序后以同样方式计算。除新增的启动器自测用例外，本轮自查没有改动这些产品文件。

### 3.2 环境与执行命令

- 环境：Windows 10.0.19045.6466；DSH 私有 Node `v24.22.3`（`C:\Users\<用户名>\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe`）；Chrome `159.0.8154.58`（`C:\Program Files\Google\Chrome\Application\chrome.exe`）；Edge `159.0.4402.55`（`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`）。
- 以下命令均在仓库根目录执行；本机用户名与仓库绝对路径已脱敏。
- 核心自测命令（工作区沙箱内执行）：
  ``& $node 'dev-tests/core-tests.js'``
- 启动器自测命令（工作区沙箱内执行）：
  ``& $node 'dev-tests/launch-test.js'``
- 界面自测命令（无头浏览器；因本会话沙箱内 Chrome 的 Mojo/crashpad 被拒，使用完整访问权限执行；Chrome 为默认，Edge 用环境变量指定）：
  ```powershell
  & $node 'dev-tests/ui-e2e.js'
  $env:E2E_BROWSER = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
  & $node 'dev-tests/ui-e2e.js'
  ```
- 语法检查：对 5 个产品脚本与 3 个自测脚本执行 `node --check`，全部退出 0。

### 3.3 证据 E-IMPL-001：核心自测

关键原始输出（完整脚本共 13 项检查）：

```
PASS  核心公开契约只有四个函数，且没有界面/随机源依赖
PASS  createGameSeeds 按固定顺序取前三个 Mulberry32 输出
PASS  createGameSeeds 拒绝非 uint32
PASS  generateCandidates 同种子同 count 逐字段一致，且与独立参考一致
PASS  候选属性在架构规定的闭区间内，名称由本地词库组合
PASS  generateCandidates 对固定 s1 != s2 产出不同候选集合
PASS  generateOpponent 与候选使用同一单只生成器，且不接收玩家数据
PASS  simulateBattle 与独立参考逐字段一致（同种子同输入）
PASS  simulateBattle 纯函数：冻结入参不报错，入参内容不变
PASS  战斗日志不变量：回合序号、每回合最多两次攻击、击杀后停止、体力单调
PASS  先手击杀时后手不出手，日志恰为 1 条且回合数为 1
PASS  simulateBattle 拒绝非法属性和非法战斗种子
CORE TESTS PASSED (13 tests)
```

测试内独立参考实现按架构 §4 与本文件 P1/P2 重写，不复用产品实现；候选与对手生成的逐字段、战斗结果的逐字段都与参考一致。

### 3.4 证据 E-IMPL-002 / 003：界面端到端自测（Chrome / Edge）

Chrome 最终产物运行（`OFFLINE emulation: on`；所有请求均为 `file://`，`http/https` 请求 0 条）：

```
LISTENERS before {"#candidate-list":1,"#start-battle":1,"#replay":1}
LISTENERS after  {"#candidate-list":1,"#start-battle":1,"#replay":1}
STORAGE before {"url":"file:///<仓库根目录>/index.html","cookie":"","localStorage":0,"sessionStorage":0}
STORAGE after reload {"url":"file:///<仓库根目录>/index.html","cookie":"","localStorage":0,"sessionStorage":0}
RELOAD_STATE {"seed":"0x8fd99760","candidates":3,"logs":0,"resultHidden":true,"startHidden":true,"startDisabled":true,"replayHidden":true}
GAMES [{"game":1,"seed":"0x085aa9e1","candidate":1,"winner":"opponent","rounds":5,"logs":9,"clickToResultMs":1205.1999998092651,"koToResultMs":0,"firstLogAfterClickMs":5.199999809265137},{"game":2,"seed":"0x120c17c8","candidate":2,"winner":"opponent","rounds":5,"logs":9,"clickToResultMs":1203.1999998092651,"koToResultMs":0,"firstLogAfterClickMs":0.8000001907348633},{"game":3,"seed":"0xd13dbaad","candidate":3,"winner":"opponent","rounds":6,"logs":12,"clickToResultMs":1657.1999998092651,"koToResultMs":0,"firstLogAfterClickMs":0.9000005722045898},{"game":4,"seed":"0x96a9a5eb","candidate":1,"winner":"opponent","rounds":4,"logs":7,"clickToResultMs":902.3999996185303,"koToResultMs":0,"firstLogAfterClickMs":1},{"game":5,"seed":"0x4988639b","candidate":2,"winner":"opponent","rounds":8,"logs":15,"clickToResultMs":2112.800000190735,"koToResultMs":0,"firstLogAfterClickMs":0.6999998092651367}]
SEEDS [140159457,302782408,3510483629,2527700459,1233675163,2365242869]
OFFLINE_EMULATION {"offline":true,"externalRequests":0}
UI E2E PASSED (320 checks)
```

Edge 最终产物运行（同样在离线仿真下）：

```
GAMES [{"game":1,"seed":"0x160a6ad4","candidate":1,"winner":"player","rounds":4,"logs":7,"clickToResultMs":904.8999996185303,"koToResultMs":0,"firstLogAfterClickMs":5.59999942779541},{"game":2,"seed":"0x0d05e4a0","candidate":2,"winner":"player","rounds":4,"logs":8,"clickToResultMs":1053.5999994277954,"koToResultMs":0,"firstLogAfterClickMs":1.8999996185302734},{"game":3,"seed":"0x1d0bff30","candidate":3,"winner":"player","rounds":7,"logs":14,"clickToResultMs":1960.6000003814697,"koToResultMs":0,"firstLogAfterClickMs":0.5},{"game":4,"seed":"0x712cdcf7","candidate":1,"winner":"opponent","rounds":5,"logs":9,"clickToResultMs":1206.3000001907349,"koToResultMs":0,"firstLogAfterClickMs":1},{"game":5,"seed":"0x3ef2f208","candidate":2,"winner":"player","rounds":4,"logs":7,"clickToResultMs":911,"koToResultMs":0,"firstLogAfterClickMs":1.1999998092651367}]
SEEDS [369781460,218490016,487325488,1898765559,1056109064,3660628094]
OFFLINE_EMULATION {"offline":true,"externalRequests":0}
UI E2E PASSED (320 checks)
```

自测覆盖了：初始 3 只候选与种子格式、未选前开战不可用、点击候选后己方/对手与核心同种子生成结果逐字段一致、开战可用；点击开战后首条日志同步出现且结果/再来一局隐藏；日志文本与核心日志逐条一致（回合、出手方角色、名称、伤害、受击方剩余体力）；体力条与日志一致；胜者/总回合数与日志一致；等待 250 ms 后无额外日志；连续 5 局 + 第 5 局后再开一局不刷新、无未捕获错误；相邻种子不同；事件监听器数量不随局数增加（始终 1/1/1）；`localStorage`/`sessionStorage`/Cookie 无写入；刷新后回到 SELECT 且状态清空。

计时口径：`clickToResultMs` 为开始展示到结果写入的页面内耗时；`koToResultMs` 为最后一条伤害日志进入 DOM 到结果进入 DOM 的 MutationObserver 观测差。本轮 Chrome 与 Edge 的最大值分别为 2112.8 ms、1960.6 ms（均 ≤ 30000 ms），KO 到结果观测差均为 0 ms（≤ 1000 ms）。这是开发自测环境的观测结果，不是对验收机性能的承诺。

### 3.5 证据 E-IMPL-004：启动器自测

测试用临时编译的桩 `chrome.exe`/`msedge.exe` 记录收到的参数（`dev-tests/launch-test.js` 只写 `dev-tests/.tmp-launch` 并在结束时清理；不改产品文件）。Windows 下从父进程改 `ProgramFiles` 不会影响 cmd，因此测试用一层临时包装脚本在 cmd 内 `set` 后再 `call launch.cmd`；这是测试环境的隔离手段，产品脚本本身不包含该包装。除了标准 Chrome 路径、带空格路径和失败路径，提交审计前补充验证了仅 Edge 标准路径与注册表 App Paths 回退（用桩 `reg.exe` 输出一条 `REG_SZ` 记录，`findstr` 使用系统程序）。

```
PASS  仓库路径启动：exit=0, browser-arg=file:///<仓库根目录>/index.html
PASS  带空格路径启动：exit=0, 单一参数=file:///<仓库根目录>/dev-tests/.tmp-launch/launch test 1797336500735/game copy with spaces/index.html
PASS  仅 Edge 标准路径：exit=0, browser-arg=file:///<仓库根目录>/index.html
PASS  注册表 App Paths 回退：exit=0, browser-arg=file:///<仓库根目录>/index.html
PASS  找不到浏览器：exit=1, 输出="[launch] Chrome or Edge was not found. Install Chrome or Edge and run launch.cmd again.\r\n"
LAUNCH TEST PASSED (11 checks)
```

### 3.6 证据 E-IMPL-005：静态检查

- 产品目录 `index.html`、`src/**`、`launch.cmd`、`README.md` 未发现 `http://`、`https://`、CDN、`<img>`、`url(`、ES module、`fetch`、XHR、Worker、Service Worker、`localStorage`、`sessionStorage`、`indexedDB`、`document.cookie` 等匹配。
- 运行时请求列表只有 7 个本地 `file://` 资源（`index.html`、`styles.css`、4 个核心脚本、`app.js`）；没有外网请求。
- 核心脚本中没有 `window`、`document`、`setTimeout`、`crypto`、`Math.random`、`Date`、`performance` 字样；界面层只使用 `Crypto` 的 `crypto.getRandomValues` 取得局种子。
- 5 个产品脚本与 3 个自测脚本的 `node --check` 全部退出 0。

### 3.7 验证限制（未验证项）

- **物理断网**：没有关闭网卡或拔网线；离线验证使用 CDP `Network.emulateNetworkConditions({offline:true})`。页面在该仿真下可启动并完成 5 局；没有做物理断网下的端到端运行。
- **经 `launch.cmd` 直接打开真实浏览器**：启动器自测用桩浏览器验证了定位与传给浏览器的单一 `file://` 参数，没有在最终证据中用真实 `launch.cmd` 打开真实 Chrome/Edge 后读取页面状态。真实浏览器加载同一 `file://` 页面已由 E-IMPL-002/003 单独验证。
- **验收角色产物**：测试角色独立编写的验收用例与预期尚未提供，本次没有运行也未修改它们；E-IMPL-001–004 是开发自测，不等同于验收结论，也不等同于审计通过。

## 4. 未决问题

当前无未决问题。

- 动手前的两点实现约定（P1/P2）已由用户同意按本文件执行，已固定并在实现中贯彻，不是未决项。
- §3.7 的验证限制是环境/角色边界，不是架构与现实的冲突，也不是需求冲突；实现没有就地绕过架构约定。
- 下一责任人为测试角色（进入验收时执行独立核心/界面/离线/启动验证）与审计角色；项目没有 `AGENTS.md` 这一事实已由架构 §0 记录。

## 5. 自检

### 5.1 逐条对照 R1–R6

| 需求 | 实现落点 | 自测证据 | 状态 |
|---|---|---|---|
| R1.1 恰好 3 只候选、名称与 4 项属性可见 | `app.js` 渲染 3 个候选卡片 | E2E 每局校验 3 只与名称/属性文本 | 已实现并自测 |
| R1.2 未选前无可用开战入口 | 初始/SELECT 隐藏并禁用 `#start-battle` | E2E 校验 hidden+disabled | 已实现并自测 |
| R1.3 选后进入准备、属性一致 | `selectCandidate` + 面板渲染 | E2E 逐一比对候选值 | 已实现并自测 |
| R1.4 种子复现、固定 s1≠s2、每局新种子 | `rng.js`/`crickets.js`；`drawNewGameSeed` | 核心测试 s=1/2 不同；E2E 相邻种子不同且候选可由显示种子复算 | 已实现并自测 |
| R2.1 双方名称与 4 项属性并排 | 两个 `.fighter-panel` | E2E 校验 READY 状态双方 | 已实现并自测 |
| R2.2 对手同规则同分布、与玩家独立生成 | `generateOpponent(opponentSeed)` 单入参、同一单只生成器 | 核心测试同名同值；E2E 用核心复算对手 | 已实现并自测 |
| R2.3 属性完整后开战可点击 | `selectCandidate` 在渲染后才启用按钮 | E2E 校验 READY 按钮可用 | 已实现并自测 |
| R3.1 点击后自动打完 | `simulateBattle` 一次算完，展示调度自动推进 | E2E 无额外点击 | 已实现并自测 |
| R3.2 每次攻击 1 条日志、4 字段、时间顺序 | `battle.js` 追加日志；`app.js` 文本格式 | 核心日志不变量 + E2E 逐条文本比对 | 已实现并自测 |
| R3.3 体力条更新、KO 后 1 秒内结果、不再追加 | `appendLog` 更新受击方条；末条与结果同一更新 | E2E 观测差 0 ms，等待 250 ms 无额外日志 | 已实现并自测 |
| R3.4 极端输入必终止 | 伤害下限 1；正安全整数校验 | 核心极端场景 + 120 组不变量 | 已实现并自测 |
| R3.5 开战到结果 ≤ 30 秒 | 150 ms/条调度 | 本轮 Chrome 最大 2112.8 ms、Edge 最大 1960.6 ms | 已实现并自测 |
| R3.6 无平局、无同归于尽 | 先手击杀立即结束 | 核心规则/参考比对与日志不变量 | 已实现并自测 |
| R4.1 结果与日志一致 | `showResult` 用核心结果 | E2E 比对胜者/回合数与日志 | 已实现并自测 |
| R4.2 再来一局不刷新、清空上一局 | `onReplay`→`beginNewGame` | E2E 页面内标记仍在、地址不变、DOM 清空 | 已实现并自测 |
| R4.3 无持久化、刷新回初始 | 无存储写入；初始化流程 | E2E 存储快照、刷新后 SELECT | 已实现并自测 |
| R5.1 同输入同种子逐字段一致 | 纯核心函数 | 核心测试重复调用与参考比对 | 已实现并自测 |
| R5.2 无界面可运行核心、不依赖 DOM/定时器 | 核心只用 ECMAScript；Node 加载 | E-IMPL-001 用 DSH Node 直接运行核心；静态检查无界面词 | 已实现并自测 |
| R5.3 候选生成可由种子复现 | `generateCandidates(candidatesSeed,count)` | 核心测试与 E2E 显示种子复算 | 已实现并自测 |
| R6.1 离线启动并完成一局 | `file://` + `launch.cmd`；无网络引用 | E-IMPL-002/003 离线仿真 5 局；E-IMPL-004 启动器参数与 Edge/注册表回退 | 已实现并仿真/桩验证；物理断网下的真实启动未验证（§3.7） |
| R6.2 无业务后端/API/账号/DB/持久化、无外网 | 纯静态前端；无网络/存储调用 | 静态检查 + 运行时 requests 仅 `file://` | 已实现并自测 |
| R6.3 README 只给一种启动方式 | `README.md` 只有 `.\launch.cmd` | 文件内容检查 | 已实现并自测 |

### 5.2 对硬边界的对照

- 未修改需求文档、架构文档：两文件哈希见 §3.1，mtime 早于本轮实现；`docs/` 下未新增文件。
- 未修改测试方持有的验收用例与验收预期：项目没有 `tests/` 产物，本轮也未创建；`dev-tests/` 全部是新增的开发自测。
- 未用「这样更好」替换架构方案：实现按 §2.1 A、§2.2 A、§2.3 A、§2.4 A、§4–§6 落实；仅有的两处架构未写死口径按用户同意的 P1/P2 落地。
- 未藏局部取舍：候选禁用、RESULT 隐藏开战、`_internal` 共享方式、`dev-tests/` 位置均在 §1/§2 记录。
- 未在没有逐条对照 R* 的情况下声称完成：上表逐条对照了 R1–R6 的验收点。
- 未把未验证写成通过：§3.7 列明物理断网、经 `launch.cmd` 直接开真实浏览器、独立验收/审计尚未执行。
- 只写了实现、开发自测与变更说明；`README.md` 是架构 §3.1/§6 指定的产品启动说明，没有现成的 README 被覆盖。

## 6. 提交审计前自查记录（2026-12-15，当前轮次：第 1 轮）

用户要求「自测自查，没问题后告知并提交审计」。本轮复核动作与结论：

- **产品文件未改动**：`index.html`、`launch.cmd`、`README.md`、`src/**` 的字节内容与本文件 §3.1 一致；产品单独摘要仍为 `40cb40c1cb44a0bfa3c0fb3b68fe585649f97616b6335d05804ea233a7553750`。§1 的 P1/P2 约定、§2 的实现均未变。
- **自测加强**：只扩展了 `dev-tests/launch-test.js`，补上此前未直接覆盖的「仅 Edge 标准路径」和「注册表 App Paths 回退」两个启动器分支；失败路径与带空格路径仍保留。未改任何产品代码。
- **复跑全量自测**（针对上面的产品文件摘要）：
  - `dev-tests/core-tests.js`：13 项通过，退出码 0。
  - `dev-tests/launch-test.js`：11 项检查通过，退出码 0（仓库路径、带空格路径、仅 Edge、注册表回退、找不到浏览器）。
  - `dev-tests/ui-e2e.js`（Chrome 159.0.8154.58）：320 项检查通过，退出码 0。
  - `dev-tests/ui-e2e.js`（Edge 159.0.4402.55）：320 项检查通过，退出码 0。
- **复核的范围**：按架构 §1–§6 与 PRD R1–R6 重新对照了状态机可见性/禁用关系、种子生命周期、纯核心与界面隔离、随机抽取顺序、日志字段与 KO 同时显示、无持久化、无外网请求、README 单一启动方式；没有发现需要改产品文件的问题。
- **保留的限制**：仍以 §3.7 为准（物理断网、经 `launch.cmd` 直接打开真实浏览器的端到端状态、独立验收/审计未执行）。这些限制没有被本轮自测消除，附在提交材料中，不伪装成已验证。
- **提交口径**：本轮可以提交审计；审计角色可依据本文件 §3 的证据、§3.1 的摘要与 §5 的逐条自检核查。审计结论由审计角色给出，本文件不宣称通过。
