# 测试报告：网页版斗蛐蛐 Demo

- 当前轮次：第 1 轮（首次验收测试；上一轮产物：无）
- 测试日期：2026-12-15
- 需求基线：`docs/PRD.md` v1.1，SHA-256 `7deca6bc1bf04d06f563c866ebf608aab53cb74ddb9bf4389ac44a22803dbb08`
- 架构基线：`docs/ARCHITECTURE.md` v1.1，SHA-256 `bf02e2de0e1d8cda677582ee17199c834669b95f66a4551befc717e2722480c8`（入库前脱敏后的内容）
- 实现变更说明：`IMPLEMENTATION_NOTES.md`，SHA-256 `2e54b9b4048f5d0e8cf3dc9af8d1d1b08f3610da5caab95f2ac2bf01845136f4`（入库前脱敏后的内容）
- **被测产物标识**：仓库当前无提交（`git rev-parse HEAD` 失败，所有文件均为未跟踪文件），因此不以提交号标识；以产品文件内容摘要标识：
  - **PRODUCT_COMBINED_SHA256 = `40cb40c1cb44a0bfa3c0fb3b68fe585649f97616b6335d05804ea233a7553750`**
  - 该摘要与 `IMPLEMENTATION_NOTES.md` §3.1 记录的、经实现自测的 9 个产品文件摘要一致。
- 测试用例与证据位置：`tests/`（项目没有 `AGENTS.md`；按 `docs/ARCHITECTURE.md` §0、§3.1 的约定，`tests/` 留给测试角色）
- **结论：通过。本轮未发现缺陷；R1–R6 的验收标准全部通过，G2、G3 通过；无阻断性未决问题。** 验证限制与口径观察见 §5。

---

## 0. 测试范围与判定口径

- 验收对象是 PRD v1.1 的 R1–R6 验收标准与 G2、G3；G1 是五角色协作流程目标，PRD §3 明确不纳入产品验收判定。
- 测试用例、预期和独立参考实现均由测试方按 PRD/ARCHITECTURE 重新编写；**未使用 `dev-tests/` 中的开发自测作为验收证据**。
- 测试只能读取产品文件，不能修改；所有临时目录与测试桩均位于 `tests/.tmp-*`，运行结束后清理。
- 浏览器验收使用本机 Chrome/Edge 的无头模式（同一桌面版二进制）；启动器验收使用临时编译的桩 `chrome.exe`/`msedge.exe`，不修改产品文件。
- 本轮为第 1 轮；未发现已知返工或上一轮记录缺失。

---

## 1. 验收用例表

### 1.1 R1–R6

证据编号：`E-CORE-001`（核心验收）、`E-UI-001`（Chrome 界面）、`E-UI-002`（Edge 界面）、`E-STATIC-001`（静态检查）、`E-LAUNCH-001`（启动器）。原始输出见 §3.3。

