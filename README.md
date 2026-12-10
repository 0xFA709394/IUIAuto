# IUIAuto — iOS UI 自动化 Agent（进程内模拟，不依赖 XCUITest）

iOS 自动化操作项目的 iOS 端：一个纯 Objective-C App，作为常驻 Agent 通过 **WebSocket 长连接**接收控制服务器下发的 JSON 指令，在**本 App 进程内**模拟 UI 操作（点击/长按/滑动/捏合/文本输入/元素查询/截图），并把执行结果实时回传。

- ✅ 不依赖 XCUITest/UITest/XCTest runner
- ✅ 非越狱真机可用（无需私有 entitlement，开发证书即可运行）
- ✅ 零第三方依赖（WebSocket 用系统 `NSURLSessionWebSocketTask`）
- ✅ **Appium 兼容**：内置 W3C WebDriver / Appium 桥（HTTP 4723），WebdriverIO / Appium Python/Java client 可直接驱动（[桥接指南](APPIUM_BRIDGE.md)）
- ✅ **元素定位模型**：accessibility id / name / label / text / class name / XPath / iOS predicate / class chain 八种策略，元素级点击/输入/属性/截图
- ✅ **录制回放**：真机手工操作一遍，自动生成可读脚本（`Tools/run_script.js --record`）
- ✅ **中文 DSL 脚本 + 断言**：业务测试人员无需手写 JSON（`点击 btn.counter` / `断言文本 label.counter 包含 Count: 2`）
- ✅ **性能监测**：脚本运行期间自动采样 App CPU/内存/FPS 并输出报告摘要；可同步调用 **xctrace** 录制 `.trace`（真机全模板可用）
- 📖 **完整操作参考见 [使用手册.md](使用手册.md)**（GUI 详解 / DSL 全表 / 指令协议 / CocoaPods 集成）
- 📦 iOS 库已封装为 CocoaPods pod（`IUIAUTO.podspec`，已通过 lib lint）——宿主 App 三行代码接入
- ⚠️ 合成触控仅作用于**本 App 进程内**（非越狱 iOS 的沙箱限制，无法跨 App）

## 工作原理

```
Appium 客户端 ⇄ HTTP(W3C) ⇄ appium_bridge.js        W3C WebDriver 会话/元素/源码/手势/设备端点
                             ⇅ WebSocket(JSON) ⇄ IUAWebSocketClient   通信层：心跳看门狗/指数退避重连(1s→10s)
                                                  ⇅ IUACommandDispatcher 调度层：FIFO + 超时 + ID 去重 + 队列保护
                                                  ⇅ IUAEngine            总控：消息路由/动作注册/日志上报
     ┌──────────────┬──────────────┬──────────────────┬──────────────────┐
IUATouchSynthesizer IUATextSynthesizer IUAElementQuery IUAViewIntrospector IUAScreenshotService
(合成 UITouch 派发) (UIKeyInput 输入)  (Appium 定位/属性) (view 树查询)     (窗口/元素截图)
```

**触控合成**（`IUATouchSynthesizer`）：
1. 通过 `UITouch` 私有 setter（运行时探测 `_setPhase:`/`setPhase:`、`_setLocationInWindow:resetPrevious:`/`setLocationInWindow:` 等候选名，兼容不同 iOS 版本）写入真实的 location/phase/timestamp ivar；
2. 自定义 `UIEvent` 子类包装 touches（实现 `touchesForView:`/`touchesForGestureRecognizer:`/`_firstTouchForView:` 等查询方法）；
3. 对 `hitTest` 命中的 view 及其父链上所有 `UIGestureRecognizer` 派发 `touchesBegan/Moved/Ended`；
4. 时间推进用 `dispatch_after`（主 runloop 保持活动，识别器内部定时器正常工作），因此长按、滚动手势等均能真实触发。

这条路线与 KIF 测试框架同源，已在 iOS 26.5 模拟器上端到端验证（含 UIControl 事件、系统手势识别器完整路径）。

## 快速开始

### 测试人员（一条命令，浏览器操作）

```bash
./start.sh     # 自动：依赖检查 → 模拟器/App 就绪(缺失自动构建) → GUI 控制台 → 打开浏览器
```

