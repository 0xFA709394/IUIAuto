# IUIAuto × Appium：WebDriver 桥接指南

> 目标：让**标准 Appium 客户端**（WebdriverIO、Appium Python/Java client、CI 平台）直接驱动 IUIAuto，
> 而不需要改造成 IUIAuto 私有协议。
>
> HTTP 侧说 **W3C WebDriver / Appium 协议**，底层翻译为 IUIAuto App 的 WebSocket JSON 指令。
> iOS 端仍然**不依赖 XCUITest / WebDriverAgent**，操作在宿主 App 进程内完成。
>
> 已用 **WebdriverIO 真实客户端**验证：建会话 / `~` 定位 / click / setValue /
> getPageSource / takeScreenshot / performActions / getAlertText / sendAlertText / acceptAlert /
> queryAppState / isAppInstalled / getActiveElement / 链式子元素 / deleteSession 全部通过。
> 真实客户端回归脚本：`Tools/appium_client_test.mjs`（`make test-appium` 自动执行，
> 覆盖元素链式操作 / W3C Actions 链式手势 / `mobile:` executeScript 命令族）。

---

## 1. 快速开始

### 方式 A：与 GUI 控制台一起启动（推荐）

```bash
./start.sh
# GUI 控制台:  http://localhost:9900
# Appium 桥:   http://localhost:4723
```

`gui_server.js` 会自动在 4723 启动桥，并与 GUI 共用同一条 App 连接（App 仍连 9800）。

### 方式 B：独立启动桥（无 GUI / CI）

```bash
cd Tools
node appium_bridge.js --takeover
# [appium-bridge] App 连接端口 ws://0.0.0.0:9800/ws
# [appium-bridge] WebDriver 端点: http://127.0.0.1:4723
```

- `--takeover`：端口被本工具旧实例占用时自动接管
- `BRIDGE_PORT=4723 APP_PORT=9800 node appium_bridge.js` 自定义端口
- App 未启动时桥会等待；15 秒后尝试自动拉起模拟器 App

### 能力（Capabilities）

```json
{
  "platformName": "iOS",
  "appium:automationName": "IUIAuto",
  "appium:deviceName": "iPhone",
  "appium:bundleId": "com.iuiauto.example"
}
```

`POST /session` 返回的 capabilities 还会包含 `appium:platformVersion`、`appium:deviceModel`、
`appium:appVersion`、`appium:elementStrategies` 等。`appium:automationName` 固定回写为 `IUIAuto`。
`appium:orientation`（`PORTRAIT`/`LANDSCAPE`）建会话时即生效（尽力而为，失败不阻塞）。
`appium:forceAppLaunch: true` 建会话时重启宿主 App（阻塞至重连完成）；`appium:newCommandTimeout`
（秒，默认 300）空闲自动结束会话（触发 `unexpectedShutdown` 事件，0 = 禁用）。

> `appium:udid`（或环境变量 `IUA_UDID`）：指定目标模拟器。宿主侧设备管理（App 生命周期/
> 安装/文件/录屏）只在模拟器上可用；未显式指定 udid 时按 App 上报的机型自动判断，
> 恰好一台模拟器 booted 时自动选中，多台时必须指定。

> 旧式 JSON Wire 的 `desiredCapabilities` 也兼容；W3C 的 `capabilities.alwaysMatch/firstMatch` 优先。

---

## 2. 客户端示例

### WebdriverIO

```js
import { remote } from 'webdriverio';

const driver = await remote({
  hostname: '127.0.0.1',
  port: 4723,
  path: '/',
  capabilities: {
    platformName: 'iOS',
    'appium:automationName': 'IUIAuto',
    'appium:deviceName': 'iPhone Simulator',
    'appium:bundleId': 'com.iuiauto.example',
  },
});

const counter = await driver.$('~btn.counter');       // accessibility id
await counter.click();
console.log(await driver.$('~label.counter').getText()); // Count: 1

const field = await driver.$('//XCUIElementTypeTextField[@name="field.input"]');
await field.setValue('你好 Appium');
console.log(await driver.getPageSource());            // XCUITest 风格 XML
await driver.deleteSession();
```

### Appium Python Client