| 用例 | 需求条款 | 预期（验收标准） | 执行与证据 | 结果 |
|---|---|---|---|---|
| C-R1-01 | R1.1 | 进入选蛐蛐界面时恰好 3 只候选；每只名称与牙口/甲壳/身法/体力 4 项数值实际可见，并与同种子独立参考一致 | E-UI-001、E-UI-002：初始及每局 SELECT 断言 3 只、名称/属性文本及 `getBoundingClientRect`/计算样式可见性 | 通过 |
| C-R1-02 | R1.2 | 未选择候选前“开战”入口不可用（隐藏或禁用） | E-UI-001、E-UI-002：初始、每局 SELECT、五局后 SELECT 断言 | 通过 |
| C-R1-03 | R1.3 | 点击任意一只候选后进入开战准备界面，己方名称与 4 项属性与所选候选一致 | E-UI-001、E-UI-002：五局覆盖候选下标 0/1/2；固定种子下再覆盖 0/1/2 | 通过 |
| C-R1-04 | R1.4 | 同一（种子、候选数）重复执行输出逐字段一致；存在固定 s1≠s2 使候选集合不同；页面显示 8 位十六进制种子，每局重新取种子且不沿用上一局，候选可由页面种子复现 | E-CORE-001：s=0/1/2/0x12345678/0xDEADBEEF/0xFFFFFFFF 与独立参考逐字段比对，固定 s1=1、s2=2 不同；E-UI-001/002：显示种子与独立参考一致、相邻种子不同、`getRandomValues` 每局被调用、固定种子页可选候选集复现 | 通过 |
| C-R2-01 | R2.1 | 开战准备界面同时展示己方与对手的名称和 4 项属性，且双方面板/字段实际可见 | E-UI-001、E-UI-002：READY 状态读取并断言可见性 | 通过 |
| C-R2-02 | R2.2 | 对手使用与候选同一套生成规则与取值范围，且与玩家所选独立生成 | E-CORE-001：`generateOpponent` 仅一个入参、与 `generateCandidates(seed,1)` 同名同属性、300 个种子与独立参考一致；E-UI-001/002：固定种子 `0x12345678` 下分别选择候选 0/1/2，三次对手完全相同且等于同种子参考 | 通过 |
| C-R2-03 | R2.3 | 双方属性展示完整后“开战”按钮可点击 | E-UI-001、E-UI-002：READY 状态按钮可见、未隐藏且未禁用 | 通过 |
| C-R3-01 | R3.1 | 点击“开战”后无需玩家再次操作即分出胜负 | E-UI-001、E-UI-002：每局仅点击候选与开战两次，等待结果自动出现 | 通过 |
| C-R3-02 | R3.2 | 每次攻击恰好 1 条日志，包含回合序号、出手方名称、伤害值、受击方剩余体力；日志按时间顺序显示 | E-CORE-001：326 条攻击日志逐条核对字段、序号、击杀前/后状态并与独立参考逐字段一致；E-UI-001/002：每局日志条数与独立参考一致，逐条解析 4 个必含字段及出手方角色/名称并核对顺序 | 通过 |
| C-R3-03 | R3.3 | 每次伤害更新双方体力条；任一方体力 ≤0 时 1 秒内显示胜负结果，且不再追加攻击日志 | E-UI-001、E-UI-002：MutationObserver 按每条日志记录受击方体力文本变化并核对；最后一条日志到结果可见的时间差 0 ms；结果后再等 300 ms 无新增日志 | 通过 |
| C-R3-04 | R3.4 | 任意输入（含极端属性）必在有限回合内结束、无死循环；伤害下限为 1；非法输入显式报错 | E-CORE-001：正安全整数极端值（1 与 MAX_SAFE_INTEGER 组合）终止；合法范围最慢战斗 23 条日志/12 回合；非法种子、非法 count、非法属性逐项断言抛错 | 通过 |
| C-R3-05 | R3.5 | 单局从点击“开战”到显示结果 ≤30 秒 | E-UI-001/002：五局实测最大 1810.4 ms（Chrome 1515.9 ms、Edge 1810.4 ms）；E-CORE-001：合法范围最慢为 23 次攻击/12 回合 | 通过 |
| C-R3-06 | R3.6 | 无平局、无“同归于尽”；先手击杀则后手不再出手 | E-CORE-001：先手一击致死仅 1 条日志、总回合数 1、胜者为先手；等速多组种子无平局；全部日志击杀前剩余体力 >0 | 通过 |
| C-R4-01 | R4.1 | 战斗结束展示胜者名称（己方或对手）与总回合数，且与日志一致 | E-UI-001/002：解析结果区胜者角色/名称/总回合数并与独立参考及最后一条日志比对；E-CORE-001：总回合数等于最后一条日志回合序号 | 通过 |
| C-R4-02 | R4.2 | 点击“再来一局”不刷新页面（地址不变、无整页重载），回到 3 只候选界面，上一局日志与血条不再显示 | E-UI-001/002：窗口内存标记保留、地址不变、候选恢复 3 只、日志清空、双方名称/属性/体力文本清空、体力条宽度归零 | 通过 |
| C-R4-03 | R4.3 | 不保留跨局数据：无 localStorage/sessionStorage/Cookie/服务端写入；刷新后回到初始选蛐蛐状态 | E-UI-001/002：初始/五局后/刷新后存储长度与 Cookie 均为空，写入包装器记录为 0；刷新后回到 SELECT；E-STATIC-001：产品文件无存储 API/网络 API | 通过 |
| C-R5-01 | R5.1 | 同一组输入与同一种子重复执行 ≥2 次，输出逐字段完全一致；不修改入参 | E-CORE-001：三组对局 × 六个种子重复调用 3 次（含穿插其他调用），深度冻结入参、结果与独立参考逐字段一致 | 通过 |
| C-R5-02 | R5.2 | 测试角色可在不启动界面的情况下运行核心并断言；核心不依赖 DOM 与定时器 | E-CORE-001：在只有 ECMAScript 内建对象的 `vm` 上下文中加载 4 个核心脚本并调用公开函数；静态扫描确认无 window/document/定时器/crypto/Math.random/Date/performance；公开可枚举契约为 4 个函数 | 通过 |
| C-R5-03 | R5.3 | 候选生成同样可由种子复现（同种子生成同一候选集合） | E-CORE-001：多个种子、count=3 与 count=7 与独立参考一致；同种子重复调用一致 | 通过 |
| C-R6-01 | R6.1 | 断网状态下按 README 启动并完成一局，页面无未捕获错误 | E-UI-001/002：CDP `Network.emulateNetworkConditions({offline:true})` 下以 `file://` 加载并完成 5 局，0 个 http(s) 请求、无未捕获错误；E-LAUNCH-001：`.\launch.cmd` 传递正确本地文件地址；E-STATIC-001：无外网 URL/资源 | 通过（采用离线仿真；物理断网未执行，见 §5 U-02） |
| C-R6-02 | R6.2 | 无业务后端/API/账号/数据库/持久化写入；无外网资源 URL；允许无业务逻辑本地静态文件服务 | E-STATIC-001：9 个产品文件无 http(s) URL、无 fetch/XHR/WebSocket/Worker/ES module、无 localStorage/sessionStorage/indexedDB/document.cookie、无 `<img>`/`url()`/远程字体；E-UI-001/002：运行时请求仅为 7 个本地 file:// 资源，无外网请求 | 通过 |
| C-R6-03 | R6.3 | README 只给出一种启动方式；一条可复制执行的命令；执行后无需手工步骤即可打开页面 | E-STATIC-001：README 仅 1 个代码块且内容为 `.\launch.cmd`，无 npm/npx/python/Node 服务等第二种命令；E-LAUNCH-001：经 cmd 执行，Chrome/Edge 标准路径、仅 Edge 回退、含空格路径均传入单一 `file:///.../index.html` 参数；找不到浏览器/缺少 index.html 均非零退出并报错 | 通过（README 未列具体 file:// 地址，口径观察见 §5 U-04） |