打开后按页面顶部「🚀 快速上手」三步走：**确认连接 → 点画面直接操作 → 录制脚本回放**。
脚本编辑页自带「命令参考」，点击即插入命令模板，不需要背语法。

- 模拟器场景开箱即用（默认连 `ws://127.0.0.1:9800/ws`）
- 真机：App 顶部"控制服务器"卡片填 Mac 局域网地址（如 `ws://192.168.1.10:9800/ws`）→ 点"连接"
- 重启 GUI：再跑一次 `./start.sh`（端口被旧实例占用会自动接管）

### 开发人员

```bash
./build.sh     # 一键：生成工程 → 编译 → 安装到模拟器 → 启动 App
               # 自动处理 xcode-select 指向 CLT / xcodegen 缺失等环境问题
make test      # 端到端验证：demo 12 断言 + 录制回放 + CLI 脚本执行
make gui       # 等价 ./start.sh；其他目标见 Makefile
```

也可用 Xcode 打开 `IUIAuto.xcodeproj` 手动构建；**改动文件结构（新增/删除源文件）后**需 `xcodegen generate`（`./build.sh` 已自动处理）。真机部署：Xcode 选开发团队签名即可。

### 环境要求

macOS + Xcode（含 iOS 模拟器运行时）+ Node.js 18+。首次运行会自动安装 xcodegen（brew）与 ws（npm）。

## 面向测试人员：GUI 控制台（推荐入口）

零命令行操作的可视化工作台（`./start.sh` 即达），也可手动启动：

```bash
cd Tools && node gui_server.js [--takeover]
# 浏览器打开 http://localhost:9900
```

| 区域 | 功能 |
|---|---|
| 顶部状态栏 | App 连接状态、设备/系统/屏幕信息、录制中 ● REC 指示 |
| 左侧 · 实时画面 | App 实时截图（可开 3s 自动刷新）；**直接点击画面任意位置 = 对 App 执行点击**，坐标自动换算并回填 |
| 左侧 · 元素树 | 完整 view 层级（identifier/类型/文本）；点选元素自动填入操作面板 |
| 手动操作 | 点击/双击/长按（标识或坐标）、文本输入/清空、滑动表单，结果即时反馈 |
| 录制 | 一键开始/停止，App 手工操作自动转成可编辑 DSL，保存进脚本库 |
| 脚本 | 脚本库管理（保存/加载/删除）、DSL 编辑器、一键 ▶ 运行 |
| 报告 | 逐步 ✓/✗ 结果、PASS/FAIL 汇总、失败现场截图、**下载 JSON/JUnit XML** |
| 日志 | App 日志实时流 |

GUI 与 CLI（`mock_server.js`/`run_script.js`）共用 9800 端口，**同一时间只启动一个**。
端口被旧实例占用时会给出友好提示（含占用进程 pid 与处理指引），也可以 `--takeover` 自动接管：

```bash
node gui_server.js --takeover     # 自动结束本工具旧实例并接管端口（不会动其他程序）
```
脚本库存储在 `Tools/scripts/*.txt`，CLI 与 GUI 可共用同一批脚本。

## 性能监测（脚本运行期间的 CPU / 内存 / FPS / xctrace）

在 UI 自动化执行的同时观察被测 App 的性能，双数据源设计：

### 1. App 内采样（任何环境可靠，默认开启）

```bash
node run_script.js --perf 用例1.txt          # CLI：运行期间 0.5s 周期采样
```
GUI：脚本页勾选「性能监测」→ 运行结束后报告页直接显示性能摘要表。

报告示例：
```
── 性能摘要（App 内采样）─────────────────────
时长 4.0s / 8 点
CPU%       min 0.2 | avg 21.0 | p95 112.3 | max 112.3
系统CPU%   min 1.0 | avg 7.9 | p95 19.8 | max 19.8
物理内存MB min 24.5 | avg 31.0 | p95 32.0 | max 32.0
FPS        min 48 | avg 56.3 | p95 61 | max 61
```