```python
from appium import webdriver
from appium.options.common.base import AppiumOptions

options = AppiumOptions()
options.set_capability("platformName", "iOS")
options.set_capability("appium:automationName", "IUIAuto")
options.set_capability("appium:bundleId", "com.iuiauto.example")

driver = webdriver.Remote("http://127.0.0.1:4723", options=options)
driver.find_element("accessibility id", "btn.counter").click()
print(driver.find_element("accessibility id", "label.counter").text)

from selenium.webdriver.common.actions.action_builder import ActionBuilder
from selenium.webdriver.common.actions.pointer_input import PointerInput
actions = ActionBuilder(driver, mouse=PointerInput("touch", "finger"))
actions.pointer_action.move_to_location(200, 320)
actions.pointer_action.click()
actions.perform()

driver.quit()
```

### curl（协议调试）

```bash
curl -s http://127.0.0.1:4723/status
curl -s -X POST http://127.0.0.1:4723/session \
  -H 'Content-Type: application/json' \
  -d '{"capabilities":{"alwaysMatch":{"platformName":"iOS","appium:automationName":"IUIAuto"}}}'

curl -s -X POST http://127.0.0.1:4723/session/<SID>/element \
  -H 'Content-Type: application/json' \
  -d '{"using":"accessibility id","value":"btn.counter"}'
```

---

## 3. 支持的定位策略

| `using` | 说明 | 示例 value |
|---|---|---|
| `accessibility id` / `id` | accessibilityIdentifier | `btn.counter` |
| `name` | 标识或可访问标签 | `btn.counter` / `提交` |
| `label` | 可访问标签（无标签时回退文本/占位符） | `提交` |
| `text` | 可见文本 | `Count: 1` |
| `class name` | UIKit 类名或 XCUIElementType | `UIButton` / `XCUIElementTypeButton` |
| `xpath` | XCUITest 风格 XPath 子集 | `//XCUIElementTypeButton[@name="btn.counter"]` |
| `-ios predicate string` | NSPredicate 属性过滤 | `type == "XCUIElementTypeButton" AND label CONTAINS "点我"` |
| `-ios class chain` | XCUITest class chain 子集 | `**/XCUIElementTypeButton[\`name == "btn.counter"\`]` |
| `tag name` | 映射为 `class name`（兼容 Selenium 习惯） | `XCUIElementTypeButton` |
| `link text` / `partial link text` | 映射为 label 精确/包含（兼容 Selenium 习惯） | `提交` |

XPath / predicate / class chain 表达式限制为 16 KiB、64 层嵌套、128 个路径步骤；超限返回 `invalid selector`，错误内容不会原样回显超长表达式。

元素属性（`GET .../attribute/:name`）支持：
`name`、`label`、`value`、`text`、`identifier`、`type`、`class`、`enabled`、`visible`、
`displayed`、`accessible`、`selected`、`focused`、`index`、`rect`、`x`、`y`、`width`、`height`、`xpath`、`placeholder`。

---

## 4. 已实现端点

### 会话 / 元素

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/status` | 桥状态 |
| POST | `/session` | 创建会话 |
| DELETE | `/session/:id` | 结束会话 |
| GET | `/session/:id` | 当前 capabilities |
| POST | `/session/:id/element` | 查找单个元素 |
| POST | `/session/:id/elements` | 查找多个元素 |
| GET | `/session/:id/element/active` | 当前焦点元素 |
| POST | `/session/:id/element/:eid/element` | 在父元素下查找子元素 |
| POST | `/session/:id/element/:eid/elements` | 在父元素下查找多个子元素 |
| POST | `/session/:id/element/:eid/click` | 点击 |
| POST | `/session/:id/element/:eid/value` | 输入文本 |
| POST | `/session/:id/element/:eid/clear` | 清空 |
| GET | `/session/:id/element/:eid/text` | 文本 |
| GET | `/session/:id/element/:eid/name` | name |
| GET | `/session/:id/element/:eid/rect` | 矩形 |
| GET | `/session/:id/element/:eid/displayed` | 是否显示 |
| GET | `/session/:id/element/:eid/enabled` | 是否可用 |
| GET | `/session/:id/element/:eid/selected` | 是否选中 |
| GET | `/session/:id/element/:eid/screenshot` | 元素截图（base64） |
| GET | `/session/:id/element/:eid/attribute/:name` | 属性 |
| GET | `/session/:id/element/:eid/property/:name` | 属性（同 attribute） |
| GET | `/session/:id/element/:eid/location` / `location_in_view` | 左上角坐标（JSON Wire 兼容） |
| GET | `/session/:id/element/:eid/size` | 尺寸（JSON Wire 兼容） |
| GET | `/session/:id/element/:eid/equals/:other` | 两句柄是否同一元素（JSON Wire 兼容） |
| GET | `/session/:id/element/:eid/computedlabel` / `computedrole` | W3C ARIA 兼容（label / 元素类型） |

### 页面 / 手势 / 会话配置

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/session/:id/source` | 页面源码 XML |
| GET | `/session/:id/screenshot` | 窗口截图（base64） |
| POST | `/session/:id/actions` | W3C Actions（单指/双指/键盘） |
| DELETE | `/session/:id/actions` | 释放手势（no-op） |
| POST | `/session/:id/keys` | 对焦点输入文本（JSON Wire 兼容，支持 `\uE00x` 特殊键） |
| POST | `/session/:id/touch/perform` | Appium TouchAction 单指链（tap/press/longPress/moveTo/wait/release） |
| POST | `/session/:id/touch/multi/perform` | Appium TouchAction 多指链（两指自动合成 pinch/双指滑动） |
| POST | `/session/:id/timeouts` | 隐式/页面/脚本超时 |
| POST | `/session/:id/timeouts/implicit_wait` | 隐式等待 |
| GET | `/session/:id/window/rect` | 窗口尺寸 |
| GET | `/session/:id/window/handles` | 窗口句柄 |
| GET/POST | `/session/:id/window` | 当前窗口 |
| GET/POST | `/session/:id/url` | 读取 bundleId / 打开 URL |
| GET/POST | `/session/:id/orientation` | 方向读取/设置 |
| GET/POST | `/session/:id/context[s]` | `NATIVE_APP` 上下文 |
| POST | `/session/:id/execute/sync` | `mobile:` 命令 |