### 1.2 成功指标（G2、G3）

| 用例 | 指标 | 预期 | 执行与证据 | 结果 |
|---|---|---|---|---|
| C-G2-01 | G2 最小可玩闭环 | 点击 ≤3 次完成一局；开战到结果 ≤30 秒；连续 5 局不刷新、无未捕获错误、无卡死 | E-UI-001/002：每局恰好 2 次点击（选候选、开战），5 局连续且第 5 局后再点一次“再来一局”；五局结果均自动出现；无错误、无超时、无卡死 | 通过 |
| C-G3-01 | G3 零运维依赖 | 无业务后端/账号/数据库；无外网资源；按 README 单条命令启动；断网可完成一局 | E-STATIC-001 + E-LAUNCH-001 + E-UI-001/002：静态无后端/外网引用，启动器单命令传递本地文件地址，CDP 离线仿真下完成对局 | 通过（物理断网未执行，见 §5） |

### 1.3 架构契约与边界附加检查（不替代 R* 验收，只增加覆盖）

- 核心公开可枚举接口恰为 `createGameSeeds`、`generateCandidates`、`generateOpponent`、`simulateBattle`；`generateOpponent.length === 1`。
- 候选与对手属性范围：牙口 8–15、甲壳 2–6、身法 5–10、体力 40–60，均为整数；名称由本地 8×8 词库组合；300 个对手样本覆盖四项属性上下界。
- 等速每回合重抽先手由独立参考逐字段覆盖；先手击杀不抽后手伤害随机数；同名对局仍以角色区分。
- 极端输入与非法输入（负种子、2^32、非整数、NaN/Infinity、字符串、0/负/非整数/非安全整数属性、非法 count、null 对手等）均显式报错或终止。
- 事件监听器数量在五局前后保持 `#candidate-list`/`#start-battle`/`#replay` = 1/1/1；每局重新调用页面随机源取种子；同局内不重复取种子。
- 固定测试种子 `0x12345678` 下选择三个不同候选，对手完全一致。

---

## 2. 缺陷清单

| 编号 | 涉及 R* | 复现步骤 | 预期 / 实际 | 当前轮次 |
|---|---|---|---|---|
| — | — | 本轮未发现可复现缺陷 | 全部验收用例通过 | 第 1 轮 |

