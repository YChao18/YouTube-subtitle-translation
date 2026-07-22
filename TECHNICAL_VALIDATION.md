# 双语字幕扩展技术验证报告

- 日期：2026-07-21
- 状态：通过，可以进入 MVP 工程开发
- 工作区：本项目根目录

## 1. 验证结论

核心方案成立：Manifest V3 内容脚本可以在 Chrome 和 Edge 中监听 YouTube 风格字幕 DOM，经过防抖和去重后，将原文与译文渲染到播放器内部的 Shadow DOM 覆盖层。播放器 DOM 被替换后，覆盖层能够重新挂载。

本地翻译方案也成立，但有两个必须进入产品设计的约束：

1. 首次下载语言模型必须由真实用户手势触发，不能在页面载入时自动调用 `Translator.create()`。
2. 冷启动可能持续几十秒到数分钟，因此需要显示下载进度，并准备失败重试或云翻译兜底。

## 2. 验证环境

| 项目 | 版本 |
|---|---:|
| Node.js | 24.16.0 |
| 本机 Google Chrome | 150.0.7871.125 |
| Chrome for Testing | 151.0.7922.34 |
| Microsoft Edge | 150.0.4078.83 |

Chrome 137 以后，官方品牌版禁用了命令行 `--load-extension`；自动化扩展测试因此使用 Chrome for Testing。本机正常 Chrome 仍可通过 `chrome://extensions` 手动加载未打包扩展。参见 [Chromium Extensions 公告](https://groups.google.com/a/chromium.org/g/chromium-extensions/c/1-g8EFx2BBY)。

## 3. 真实 YouTube 页面验证

验证视频：

- `https://www.youtube.com/watch?v=o_XVt5rdpFY`
- 页面内切换目标：`https://www.youtube.com/watch?v=d0yGdNEWdn0`

观测结果：

- 字幕容器选择器：`.ytp-caption-window-container`。
- 字幕片段选择器：`.ytp-caption-segment`。
- 实际层次包含 `.caption-window`、`.captions-text`、`.caption-visual-line` 和 `.ytp-caption-segment`。
- 12 次、每 250ms 的连续采样中捕获到逐步变化的字幕文本，片段数在 1 和 2 之间变化，证明需要防抖、最新任务优先和过期翻译取消。
- YouTube 的字幕按钮无障碍标签显示“无法显示字幕”时，页面仍在正常渲染英文字幕。因此不能依赖按钮文案判断字幕是否可用，应以字幕节点或字幕轨元数据为准。
- 页面脚本中检测到 45 条字幕轨道，其中包含英语轨；但对临时签名 `timedtext` 地址进行独立读取时得到 200 空响应。该地址属于未公开、易变化的内部路径，不应作为 MVP 主通道。
- 页面内切换视频后，`video-id` 更新为 `d0yGdNEWdn0`，播放器恢复到 `readyState=4`，字幕容器重新出现且包含 2 个字幕片段。
- 剧院模式下 `ytd-watch-flexy[theater]` 生效，播放器约为 2537×1088，字幕容器仍连接在播放器中。
- 自动化控制环境未能真正进入浏览器全屏，因此全屏视觉验收仍需在 MVP 阶段进行一次人工测试。结构上覆盖层挂载在 `.html5-video-player` 内，与 YouTube 字幕容器处于同一全屏子树。

YouTube 官方 `captions.download` 要求调用者拥有视频编辑权限，不能作为任意公开视频的字幕来源。参见 [YouTube captions.download](https://developers.google.com/youtube/v3/docs/captions/download)。

## 4. MV3 扩展探针结果

探针覆盖以下检查：

1. 内容脚本注入。
2. 初始字幕捕获。
3. Shadow DOM 双语覆盖层渲染。
4. 逐词字幕只提交最终稳定文本。
5. 相同稳定字幕不重复提交。
6. 播放器替换后覆盖层重新挂载。
7. 页面内切换后的新字幕继续捕获。

| 浏览器 | 结果 | 检查 |
|---|---|---:|
| Chrome for Testing 151 | 通过 | 7/7 |
| Edge 150 | 通过 | 7/7 |

单元和静态测试：6/6 通过，包括字幕规范化、防抖、去重、Manifest V3 和最小权限范围。

## 5. Translator API 验证

### Edge 150

- 内容脚本中 `typeof Translator === "function"`。
- 英语到中文初始状态：`downloadable`。
- 无用户手势直接创建会话：返回 `NotAllowedError`。
- 真实点击按钮后：模型下载到 100%，翻译成功。
- 输出：`你好,世界。`
- 全新隔离配置冷启动：约 179 秒。

### Google Chrome 150

- 真实本地页面初始状态：`downloadable`。
- 真实点击后约 20 秒观测到下载进度 48.95%。
- 约 40 秒内达到 100% 并完成翻译。
- 输出：`你好,世界。`

### Chrome for Testing 151

- 内容脚本中 API 存在，状态为 `downloadable`。
- 无头临时配置 180 秒内停留在 `creating` 且没有进度事件。
- 真实 Chrome 随后成功，说明此结果应视为无头测试环境限制，而不是产品环境不可用。

Chrome 官方建议在首次模型下载时提供明确进度 UI，并允许混合架构在下载期间使用云端能力。参见 [Chrome 模型下载 UX 指南](https://developer.chrome.com/docs/ai/inform-users-of-model-download)；Edge 也明确支持在网站或浏览器扩展中使用本地 Translator API，参见 [Edge Translator API](https://learn.microsoft.com/en-us/microsoft-edge/web-platform/translator-api)。

## 6. 对 MVP 架构的修订

### 字幕捕获

- 保留 `YouTubeCaptionAdapter`，集中管理所有 YouTube 选择器。
- 主通道使用字幕 DOM，不使用临时 `timedtext` 地址。
- 监听字幕容器的 `childList` 和 `characterData`，不要长期观察整个页面的所有属性。
- 监听 `yt-navigate-finish`，并在播放器节点被替换后重新挂载。
- 以字幕文本本身作为事实来源，不依赖 CC 按钮的标签或按下状态。

### 翻译状态机

至少需要以下状态：

```text
unsupported → downloadable → downloading → available
                                  ↓             ↓
                                failed        translating
                                                  ↓
                                             translated
```

- 用户点击“启用本地翻译”后才允许触发模型下载。
- 在字幕播放前预热 `Translator` 会话。
- 下载期间字幕捕获继续运行，不阻塞播放器。
- 新字幕到来时取消已经过期的翻译任务，只保留最新任务。
- 如果目标是公开发行且要求首次使用立即可用，建议增加可选云翻译兜底；本地模型可用后自动切回本地。

### 显示层

- 覆盖层继续使用 Shadow DOM。
- 覆盖层必须挂载在 `.html5-video-player` 内，以便剧院和全屏模式共用坐标系。
- 插件关闭或页面切换时必须完整移除 host、observer 和翻译会话。

## 7. 仍需在 MVP 阶段验证

- 真正的浏览器全屏视觉效果与退出恢复。
- 自动生成字幕、直播字幕和无字幕视频提示。
- 英语以外语言对及简体/繁体中文选择。
- 长视频的内存、缓存上限和翻译延迟分位数。
- YouTube 更新选择器后的故障提示与适配器回归测试。
- 原生画中画窗口不承诺显示页面注入字幕。

## 8. 可重复运行命令

```powershell
npm test
npm run probe:chrome
npm run probe:edge
npm run probe:browsers
npm run probe:edge:translation
```

真实浏览器翻译探针：

```powershell
node scripts/serve-fixtures.mjs
```

然后打开 `http://127.0.0.1:4173/` 并点击 `Start translation probe`。