数据来自 App 端 `IUAPerfSampler`（公开 mach API：`task_threads`+`thread_info` 算 CPU、
`TASK_VM_INFO` 的 `phys_footprint` 算内存、`CADisplayLink` 算 FPS），真机/模拟器均可用。
也可单独调用指令：`perf_start` / `perf_mark` / `perf_stop` / `perf_sample`（即时单点）。时间线最多保留 600 点，节点标记最多 256 个（名称最多 128 字符）；结果包含总采样数、丢弃计数和实际采样间隔。`perf_stop` 默认省略 timeline，但保留 marks。

### 2. xctrace 录制（深度分析，Instruments 可视化）

```bash
node run_script.js --xctrace 用例1.txt              # 默认 Time Profiler
node run_script.js --xctrace="Allocations" 用例1.txt # 指定模板
node run_script.js --perf --xctrace 用例1.txt        # 双数据源同时开启
```

- 测试运行期间自动 `xctrace record --attach`，结束后停止并保存 `.trace` 到 `Tools/traces/`
- trace 文件可直接拖入 Xcode Instruments GUI 做火焰图/内存曲线等深度分析
- 尽力导出摘要（`sysmon-process` 等 schema 的 CPU%/内存序列）
- **环境限制（实测）**：模拟器上 Activity Monitor 等服务不可用（真机专属）、Time Profiler 在部分
  环境 CLI 停止管线挂起——封装对此做了超时保护与**优雅降级**（记录原因、不阻塞测试）；
  真机部署时全模板预期可用
- GUI：脚本页勾选「xctrace 录制」，报告页显示 trace 路径与导出摘要

### 相关新增指令/能力

| 指令/DSL | 说明 |
|---|---|
| `perf_start` / `perf_mark` / `perf_stop` / `perf_sample` | App 内性能采样控制与脚本节点打标 |
| `性能开始` / `性能标记` / `性能结束` | DSL 性能控制：`性能开始 0.5`、`性能标记 提交完成` |
| `dismiss_keyboard`（DSL：`收起键盘`） | 收起软键盘（避免遮挡点击） |
| `tap_view` 自动滚动 | 元素不在可视区时自动 `scrollRectToVisible` 再点击，并带重试 |

## Appium / WebDriver 桥（标准客户端接入）

除自有 GUI/CLI 外，本工具内置 **W3C WebDriver / Appium 兼容 HTTP 桥**：

```bash
./start.sh                       # GUI 启动后桥自动在 http://localhost:4723
# 或独立启动（无 GUI）：
cd Tools && node appium_bridge.js --takeover
```

客户端用标准 Appium 方式连接即可：

```js
const driver = await remote({ hostname: '127.0.0.1', port: 4723, path: '/',
  capabilities: { platformName: 'iOS', 'appium:automationName': 'IUIAuto',
                  'appium:bundleId': 'com.iuiauto.example' } });
await (await driver.$('~btn.counter')).click();
console.log(await (await driver.$('~label.counter')).getText());   // Count: 1
```

- **支持**：session、`findElement(s)`、链式子元素、`element/active`、click/sendKeys/clear、
  text/attribute/rect/displayed/enabled/selected、element/window screenshot、page source XML、
  W3C Actions（tap/双击/长按/滑动/捏合/键盘）、implicit wait、orientation、clipboard、keyboard、
  alert、shake、performance_data、app_state/app_installed、`mobile:` 命令。
- **定位策略**：`accessibility id`、`name`、`label`、`text`、`class name`、`xpath`、
  `-ios predicate string`、`-ios class chain`（另兼容 `tag name` / `link text`）。
- **边界**：同一时间单会话；仅宿主 App 进程内；`terminateApp/backgroundApp/lock`、App 安装/文件传输、
  屏幕录制等进程级控制不支持（详见桥接文档）。

完整端点表、客户端示例、能力与边界见 **[APPIUM_BRIDGE.md](APPIUM_BRIDGE.md)**。

> 安全默认值：GUI HTTP 与 Appium 桥默认只监听 `127.0.0.1`；局域网访问 GUI 需 `GUI_HOST=0.0.0.0`，
> 远程 Appium 客户端需 `BRIDGE_HOST=0.0.0.0`。App 的 WebSocket（9800）仍监听所有网卡以支持真机。

### 元素级定位速查（GUI / DSL / 桥共用）