- 本轮缺陷数：**0**。
- 未将任何未验证项写成“通过”：物理断网、真实启动器拉起真实浏览器后的 DOM 回读等限制见 §5；这些是验证边界，不是已发现的产品缺陷。
- 若后续轮次发现缺陷，编号从 D-001 起，并保留本轮次与本报告作为上一轮产物。

---

## 3. 验证证据

### 3.1 被测产物标识与环境

**产品文件（9 个）逐文件余摘要：**

```
498125897b7e08f1709ab76547b4797693f9ba6e8e81294a59b7c301af95ec39  index.html
4293e304d4891adb378870675e92270f74acc969e366622970a68a358e4e3e3e  launch.cmd
be550ac550c44ac272ef0dca019f75a9ebfe1a49c0eb31cb3756a0662112b51b  README.md
9ecb53714290c829886a5e6516be8ee891841e5f4d4f31ba5c7ac3467a2888d2  src/core/rng.js
8cb94bdb030c3b5b9f642698fb6349ccadd068ea09003e6787dccd4016136635  src/core/names.js
feb2fdb8902108f4bb1c34adfb9d59b905f1accd3df6b3819db0ae0fd9f712af  src/core/crickets.js
2a6ecfecab9ba935e3cba0cd21411d95817992a5bc0bcbc69be85e499767702f  src/core/battle.js
e55d33b654264e399f8ddb0cfdff4e72e65559487ace8d8df3fba43d3f6b915f  src/ui/app.js
a66a58043be920af1e6c54635909a16a08dd3f308660ec6562aa082bb87f4dca  src/ui/styles.css
```

- 组合摘要算法：9 个产品文件按相对路径大小写不敏感排序，每行 `<sha256>  <相对路径>\n`，对 UTF-8 字节整体取 SHA-256，得到 `PRODUCT_COMBINED_SHA256=40cb40c1cb44a0bfa3c0fb3b68fe585649f97616b6335d05804ea233a7553750`。与实现说明 §3.1 一致。
- 工作树状态：`git status --short` 显示项目文件均为未跟踪；`git rev-parse HEAD` 失败，故无干净提交快照。上述内容摘要即实际被测内容标识。
- 入库前脱敏说明：本报告中的本机用户名与仓库绝对路径已分别以 `<用户名>`、`<仓库根目录>` 替代；产品文件及其摘要未改动，验证结论不变。架构文档与实现说明的摘要已按脱敏后的最终内容同步更新。
- 测试文件（测试方产物）：
  - `tests/acceptance-core.js` SHA-256 `3bdbe5b9e56ee6f0957aed088fd2e8985dcc5c60cbb714e23a47c45463950f89`
  - `tests/acceptance-ui.js` SHA-256 `56d652d91347784b34a48d08f48bb46f5285234b511866a6d77a302118e91670`
  - `tests/acceptance-launch.js` SHA-256 `3360339ae48e3ac144165c048e12f385aca564776956f885d3e5eb512694a69b`
  - `tests/acceptance-static.js` SHA-256 `19364cff812c34d64a402b50011fe0c4a1247eb6348c1329d684510012680317`
- 需求/架构/实现说明摘要见本报告页首。

**环境：**

- OS：Windows 10 Home China 22H2，10.0.19045.6466
- Node：DSH 私有运行时 `v24.22.3`，路径 `C:\Users\<用户名>\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe`
- Chrome：`159.0.8154.58`（`C:\Program Files\Google\Chrome\Application\chrome.exe`）
- Edge：`159.0.4402.55`（`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`）
- 启动器桩编译：`C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe`
- 执行权限：核心/静态检查在 workspace-write 下执行；界面验收因无头浏览器在受限沙箱内触发 crashpad `OpenProcess` 拒绝访问，启动器验收因 Node 子进程管道在受限沙箱内 EPERM，二者以完整访问权限执行。临时文件和浏览器配置均在 `tests/.tmp-*`，结束时清理。

### 3.2 执行命令

```powershell
$node = 'C:\Users\<用户名>\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'

# 以下命令均在仓库根目录执行；本机用户名与仓库绝对路径已脱敏。

# 核心验收（workspace-write）
& $node 'tests/acceptance-core.js'

# 静态验收（workspace-write）
& $node 'tests/acceptance-static.js'

# 界面验收（Chrome，完整访问权限）
& $node 'tests/acceptance-ui.js'

# 界面验收（Edge，完整访问权限）
$env:E2E_BROWSER = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
& $node 'tests/acceptance-ui.js'

# 启动器验收（完整访问权限）
& $node 'tests/acceptance-launch.js'
```

