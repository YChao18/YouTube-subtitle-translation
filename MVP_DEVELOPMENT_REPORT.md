# 双语字幕助手 MVP 开发验收报告

- 日期：2026-07-21
- 版本：0.1.0
- 状态：MVP 核心功能完成
- 构建目标：Chrome MV3、Edge MV3

## 已完成

### 字幕与翻译

- `YouTubeCaptionAdapter` 读取 `.caption-window`、`.caption-visual-line` 和 `.ytp-caption-segment`。
- 同时监听 `childList` 与 `characterData`，逐词字幕稳定后再提交翻译。
- 页面内视频切换或播放器 DOM 被替换后自动重新挂载。
- Translator API 状态覆盖检查、不可用、待下载、下载中、就绪和错误。
- 首次 `Translator.create()` 由播放器内按钮的真实点击直接触发。
- 新字幕会取消旧翻译请求；已完成译文进入 500 条 LRU 缓存。

### 显示与设置

- 双语覆盖层位于 `.html5-video-player` 内部并使用开放 Shadow DOM。
- 可选择双语、仅译文或仅原文。
- 可调整语言、顺序、颜色、字号、字重、背景、透明度与最大宽度；字幕支持播放器内直接拖动并保存位置。
- 可选择是否隐藏 YouTube 原生字幕。
- 设置写入 `browser.storage.sync` 并实时同步到当前页面。
- 弹窗显示当前页面、字幕检测和翻译模型状态。
- `Alt + Shift + B` 可切换启用状态，工具栏徽标同步显示 `ON/OFF`。

## 自动化结果

### 类型与测试

| 检查 | 结果 |
|---|---:|
| TypeScript 严格类型检查 | 通过 |
| 正式 MVP 单元测试 | 8/8 |
| 技术验证回归测试 | 6/6 |
| Chrome/Edge 正式构建 | 通过 |

### 正式构建烟雾测试

Chrome for Testing 151 与 Edge 150 均完成以下 10 项检查：

1. 正式内容脚本注入。
2. Shadow DOM 字幕覆盖层渲染。
3. 原生字幕层替换。
4. Translator 状态反馈。
5. 增量字幕更新捕获。
6. 弹窗完整渲染。
7. 弹窗设置实时传播。
8. 停用后恢复原生字幕层。
9. YouTube SPA 播放器重新挂载。
10. 导航后的新字幕继续捕获。

结果：Chrome 10/10，Edge 10/10。

## 真实 YouTube 检查

正式构建已在真实 YouTube 视频页确认：

- 内容脚本进入页面。
- 覆盖层挂载在真实 `.html5-video-player` 节点内。
- 本地模型启用卡片正常显示。

隔离的无头 Chrome 配置在最终运行中没有加载出可用媒体字幕轨（`trackCount=0`），因此本轮没有把“正式构建自动捕获真实播放字幕”标记为自动化通过。技术验证阶段已经在普通 Chrome 的真实 YouTube 页面确认字幕选择器、动态字幕变化、视频切换和剧院模式。正式 MVP 发布前仍需用手动加载的扩展完成以下验收：

- 普通窗口中的真实双语翻译。
- 剧院模式下的位置与字号。
- 浏览器全屏进入、显示和退出恢复。
- 长视频连续播放 30 分钟的内存与延迟。

## 构建产物

```text
.output/chrome-mv3/
.output/edge-mv3/
```

两端 manifest 均为 MV3，仅申请 `storage` 权限，内容脚本范围为 `https://www.youtube.com/*`。