| 策略 | 示例 |
|---|---|
| accessibility id | `btn.counter` / `id=btn.counter` |
| label | `label=提交` |
| text | `text=Count: 1` |
| class name | `class=UIButton` |
| XPath | `xpath=//XCUIElementTypeButton[@name="btn.counter"]` |
| iOS predicate | `predicate=type == "XCUIElementTypeButton" AND label CONTAINS "点我"` |
| iOS class chain | ``chain=**/XCUIElementTypeButton[`name == "btn.counter"`]`` |
| 元素属性 | `name` / `label` / `value` / `type` / `rect` / `enabled` / `visible` / `xpath` … |

为防止畸形定位阻塞主线程，XPath / predicate / class chain 表达式限制为 16 KiB、64 层嵌套、128 个路径步骤；解析错误会截断超长输入，不会原样回显到响应中。

GUI「Appium」页可直接选择策略、输入值、查找并执行点击/读文本/截图/滚动；也可查看/下载 page source XML，并一键执行无障碍/可自动化性检查。

## 录制回放 + DSL 脚本（CLI 方式）

业务测试人员**不需要手写 JSON**。推荐工作流：

### 录制 → 生成脚本（一遍手工操作）

```bash
cd Tools
node run_script.js --record 用例1.txt
# App 连上后开始录制（App 顶部出现 ● REC 徽标）
# 在模拟器/真机上手工点击、滑动、输入……
# 操作完成后回到终端按回车 → DSL 脚本自动保存为 用例1.txt
```

生成的脚本长这样（语义化、可手工编辑）：

```
# IUIAuto 录制脚本（可手工编辑）
点击 btn.counter
点击 btn.counter
输入 field.input 录制内容测试
滑动 200 620 200 340   # slider.demo
```

在脚本里补充断言（点击/输入是录的，"验证"是写的）：

```
断言文本 label.counter 包含 Count: 4
断言存在 btn.submit
```

### 回放 → 出报告

```bash
node run_script.js 用例1.txt
# 逐步输出 ✓/✗，失败自动保存失败现场截图 fail.png
# 全部通过 exit code 0，可接入 CI
```

CI 可额外输出机器可读报告（失败时同样生成，包含重试次数、单步耗时、失败详情和性能摘要）：

```bash
node run_script.js --json-report=report.json --junit=report.xml 用例1.txt
# 解析失败也会生成 failed 报告；报告写入失败只告警，不改变原始 exit code
```

JSON 包含完整步骤、状态和性能数据；JUnit XML 使用标准 `testsuite/testcase/failure/skipped`，可直接接入 Jenkins、GitLab CI 等。报告采用原子写入，避免读到半成品。

调试时可用失败继续模式（单步失败记录后继续执行，整体仍判失败、exit 1）：

```bash
node run_script.js --continue 用例1.txt
```

执行器对单步内部异常（连接中断、非法正则、写盘失败、进度回调抛错）做隔离：该步记为失败并输出「执行异常: …」，再按重试/可选/必 fail 即停规则处理，报告照常生成；CLI 侧还有兜底，执行器整体抛错时同样输出 failed 报告而不是崩溃退出。

### DSL 命令速查（中文/英文等价）