### Appium 设备端点

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/session/:id/appium/device/shake` | 摇一摇 |
| POST | `/session/:id/appium/device/hide_keyboard` | 收起键盘 |
| GET/POST | `/session/:id/appium/device/is_keyboard_shown` | 键盘状态 |
| GET/POST | `/session/:id/appium/device/system_time` | 设备时间 |
| GET/POST | `/session/:id/appium/device/battery_info` | 电量 |
| POST | `/session/:id/appium/device/set_clipboard` | 写剪贴板 |
| GET/POST | `/session/:id/appium/device/get_clipboard` | 读剪贴板 |
| POST | `/session/:id/appium/device/delete_clipboard` | 清空剪贴板 |
| POST | `/session/:id/appium/device/activate_app` | 拉起 App 到前台（任意 bundleId） |
| POST | `/session/:id/appium/device/terminate_app` | 结束 App（任意 bundleId） |
| POST | `/session/:id/appium/device/background_app` | 切后台 `{seconds}` 后自动拉回 |
| POST | `/session/:id/appium/device/app_state` | App 状态（1/3/4，WebdriverIO 标准路径） |
| POST | `/session/:id/appium/device/query_app_state` | 同上（别名） |
| POST | `/session/:id/appium/device/app_installed` | 任意 App 是否安装 |
| POST | `/session/:id/appium/device/install_app` | 安装 `{appPath}`（宿主 .app 路径） |
| POST | `/session/:id/appium/device/remove_app` | 卸载 `{appId}` |
| POST | `/session/:id/appium/device/push_file` | 写文件 `{path, payload(base64)}` |
| POST | `/session/:id/appium/device/pull_file` | 读文件 → base64 |
| POST | `/session/:id/appium/device/pull_folder` | 打包目录 → base64 zip |
| POST | `/session/:id/appium/start_recording_screen` | 开始录屏（同一会话一路） |
| POST | `/session/:id/appium/stop_recording_screen` | 停止录屏 → base64 mp4 |
| POST | `/session/:id/alert/accept|dismiss` | W3C 标准弹窗接受/关闭 |
| GET/POST | `/session/:id/alert/text` | W3C 标准弹窗文本/设置文本 |
| POST | `/session/:id/appium/alert/accept|dismiss` | Appium 别名（同上） |
| GET/POST | `/session/:id/appium/alert/text` | Appium 别名（同上） |
| GET/POST | `/session/:id/appium/settings` | Appium settings（`screenshotQuality` 0/1/2 对窗口/元素截图实时生效；`snapshotMaxDepth` 限制 page_source 层级） |
| GET/POST | `/session/:id/appium/events` | Appium Events API（事件名→时间戳数组；POST 按 `events` 名称过滤） |
| GET | `/events` | 服务器级事件（serverStarted / sessionRequested/Started/Deleted / commandError / unexpectedShutdown） |
| GET | `/session/:id/log/types` | `['syslog']` |
| POST | `/session/:id/log` | Appium getLogs：App 流式日志增量返回（server 侧需把 App 的 log 消息转发给 `bridge.pushAppLog`；独立桥与 GUI 已内置） |
| GET/POST/DELETE | `/session/:id/location` | 模拟地理位置（宿主 `simctl location set/clear`，仅模拟器；GET 返回最近一次设置） |
| GET | `/session/:id/appium/device/system_bars` | 状态栏高度（App device_info 上报） |
| POST | `/session/:id/appium/compare_images` | Appium images 插件端点对齐（同 `mobile: compareImages`） |
| GET/POST | `/session/:id/window/position` / `/window/maximize` | W3C 补齐（位置固定 0,0；maximize 返回当前尺寸） |
| POST | `/session/:id/appium/performance_data` | App 内性能单点采样 |

---

## 5. W3C Actions 支持情况

| 手势 | 翻译 |
|---|---|
| 单指 tap | `tap` |
| 双 tap（间隔 <600ms、点位接近） | `double_tap` |
| 按住 ≥450ms 不动 | `long_press` |
| 单指滑动 | `swipe` |
| 双指距离变化 | `pinch` |
| 双指平移 | 用两指中点近似 `swipe`（当前合成触控以单指/双指 pinch 为主） |
| 键盘 keyDown | `press_key`（Enter/Backspace/Tab/Escape/普通字符） |
| `origin` | `viewport` / `pointer` / 元素句柄（元素中心 + offset） |

---

## 6. mobile: 命令

`POST /session/:id/execute/sync`，`script` 形如 `mobile: tap`：

| 命令 | 主要参数 |
|---|---|
| `mobile: tap` / `doubleTap` / `touchAndHold` | `element` 或 `x,y`、`duration` |
| `mobile: swipe` / `scroll` | `element?`、`direction`、`distance`；scroll 另支持 XCUITest 语义：`name`/`predicateString`/`toVisible` 循环滚动直到目标可见（返回元素句柄，`direction` 为滚动方向，与 swipe 的手指方向相反） |
| `mobile: pinch` | `element?`、`scale` |
| `mobile: dragFromToForDuration` | `fromX,fromY,toX,toY,duration`（元素内相对坐标） |
| `mobile: scrollToElement` / `scrollToVisible` | `element` |
| `mobile: scrollToTop` / `scrollToBottom` | `element?`（缺省取首个 UIScrollView） |
| `mobile: alert` | `action: accept/dismiss/getText/setText`、`text` |
| `mobile: getPasteboard` / `setPasteboard` / `deletePasteboard` | `text` |
| `mobile: getClipboard` / `setClipboard` / `clearClipboard` | Appium 官方剪贴板命令名（同 pasteboard） |
| `mobile: setPermission` / `resetPermission` | `service`（simctl 服务名）、`state: granted/denied/reset`、`bundleId?`；权限变更可能杀掉运行中的 App（当前 App 会自动等重连） |
| `mobile: getAppStrings` | `language?`、`bundleId?` → `{language, strings}`（读 App bundle 的 Localizable.strings，宿主侧 plutil 解析） |
| `mobile: activeElement` / `source` / `deviceInfo` / `keyboardShown` | — |
| `mobile: getAgentCapabilities` | 返回 Agent 定位策略、等待状态、功能标记与实际限制值 |
| `mobile: accessibilityAudit` | `maxIssues?`；返回无障碍问题、定位、建议与截断统计 |
| `mobile: waitForElement` | 定位或 `element` + `state`/`timeout`/`interval`；等待元素状态 |
| `mobile: waitForAttribute` | 定位或 `element` + `attribute`/`operator`/`expected`/`timeout`；等待属性匹配 |
| `mobile: orientation` / `setOrientation` | `orientation` |
| `mobile: viewportScreenshot` | — |
| `mobile: performanceData` / `startPerfRecord` / `stopPerfRecord` | — |
| `mobile: getDeviceTime` / `batteryInfo` / `queryAppState` | — |
| `mobile: activateApp` / `terminateApp` / `backgroundApp` | `bundleId?`（缺省当前 App）、`seconds` |
| `mobile: installApp` / `removeApp` / `isAppInstalled` | `app`（宿主 .app 路径）、`appId`、`bundleId` |
| `mobile: pushFile` / `pullFile` / `pullFolder` | `path`、`payload|data` |
| `mobile: startRecordingScreen` / `stopRecordingScreen` | —（停止返回 base64 mp4） |
| `mobile: setAppearance` / `getAppearance` | `style: light/dark`（宿主 simctl，仅模拟器） |
| `mobile: setReduceTransparency` / `getReduceTransparency` | `enabled: bool`（宿主 simctl `ui increase_contrast`，仅模拟器） |
| `mobile: compareImages` | `firstImage`（基线 PNG base64）、`options.threshold`（0~1 相似度阈值自动换算为差异百分比，>=1 视为百分比）；返回 `{pass, diffPercent, …}`（App images 插件同名命令） |
| `mobile: hideKeyboard` | `key?`（给 key 时用按键收起，如 `return`） |
| `mobile: keys` | `keys: [...]`（逐键输入，支持 `\uE00x` 特殊键） |
| `mobile: openURL` / `mobile: type` | `url` / `text`（type 对焦点元素输入） |
| `mobile: getAlertButtons` / `selectAlertButton` | 弹窗按钮数组 / `buttonLabel` 按标题点击指定按钮（App 内 tapView 派发） |
| `mobile: viewportRect` | `{left, top, width, height}`（safeAreaInsets + 状态栏计算） |
| `mobile: swipeFromElementToElement` | `startElement`、`endElement` 句柄（中心点连线滑动） |
| `mobile: launchApp` | 重启/启动 App：`arguments`（启动参数）、`environment`（SIMCTL_CHILD 注入）、`bundleId?`；当前 App 重启后自动等重连 |
| `mobile: setStatusBars` / `resetStatusBar` | 状态栏伪造：`time/batteryLevel(0-100)/batteryState/wifiBars(0-3)/cellularBars(0-4)/dataNetwork/operatorName`（宿主 `simctl status_bar override/clear`，仅模拟器） |
| `mobile: addMedia` | 注入照片/视频到模拟器相册：`files: [{payload(base64), ext} | {path}]`（宿主 `simctl addmedia`） |
| `mobile: activeAppInfo` | 当前 App `{bundleId, name, appVersion}` |
| `mobile: getStatusBars` | 读取当前状态栏覆盖（`simctl status_bar list` 解析，仅模拟器） |
| `mobile: selectPickerWheelValue` | 选择轮换行：`element`、`order: next/previous/first`、`offset?`（自动滚到完整可见后滑动；Demo `picker.wheel` 演示面） |
| `mobile: setGeoLocation` / `getGeoLocation` | 位置端点的命令别名（跨平台套件兼容） |
| `mobile: shake` | — |

**明确不支持**（进程内 Agent 的边界）：
`lock`/`unlock`/`isLocked`、`pressKeyCode`（Android）、`startActivity`（Android）、
`enrollBiometrics`/`sendBiometricMatch`（本机 Xcode 无 `simctl biometry`）、
`clearKeychains`（本机 `simctl privacy` 无 keychain 服务）。
App 管理 / 文件 / 录屏 / 权限 / 外观已通过宿主 `xcrun simctl` 支持（见下节，仅模拟器）。

> `mobile: tap`/`doubleTap`/`touchAndHold` 在同时提供 `element` 时，`x`/`y` 按“相对元素左上角”处理；
> `mobile: dragFromToForDuration` 的四个坐标同样按元素相对坐标平移。
>
> JSON Wire `touch/perform`（TouchAction）坐标语义与 Appium 一致：无 `element` 为绝对坐标，
> 带 `element` 时 `x`/`y` 相对元素左上角（缺省取元素中心）；链会被翻译为 tap/double tap/
> long press/swipe/pinch 语义手势。

---

## 7. 宿主侧设备管理（仅模拟器）

桥跑在 macOS 宿主上，参考 Appium XCUITest driver 把“进程外”能力通过 `xcrun simctl` 补齐
（实现见 `Tools/iua_simctl.js`）：

| 能力 | 语义 |
|---|---|
| `activateApp` / `terminateApp` | 任意 bundleId；对未运行的 App terminate 也算成功（Appium 语义） |
| `backgroundApp(seconds)` | terminate → 等待 → 重新 launch；当前 App 会自动等 WS 重连 |
| `queryAppState` | 其他 App：`3`（后台运行）/`1`（未运行）；当前 App 走进程内精确值（4 等） |
| `isAppInstalled` / `installApp` / `removeApp` | `listapps` / `install` / `uninstall` |
| `pushFile` / `pullFile` / `pullFolder` | `@bundleId/相对路径` → App 数据容器；或绝对路径；pullFolder 返回 zip base64 |
| `startRecordingScreen` / `stopRecordingScreen` | `simctl io recordVideo`；同一会话一路；stop 返回 mp4 base64；会话结束自动收尾 |
| `mobile: setAppearance` / `getAppearance` | `simctl ui appearance light/dark`（Appium 外观命令） |
| `mobile: setPermission` / `resetPermission` | `simctl privacy grant/revoke/reset`（服务名与 XCUITest 一致；本机无 `camera`/keychain 服务） |
| `mobile: getAppStrings` | `simctl get_app_container … app` + plutil 解析 Localizable.strings |

约束：

- **UDID 解析**：`appium:udid` capability / `IUA_UDID` 环境变量显式指定；否则要求恰好一台
  booted 模拟器（0 台报错、多台要求指定）。
- **真机**：App 上报机型为真机（`iPhone17,1` 等）且未显式给 udid 时，上述端点返回
  `unsupported operation`；`activateApp`（当前 App）、`isAppInstalled`/`app_state` 保持
  原降级语义（true / false / 0）。
- **文件安全**：`@bundleId/…` 路径 resolve 后必须仍在数据容器内（防穿越）；单文件/目录
  传输上限 64MB，读取前先校验文件大小。
- **录屏**：`recordVideo` 需要 SIGINT 优雅结束才有可用的 mp4（内部已处理）；启动失败会清理状态，
  停止支持 SIGINT → SIGTERM → SIGKILL 升级且幂等。`timeLimit`/`remotePath` 等选项暂不支持，静默忽略。

示例（WebdriverIO）：

```js
await driver.execute('mobile: pushFile', [{
  path: '@com.iuiauto.example/Documents/seed.json',
  data: Buffer.from('{"v":1}').toString('base64'),
}]);