### 3.3 关键原始输出

#### E-CORE-001：核心验收

```text
PASS  C-R5-02  核心在无 window/document/定时器/crypto 的裸 JS 上下文可加载并运行
PASS  C-R1-04 / C-R5-03  同一（种子、候选数）重复输出逐字段一致，且与独立参考一致
      FIXED_SAMPLE seed1=1 candidates=[{"id":"candidate-0","name":"玉闪电","stats":{"tooth":9,"shell":4,"speed":8,"stamina":43}}, ...]
      FIXED_SAMPLE seed2=2 candidates=[{"id":"candidate-0","name":"金将军","stats":{"tooth":15,"shell":2,"speed":6,"stamina":58}}, ...]
PASS  C-R1-04  固定种子样例 s1!=s2 的候选集合不同
      300 opponent samples stats={"tooth":{"min":8,"max":15},"shell":{"min":2,"max":6},"speed":{"min":5,"max":10},"stamina":{"min":40,"max":60}}
PASS  C-R2-02  generateOpponent 只接收对手种子，与候选共用同一单只生成器与取值范围
PASS  C-R5-01  simulateBattle 同输入同种子重复逐字段一致、不修改入参、不保留跨调用状态
      compared attack logs=326
PASS  C-R3-02  每次攻击恰好一条日志，字段完整（回合/出手方名称/伤害/受击方剩余体力），按时间顺序
PASS  C-R3-06  无平局、无同归于尽；先手击杀后后手不再出手
      SLOWEST logs=23 rounds=12
PASS  C-R3-04  任意正安全整数属性（含极端值）必在有限步内结束，伤害下限为 1
PASS  C-R3-04 / C-R5-01  非法种子、非法属性、非法 count 必须显式报错，不进入循环
CORE ACCEPTANCE PASSED (5420 checks, 9 cases)
```

#### E-STATIC-001：静态验收

```text
PASS  C-R6-02  产品文件无外网 URL、网络 API、持久化写入、ES module、图片资源与远程字体
README_CODE_BLOCKS [".\\launch.cmd"]
PASS  C-R6-03  README 只有一条可复制执行的 .\\launch.cmd 命令，并说明启动器打开本地 index.html
STATIC ACCEPTANCE PASSED (26 checks, 2 cases)
```

#### E-UI-001：Chrome 界面验收

```text
BROWSER C:\Program Files\Google\Chrome\Application\chrome.exe
PAGE_URL file:///<仓库根目录>/index.html
OFFLINE_EMULATION on
LISTENERS before {"#candidate-list":1,"#start-battle":1,"#replay":1}
STORAGE before {"url":"file:///<仓库根目录>/index.html","cookie":"","localStorage":0,"sessionStorage":0}
LISTENERS after  {"#candidate-list":1,"#start-battle":1,"#replay":1}
STORAGE after  {"url":"file:///<仓库根目录>/index.html","cookie":"","localStorage":0,"sessionStorage":0}
RELOAD_STATE {"seed":"0x65535a4d","candidates":3,"logs":0,"resultHidden":true,"startHidden":true,"startDisabled":true,"replayHidden":true}
FIXED_SEED_OPPONENT {"name":"墨铁头","stats":{"tooth":15,"shell":3,"speed":10,"stamina":43}}
GAMES [{"game":1,"seed":"0x41ad910b","selectedCandidate":1,"winner":"player","rounds":5,"logs":10,"clickToResultMs":1359.9,"koToResultMs":0,"firstLogAfterClickMs":4.3,"rngCalls":1},{"game":2,"seed":"0xee131167","selectedCandidate":2,"winner":"player","rounds":6,"logs":11,"clickToResultMs":1504.6,"koToResultMs":0,"firstLogAfterClickMs":0.6,"rngCalls":2},{"game":3,"seed":"0x1568db30","selectedCandidate":3,"winner":"player","rounds":5,"logs":10,"clickToResultMs":1351.3,"koToResultMs":0,"firstLogAfterClickMs":1.1,"rngCalls":3},{"game":4,"seed":"0x62b0b1e8","selectedCandidate":1,"winner":"player","rounds":4,"logs":7,"clickToResultMs":900.8,"koToResultMs":0,"firstLogAfterClickMs":0.6,"rngCalls":4},{"game":5,"seed":"0xbb03fe2b","selectedCandidate":2,"winner":"player","rounds":6,"logs":11,"clickToResultMs":1515.9,"koToResultMs":0,"firstLogAfterClickMs":0.4,"rngCalls":5}]
SEEDS [1101893899,3994227047,359193392,1655747048,3137601067,2826306110]
OFFLINE_EMULATION {"offline":true,"externalRequests":0}
PASS  C-R1-01 ...（17 个用例，见 §1）
UI ACCEPTANCE PASSED (1306 checks, 17 cases)
```