| 中文 | 英文 | 示例 |
|---|---|---|
| 探活 | ping | `探活` |
| 收起键盘 | dismiss | `收起键盘` |
| 按键 回车/删除/字符 | key | `按键 回车`（不依赖键盘 UI 显示） |
| 点击 id 或 x y | tap | `点击 btn.counter` / `点击 201 314` |
| 双击 x y | dtap | `双击 201 314` |
| 长按 id或x y [秒] | press | `长按 btn.submit 1.0` |
| 输入 id 文本 | type | `输入 field.input 你好 世界` |
| 清空 id | clear | `清空 field.input` |
| 滑动 fx fy tx ty [秒] | swipe | `滑动 200 600 200 300 0.4` |
| 捏合 cx cy r1 r2 | pinch | `捏合 200 400 150 30` |
| 等待 秒 | wait | `等待 1`（队列等待，不卡 App UI） |
| 等待出现/消失 <标识> [秒] | wait_for | `等待出现 btn.submit 8` / `等待消失 loading 5`（默认 10s） |
| 等待显示/隐藏/可用/不可用 <标识> [秒] | wait_for | `等待显示 btn.submit 8` / `等待不可用 btn.submit 5` |
| 等待选中/取消选中/聚焦/失焦 <标识> [秒] | wait_for | `等待聚焦 field.input 5`；均支持任意定位表达式 |
| 等待文本 <定位> 包含/等于 <文本> [秒] | wait-text | `等待文本 label.counter 包含 Count: 2 8` |
| 等待属性 <定位> <属性> 包含/等于 <值> [秒] | wait-attr | `等待属性 id=slider.demo value 等于 50 5` |
| 上滑/下滑/左滑/右滑 [pt] [起点] | swipe | `上滑 400`、`下滑 300 btn.counter` |
| 滚动到 <标识> | scroll_to | `滚动到 label.row.12`（返回实际 `visible`，无法进入可视区会失败） |
| 滚动到顶 / 滚动到底 [定位] | scroll-to-top | `滚动到顶` / `滚动到顶 scroll.demo` |
| 断言外观 <名称> [阈值%] [像素容差] | assert-look | `断言外观 home 1.0 24`（首跑建基线；返回差异区域 diffRect） |
| 查找 <定位> | find | `查找 class=UISlider`（Appium 定位策略） |
| 断言属性 <定位> <属性> 包含/等于 值 | assert-attr | `断言属性 id=slider.demo value 等于 50` |
| 断言显示/隐藏/可用/不可用/选中 <定位> | assert-* | `断言显示 label=提交` |
| 断言未选中/聚焦/失焦 <定位> | assert-* | `断言聚焦 field.input` / `断言失焦 field.input` |
| 元素截图 <定位> [文件] | element-shot | `元素截图 xpath=... btn.png` |
| 页面源码 [文件] | source | `页面源码 source.xml` |
| 剪贴板 设置/获取 [文本] | clipboard | `剪贴板 设置 手机号` |
| 旋转 横屏/竖屏 | orientation | `旋转 横屏` |
| 键盘状态 / 应用状态 / 摇一摇 | device | `键盘状态` |
| 打开链接 <url> | open-url | `打开链接 https://example.com` |
| 弹窗 接受/关闭/文本 | alert | `弹窗 接受` |
| ${rand-N}/${ts}/${date}/${uuid} | 内置变量 | `输入 field.x 手机${rand-11}`（运行时替换，N 最大 256） |
| 提取变量 <名称> <定位> <属性> <正则> | extract-var | `提取变量 count label.counter text "Count: (\d+)"`；优先取第一捕获组 |
| 设置变量 <名称> <值> | set-var | `设置变量 prefix 订单`，后续用 `${prefix}-001` 引用 |
| 保存变量 <名称> <定位> [属性] | save-var | `保存变量 current label.counter text`，后续用 `${current}` 引用 |
| 计算变量 <名称> <表达式> | calc-var | `计算变量 total ${count} * 2 + 1`（`+ - * / %` 与括号，不使用 eval；除零/非数值失败） |
| 无障碍检查 [最大问题数] | accessibility-audit | `无障碍检查 50`（返回缺失名称、重复 id、隐藏元素和过小目标） |
| 断言值 <标识> 包含/等于 值 | assert-value | `断言值 slider.demo 等于 50`（slider/switch 值） |
| 可选 <单步命令> | optional | `可选 点击 btn.close`（失败记为跳过并继续，可与重试组合） |
| 重试 N [间隔秒] <单步命令> | retry | `重试 3 0.5 断言存在 btn.submit`（含首次最多 3 次） |
| 循环 N … 结束循环 | loop | `循环 5` / `结束循环`（N≤100、嵌套≤16、展开后≤10000 步） |
| 如果 <断言> … [否则如果 <断言> …] [否则 …] 结束如果 | if | `如果 断言存在 btn.next` / `否则如果 断言存在 btn.retry` / `否则 点击 btn.back` / `结束如果`（按顺序取第一个成立分支，报告汇总为一步） |
| 截图 [文件] | shot | `截图 demo.png` |
| 断言文本 id 包含/等于 文本 | assert-text | `断言文本 label.counter 包含 Count: 2` |
| 断言数量 <定位> 等于/至少/至多 N | assert-count | `断言数量 class=UIButton 至少 3` |
| 断言存在 id | assert-exists | `断言存在 btn.submit` |
| 断言不存在 id | assert-missing | `断言不存在 btn.deleted` |