await driver.startRecordingScreen();        // 开始录屏
await driver.$('~btn.counter').click();
const mp4 = await driver.stopRecordingScreen();  // base64 mp4
require('fs').writeFileSync('demo.mp4', Buffer.from(mp4, 'base64'));

await driver.backgroundApp(2);              // 切后台 2s 后拉回，自动等重连
```

---

## 8. 边界与排错

- **单会话**：一个 App 连接同一时间只允许一个 WebDriver session；先 `DELETE /session/:id` 再建新会话。
- **仅宿主 App**：所有元素/截图/源码来自 IUIAuto 所在 App 进程；无法自动化其他 App。
- **旋转**：设置方向受宿主 App `Info.plist` 支持的方向限制；返回值为实际方向。
- **键盘**：模拟器/硬件键盘下没有键盘 window 时，有输入焦点仍返回 `is_keyboard_shown=true`（逻辑键盘）。
- **截图**：窗口截图来自 keyWindow，元素截图通过视图层级渲染。
- **端口冲突**：GUI 与独立桥不能同时占用 9800；`--takeover` 可接管旧实例。
- **App 未连接**：`POST /session` 返回 500 `session not created`；检查 App 是否启动、地址是否 9800。
- **元素失效**：页面变化后旧句柄会返回 `stale element reference`，重新 find 即可。
- **视觉对比**：`mobile: compareImages` 支持 `options.pixelTolerance`（0~255，默认 24）；结果包含 `diffPixels`、`diffRect`，基线或当前图限制为 16MP。
- **Picker**：`selectPickerWheelValue` 先执行真实滑动，并读取原生选中行校验；未到达目标行时使用 `select_picker_row` 确定性兜底，避免惯性导致跨轮次不稳定。
- **XPath/class chain 索引**：`[n]` 当前按全局匹配结果取第 n 个，不是严格的“每个父节点下第 n 个”；复杂层级建议使用唯一 identifier/name 或完整路径。
- **HTTP 请求保护**：JSON 请求体最大 16MB，超限返回结构化 413；畸形 JSON 返回 400。请求头/请求体接收分别限制为 10s/30s，GUI 浏览器 WebSocket 单条消息最大 2MB。
- **WebDriver 监听地址**：默认只绑定 `127.0.0.1`（`BRIDGE_HOST` 可改）；GUI 默认 `GUI_HOST=127.0.0.1`。
- **App WebSocket**：9800 仍监听所有网卡以支持真机；当前无鉴权，请只在可信网络使用。