运行时网络请求列表共 7 类本地 `file://` 资源（index.html、styles.css、4 个核心脚本、app.js），无 http(s) 请求；`RESOURCES []` 是 headless/file:// 下 `performance.getEntriesByType('resource')` 未返回条目的观测结果，因此以 CDP Network 事件作为外网请求判定依据。

#### E-UI-002：Edge 界面验收

```text
BROWSER C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe
PAGE_URL file:///<仓库根目录>/index.html
OFFLINE_EMULATION on
LISTENERS before {"#candidate-list":1,"#start-battle":1,"#replay":1}
STORAGE before {"url":"file:///<仓库根目录>/index.html","cookie":"","localStorage":0,"sessionStorage":0}
LISTENERS after  {"#candidate-list":1,"#start-battle":1,"#replay":1}
STORAGE after  {"url":"file:///<仓库根目录>/index.html","cookie":"","localStorage":0,"sessionStorage":0}
RELOAD_STATE {"seed":"0x1de1e3bf","candidates":3,"logs":0,"resultHidden":true,"startHidden":true,"startDisabled":true,"replayHidden":true}
FIXED_SEED_OPPONENT {"name":"墨铁头","stats":{"tooth":15,"shell":3,"speed":10,"stamina":43}}
GAMES [{"game":1,"seed":"0xc49b7185","selectedCandidate":1,"winner":"player","rounds":7,"logs":13,"clickToResultMs":1810.4,"koToResultMs":0,"firstLogAfterClickMs":3.3,"rngCalls":1},{"game":2,"seed":"0x568cbd4c","selectedCandidate":2,"winner":"player","rounds":4,"logs":7,"clickToResultMs":902.2,"koToResultMs":0,"firstLogAfterClickMs":0.9,"rngCalls":2},{"game":3,"seed":"0x7ce2353d","selectedCandidate":3,"winner":"opponent","rounds":6,"logs":12,"clickToResultMs":1657.1,"koToResultMs":0,"firstLogAfterClickMs":0.6,"rngCalls":3},{"game":4,"seed":"0x99799985","selectedCandidate":1,"winner":"player","rounds":3,"logs":6,"clickToResultMs":760.3,"koToResultMs":0,"firstLogAfterClickMs":0.6,"rngCalls":4},{"game":5,"seed":"0x0b62e75d","selectedCandidate":2,"winner":"opponent","rounds":4,"logs":7,"clickToResultMs":912.5,"koToResultMs":0,"firstLogAfterClickMs":0.8,"rngCalls":5}]
SEEDS [3298521477,1452064076,2095199549,2574883205,191031133,1894144128]
OFFLINE_EMULATION {"offline":true,"externalRequests":0}
PASS  C-R1-01 ...（17 个用例，见 §1）
UI ACCEPTANCE PASSED (1250 checks, 17 cases)
```

#### E-LAUNCH-001：启动器验收

```text
CHROME_STUB_LOG {"args":["file:///<仓库根目录>/index.html"],"count":1}
CHROME_CMD ["LAUNCH_EXIT=0"]
EDGE_STUB_LOG {"args":["file:///<仓库根目录>/index.html"],"count":1}
SPACE_STUB_LOG {"args":["file:///<仓库根目录>/tests/.tmp-launch-8016-1797338083094/space dir/repo/index.html"],"count":1}
MISSING_BROWSER {"status":1,"output":["[launch] Chrome or Edge was not found. Install Chrome or Edge and run launch.cmd again.","LAUNCH_EXIT=1"]}
MISSING_INDEX {"status":1,"output":["[launch] index.html was not found next to launch.cmd.","LAUNCH_EXIT=1"]}
PASS  C-R6-03  README 的 .\launch.cmd 经 cmd 执行后以单个 file:// 参数打开本地 index.html（Chrome/Edge/含空格路径），失败路径非零退出
LAUNCH ACCEPTANCE PASSED (15 checks, 1 cases)
```