单/双引号可包裹含空格的参数，反斜杠可转义引号；引号内的 `#` 和普通文本中的 `订单#123` 不会被截断，空白后的 `#` 仍表示行尾注释。未闭合引号会在解析阶段报错。

### 录制原理（可靠性说明）

录制钩子埋在两条**互斥**的事件路径上，真实操作与合成回放都能录且不会重复：

- 真实手指 → `UIWindow sendEvent:`（method swizzle，所有真实触控必经之路）
- 合成触控（回放指令）→ `IUATouchSynthesizer` 派发点

tap/长按/滑动按位移(≥14pt)与时长(≥0.45s)自动判定；输入通过 `UITextField/UITextView` 变更通知捕获，同一输入框连续按键合并为一步。最多保留 1000 步，超出部分计入 `droppedSteps`；`record_pause` 会清理未完成触控，暂停期间的点击和输入不会进入脚本。

## 指令协议（JSON over WebSocket）

### 下行（服务器 → App）：指令

```json
{ "id": "cmd-42", "action": "tap", "params": { "x": 100, "y": 200 }, "timeout": 10 }
```

| action | params | 说明 |
|---|---|---|
| `ping` | — | 探活，返回时间戳 |
| `app_info` | — | 设备/屏幕/Agent 信息 |
| `capabilities` | — | 定位策略、等待状态、功能标记及队列/录制/性能/截图限制；Appium 可用 `mobile: getAgentCapabilities` |
| `wait` | `seconds` (≤60) | 等待 |
| `tap` | `x`,`y` 或 `identifier` | 坐标/元素点击 |
| `tap_view` | `identifier` | 按 accessibilityIdentifier 点击 |
| `double_tap` | `x`,`y` | 双击 |
| `long_press` | `x`,`y`,`duration`(默认 0.8s) | 长按 |
| `swipe` | `fromX`,`fromY`,`toX`,`toY`,`duration`(默认 0.3s) | 滑动（线性插值步进） |
| `pinch` | `x`,`y`,`radiusFrom`,`radiusTo`,`duration` | 双指捏合 |
| `type_text` | `text`,`identifier?` | 输入文本（无 identifier 时输入到当前焦点） |
| `clear_text` | `identifier?` | 清空输入框 |
| `view_tree` | `maxDepth`? | 全窗口 view 树 JSON |
| `accessibility_audit` | `maxIssues?` | 缺失名称、重复 id、隐藏无障碍元素和过小点击目标审计；Appium 可用 `mobile: accessibilityAudit` |
| `element_info` | `identifier` | 单个元素信息（class/frame/text/…） |
| `find_elements` | `using`,`value`,`index?`,`limit?` | Appium 策略查元素；limit 默认 100、最大 500 |
| `find_element` | `using`,`value`,`index?` | 单个元素（找不到返回错误） |
| `element_action` | 定位 + `action` | click/double_click/long_click/send_keys/clear/get_text/get_attribute/get_rect/is_displayed/is_enabled/is_selected/screenshot/scroll_to/get_picker_selection/select_picker_row |
| `page_source` | `maxDepth?` | Appium page source XML |
| `element_screenshot` | 定位 + `quality?` | 元素截图 base64 |
| `active_element` | — | 当前 firstResponder 元素 |
| `dispatcher_status` | — | 即时查询执行中指令、排队 ID、队列容量和缓存结果数 |
| `connection_status` | — | 查询连接状态、地址、重连次数及心跳等待状态 |
| `cancel_command` | `commandId` | 即时取消尚未开始的指令；执行中指令返回 `executing` |
| `wait_for` / `wait_for_element` | 定位 + `state`/`timeout` | 等待 `appear/disappear/visible/hidden/enabled/disabled/selected/unselected/focused/unfocused` |
| `wait_for_attribute` | 定位 + `attribute`/`operator`/`expected`/`timeout`/`interval?` | 按 `equals`/`contains` 等待文本或任意属性；超时返回实际值 |
| `device_info` | — | 设备/App/屏幕/电池/方向/键盘等完整信息 |
| `orientation` | `orientation?` | 读取/设置方向（受宿主 Info.plist 限制） |
| `keyboard_state` | — | 键盘是否显示 |
| `clipboard_get` / `clipboard_set` | `text?` | 剪贴板读写 |
| `alert` | `action`=`get/accept/dismiss/set_text` + `text?` | UIAlertController 检测/接受/关闭/输入 |
| `open_url` | `url` | 打开 URL |
| `shake` | — | 摇一摇事件 |
| `app_state` | — | App 前后台状态 |
| `screenshot_compare` | `baseline` + `thresholdPercent?` + `pixelTolerance?` | 视觉对比，返回 diffPixels/diffRect；阈值 0~100、容差 0~255、图像最大 16MP |
| `screenshot` | `quality` 0小/1中/≥2原始 | 截图，返回 base64 PNG |
| `record_start` | — | 开始录制；重复调用幂等且不清空已有步骤 |
| `record_pause` / `record_resume` | — | 暂停/继续采集，保留已有步骤；暂停时 REC 徽标变橙色 |
| `record_stop` | — | 停止并返回 `{steps,count,stepLimit,droppedSteps,truncated}` |
| `record_cancel` / `record_status` | — | 取消录制 / 查询 recording、paused、步骤及丢弃计数 |
| `perf_start` | `interval?` | 开始采样，返回实际周期和标记上限 |
| `perf_mark` | `label` | 记录带时间、相对耗时和即时指标的节点标记 |
| `perf_stop` | `includeTimeline?` | 返回摘要、标记及丢弃计数；默认省略 timeline |
| `perf_sample` | — | 即时单点采样 |