说明：启动器验收使用临时编译的桩浏览器记录参数；真实 Chrome/Edge 的页面行为由 E-UI-001/002 直接加载同一 `file://` 地址验证。两者合起来覆盖 R6.3 的命令到地址链路，未做“真实启动器拉起真实浏览器后回读 DOM”的合并观测（见 §5 U-03）。

---

## 4. 上线 / 回滚清单

### 4.1 上线（本地 Demo 发布）检查

- [x] 产品文件固定为 §3.1 的 9 个文件，`PRODUCT_COMBINED_SHA256=40cb40c1cb44a0bfa3c0fb3b68fe585649f97616b6335d05804ea233a7553750`。
- [x] 需求/架构版本固定为 PRD v1.1、ARCH v1.1；实现说明摘要与本报告一致。
- [x] 核心验收通过（E-CORE-001）。
- [x] 静态依赖/持久化扫描通过（E-STATIC-001）。
- [x] Chrome 与 Edge 界面验收通过（E-UI-001/002），含连续 5 局。
- [x] 启动器验收通过（E-LAUNCH-001）。
- [x] 离线仿真下完成对局，外网请求 0。
- [x] 页面与启动器不写项目文件；测试临时目录已清理。
- [ ] 若发布要求“物理断网证据”，在验收机执行：断网 → 执行 `.\launch.cmd` → 完成一局（当前未执行，见 §5 U-02）。
- [ ] 若发布要求“真实启动器 + 真实浏览器 DOM 回读证据”，由验收执行人执行并补充证据（当前未执行，见 §5 U-03）。
- [ ] 上线前保存本产品快照（9 个文件）及其摘要，作为回滚基线；当前仓库无提交，不能依赖 git 回滚。

### 4.2 回滚

1. 回滚对象仅为 9 个产品文件：`index.html`、`launch.cmd`、`README.md`、`src/core/*.js`、`src/ui/app.js`、`src/ui/styles.css`。
2. 用上一版产品快照覆盖这 9 个文件；不要用 `tests/`、`dev-tests/` 或 `docs/` 覆盖运行时文件。
3. 回滚后重新计算产品摘要，并重新执行 E-CORE-001、E-UI-001、E-UI-002、E-LAUNCH-001、E-STATIC-001。
4. 本产品无 localStorage/sessionStorage/Cookie/服务端数据，无需数据迁移或清理；浏览器无持久化状态。
5. 当前没有上一版快照记录，**回滚基线尚不存在**；上线前必须保存当前 9 个产品文件及摘要，否则无法执行可验证回滚。

---

## 5. 未决问题、验证限制与口径观察

当前无阻断性未决问题。以下均带稳定编号，当前轮次为第 1 轮，上一轮产物均为“无（首次测试）”。

| 编号 | 问题 / 限制 | 当前轮次 | 上一轮产物 | 下一责任人 | 现状与建议 |
|---|---|---|---|---|---|
| U-01 | 项目没有 `AGENTS.md`，测试文档位置与上游输入不是由 AGENTS 指定 | 第 1 轮 | 无 | 架构/用户（若要求改位置） | 已按 `docs/ARCHITECTURE.md` §0、§3.1（`tests/` 留给测试角色）和既有实现说明记录执行；测试文档在 `tests/TEST_REPORT.md`。如项目要求其他位置，请指示。 |
| U-02 | 未执行物理断网（拔网线/禁用网卡），仅使用 CDP `Network.emulateNetworkConditions({offline:true})` | 第 1 轮 | 无 | 验收执行人 | 离线仿真下完成 5 局且 0 个 http(s) 请求；静态产品无外网 URL。若必须提供物理断网证据，需在验收机补测。 |
| U-03 | 未在 `launch.cmd` 拉起的真实 Chrome/Edge 中回读页面 DOM | 第 1 轮 | 无 | 验收执行人 | 启动器用桩浏览器验证了单一 `file://` 参数与失败路径；页面用 CDP 直接加载同一地址验证。若要求合并证据，需实机补测。 |
| U-04 | PRD R6.3 字面含“按 README 给出的本地地址打开页面”；README 未列具体 `file://` 地址，而 ARCH §6 写“README 可记录……地址” | 第 1 轮 | 无 | 产品/架构负责人 | 当前按 ARCH §6 口径判 C-R6-03 通过：README 只给 `.\launch.cmd`，启动器自动打开本地 index.html。若产品确认 README 必须列出具体地址，则补一行文档，不影响功能验收。 |