### 上行（App → 服务器）

```json
{"type":"hello","agent":"IUIAuto","version":"0.4.0","environment":{…},"actions":[…]}   // 连接建立
{"type":"result","id":"cmd-42","ok":true,"data":{…},"error":null,"elapsed":0.064}      // 指令结果
{"type":"pong","timestamp":1760000000000}                                              // 应答 {"type":"ping"}
{"type":"log","level":1,"message":"…"}                                                 // 日志转发(Info 以上)
```

坐标均为 window 逻辑点（y 从顶部起算）。`identifier` 即控件的 `accessibilityIdentifier`。WebSocket 支持 JSON 文本帧与二进制帧，单帧上限 8 MiB；坐标、时长等数值参数拒绝 `NaN`/`Infinity`。带合法 `id` 但缺少/误写 `action`、或 `params` 非对象的指令会立即返回 `data.code=invalid_command`，不再等待超时；无法关联结果的缺失 `id` 消息仅记录并忽略。

调用方应保证指令 `id` 跨重连、跨客户端进程唯一。调度器最多保留 100 条待执行指令。执行中或排队中的重复 `id` 共享同一次执行结果；最近 128 条已完成指令会去重，小于 64 KiB 的结果可直接缓存重放，大结果不会为了重发而重复执行。`dispatcher_status`、`cancel_command` 与 `connection_status` 走独立控制通道，不会被长指令阻塞；取消仅适用于尚未开始的指令。WebSocket 每 20 秒发送心跳，10 秒未收到 pong 会关闭失效任务并自动重连；可用 `make test-network` 验证该场景。

## 项目结构