- 没有发现实现与 PRD/架构之间的确定性冲突；U-04 是文档口径确认项，不是已确认缺陷。
- 本轮为第 1 轮，未触发“第 3 轮仍未解决即停止并升级”的条件。

---

## 6. 自检

### 6.1 硬边界逐条对照

| 硬边界 | 本轮执行 | 结论 |
|---|---|---|
| 不因“这是内部实现细节”放过验收标准未达成项 | 对 R1–R6 每条验收标准建立 C* 用例；失败即中止，不删项、不豁免 | 通过 |
| 不替实现方解释“这个应该算通过” | 失败项一律列缺陷；只有 U-04 作为文档口径观察交由产品/架构确认 | 通过 |
| 不为通过而放宽或修改验收预期 | 预期均由测试方按 PRD v1.1/ARCH v1.1 重写；独立参考实现不复用产品代码；未修改任何验收阈值 | 通过 |
| 不修改被测实现代码、不在被测实现路径写入 | 未修改 9 个产品文件、docs、README、dev-tests；产品摘要与实现说明一致；只在 `tests/` 写测试脚本/报告 | 通过 |
| 固定被测版本并确认内容与标识一致 | 仓库无 HEAD、全部未跟踪；使用 `PRODUCT_COMBINED_SHA256` 与逐文件 SHA-256 标识；测试前后摘要一致 | 通过 |
| 测试输入、用例/结果、临时目录分开；无法隔离时只做版本对比并标注 | 用例与脚本在 `tests/acceptance-*.js`；UI 临时配置在 `tests/.tmp-ui-*`；启动器临时物在 `tests/.tmp-launch-*`，均清理；产品文件不写入 | 通过 |
| 只写本角色产物，不修改上游输入和下游交接物 | 只新增 `tests/` 下测试文件与本报告；`docs/`、`dev-tests/`、产品文件、`IMPLEMENTATION_NOTES.md` 未改 | 通过 |

### 6.2 R* 覆盖自检

| 需求 | 验收条款数 | 对应 C* | 结果 |
|---|---:|---|---|
| R1 候选生成与选择 | 4 | C-R1-01、C-R1-02、C-R1-03、C-R1-04 | 全部通过 |
| R2 对手生成与展示 | 3 | C-R2-01、C-R2-02、C-R2-03 | 全部通过 |
| R3 自动对战与过程展示 | 6 | C-R3-01、C-R3-02、C-R3-03、C-R3-04、C-R3-05、C-R3-06 | 全部通过 |
| R4 结果与再来一局 | 3 | C-R4-01、C-R4-02、C-R4-03 | 全部通过 |
| R5 可复现的战斗核心 | 3 | C-R5-01、C-R5-02、C-R5-03 | 全部通过 |
| R6 运行方式与依赖约束 | 3 | C-R6-01、C-R6-02、C-R6-03 | 全部通过（U-02/U-04 已注明） |
| G2 最小可玩闭环（产品目标） | 3 项指标 | C-G2-01 | 通过 |
| G3 零运维依赖（产品目标） | 4 项指标 | C-G3-01 | 通过 |

- R* 验收条款合计 22 条，全部有对应 C*；G2/G3 另设 2 条指标用例。
- 边界与异常优先覆盖：极端属性、伤害下限、非法输入、先手击杀、等速重抽、同名实体、最慢 23 条日志、启动器找不到浏览器/缺少 index.html、含空格路径、离线、存储/Cookie、相邻种子、固定种子选不同候选的对手独立性。
- 未发现缺陷；未发现必须阻断上线的验收失败。验证限制 U-02/U-03 已在 §5 明示，未来若要求更严格证据需补测。

### 6.3 交接

- 本报告与 `tests/acceptance-*.js` 为测试角色本轮产物；当前轮次第 1 轮。
- 下一责任人：审计角色（独立审计放行结论由审计角色给出）与验收执行人（如需补 U-02/U-03 的实机证据）。
- 本报告不宣称审计已通过；审计结论需由审计角色依据本报告、测试脚本与原始输出独立作出。