```
├── IUIAUTO.podspec              # CocoaPods 库定义（v0.4.0）
├── Sources/
│   ├── IUIAUTO.h                # 伞头
│   ├── Core/
│   │   ├── IUAWebSocketClient   # 通信层：心跳/重连/JSON 收发
│   │   ├── IUACommandDispatcher # 调度层：FIFO + 超时 + ID 去重 + 队列保护
│   │   ├── IUACommand(Result)   # 指令/结果模型
│   │   ├── IUAEngine            # 总控：路由 + 40+ 个动作注册（含 Appium 元素/设备能力）
│   │   ├── IUAConfiguration     # 服务器地址等配置(UserDefaults 持久化)
│   │   └── IUALogger            # 日志(可转发到服务器)
│   ├── Actions/
│   │   ├── IUATouchSynthesizer  # 触控合成（核心）
│   │   ├── IUARecorder          # 操作录制（暂停/恢复、步骤上限与丢弃计数）
│   │   ├── IUATextSynthesizer   # 文本输入(UIKeyInput)
│   │   ├── IUAElementQuery      # ★ Appium 定位策略/属性/XPath/page source XML
│   │   ├── IUAViewIntrospector  # view 树查询/定位
│   │   └── IUAScreenshotService # 窗口/元素截图 + 视觉差异区域
│   └── UI/                      # 悬浮状态条 / 配置页
├── Example/IUIAutoExample/      # 示例 App：Demo 控件（按钮/输入/滑块/列表/弹窗）
└── Tools/                       # 控制端（Node）
    ├── gui_server.js / gui.html # ★ GUI 控制台（含 Appium 元素/设备页；自动挂 4723 桥）
    ├── appium_bridge.js         # ★ W3C WebDriver / Appium 兼容 HTTP 桥
    ├── iua_webdriver_actions.js # ★ W3C Actions → 语义手势翻译
    ├── mock_server.js           # 控制服务器模拟器(交互/--demo 自动验证/rec 录制)
    ├── iua_dsl.js               # DSL 解析器 + 录制步骤→DSL 转换
    ├── iua_runner.js            # 脚本执行器共享模块(GUI/CLI 复用)
    ├── run_script.js            # 脚本执行器/录制器(断言+报告+exit code)
    ├── iua_report.js            # JSON / JUnit 报告生成与原子写入
    ├── appium_bridge_test.mjs   # Appium 桥单测（假 App，74 项）
    ├── appium_e2e_test.mjs      # Appium 桥 + 模拟器真实 E2E（80 项）
    ├── record_test.mjs          # 录制功能端到端自检（13 项）
    ├── heartbeat_test.mjs       # 心跳无 pong 自动重连专项
    ├── report_test.mjs          # 报告格式与边界回归
    └── scripts/                 # GUI/CLI 共享的脚本库
```

## 约束与风险说明

- **仅本 App 内**：非越狱 iOS 不允许跨进程注入触控（Apple 沙箱）。需要控制系统级界面时，可选方案为越狱设备（IOHIDEvent 注入，如 ZXTouch）或模拟器。
- **私有 API**：`UITouch` 的私有 setter 属私有 API，**不可上架 App Store**；本 App 仅适用于开发签名分发/内部自动化/测试场景。
- **版本兼容**：私有 setter 名称可能随 iOS 版本变化。实现已做"候选方法名运行时探测 + 多名回退"，并对未知方法调用打印告警日志（`IUASyntheticEvent 被请求未实现的方法`）——出现该日志说明需要为新 iOS 版本补充方法。
- **指令超时/取消**：超时后结果丢弃但触控序列可能仍在执行；`cancel_command` 只取消尚未开始的指令，不中断进行中的触控，避免留下半段手势。

## 已验证环境

- Xcode 26.6 / iOS 26.5 模拟器（iPhone 17 Pro）
- 指令链路端到端断言 12/12 通过：identifier 点击、坐标点击、计数联动、中文输入、提交联动、滑动滚动、截图、view 树导出
- 录制回放闭环 13/13 通过：暂停/恢复、重复 start 保护、合成操作录制（tap×2/type_text/swipe）→ DSL 生成 → 回放 + 动态计数断言
- 扩展边界压测 82/82 通过：通信、调度、等待、定位、视觉对比、性能标记及异常参数
- Appium 桥单测 74/74 通过（假 App：session/element/source/screenshot/W3C Actions/隐式等待/设备端点/mobile 命令）
- Appium 桥 + 模拟器 E2E 80/80 通过（真实 UIKit 点击、输入、弹窗、截图、picker、状态/属性等待、设备与文件端点）
- **WebdriverIO 真实客户端验证通过**（15/15）：会话、定位、输入、截图、手势、弹窗、设备管理与 Appium 桥闭环
- 心跳看门狗专项通过：禁用自动 pong 后自动重连；CocoaPods `pod lib lint` 通过

## Licenses

```
MIT License

Copyright (c) 2011-Present 0xFA709394

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
