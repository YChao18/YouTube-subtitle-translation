# YouTube 双语字幕助手

一个面向 Chrome 和 Microsoft Edge 的 YouTube 双语字幕扩展。它读取播放器正在显示的原始字幕，并调用浏览器内置的 `Translator` API 在本机生成译文，无需配置第三方翻译密钥。

当前版本：`0.1.0`

## 功能亮点

- 在 YouTube 播放器中显示“原文 + 翻译”，也可切换为仅原文或仅译文。
- 支持 13 种常用语言；具体语言组合是否可用由浏览器的本地翻译能力决定。
- 可调整字幕顺序、颜色、字号、字重、背景、透明度和最大宽度，并可直接拖动字幕定位。
- 提供可移动、可缩放的历史字幕面板，最多保留当前视频最近 200 条字幕。
- 自动适配 YouTube 单页导航、普通模式、剧院模式和播放器节点重建。
- 使用 Shadow DOM 隔离样式，翻译任务支持防抖、旧任务取消和 500 条 LRU 缓存。
- 设置保存在浏览器 `storage.sync` 中，支持 `Alt + Shift + B` 快速启用或暂停。
- 扩展只申请 `storage` 权限，内容脚本仅匹配 `https://www.youtube.com/*`。

## 快速开始

目前请从源码构建并加载开发版。准备 Node.js 22 或更高版本，然后执行：

```powershell
git clone https://github.com/YChao18/YouTube-subtitle-translation.git
cd YouTube-subtitle-translation
npm ci
npm run build
```

构建完成后，在浏览器的扩展管理页开启开发者模式并加载对应目录：

- Chrome：`.output\chrome-mv3`
- Edge：`.output\edge-mv3`

打开带字幕的 YouTube 视频、开启 YouTube 原始字幕，再按扩展弹窗提示下载并启用所选语言模型。首次下载必须由播放器内的真实点击触发。

完整安装、首次使用、设置说明、更新卸载和故障排查，请阅读 [使用文档](./USER_GUIDE.md)。

## 隐私说明

- 字幕文本只会交给浏览器内置的 `Translator` 接口处理；本项目代码不会把字幕上传到自建服务器。
- 首次使用某个语言组合时，浏览器可能联网下载并管理本地语言模型。
- 扩展设置通过浏览器的 `storage.sync` 保存；是否跨设备同步取决于浏览器及其账号设置。

## 开发命令

```powershell
npm run dev                 # Chrome 开发模式
npm run dev:edge            # Edge 开发模式
npm run typecheck           # TypeScript 类型检查
npm test                    # 单元测试与技术探针测试
npm run build               # Chrome + Edge 正式构建
npm run smoke:browsers      # 两端正式构建烟雾测试
npm run smoke:youtube       # 环境敏感的真实 YouTube 无头测试
npm run zip                 # 生成两端安装压缩包
npm run check               # 类型检查、测试和正式构建
```

## 项目结构

```text
entrypoints/                WXT 内容脚本、后台和弹窗入口
src/content/                字幕适配、翻译状态机、队列和覆盖层
src/shared/                 设置、语言和消息协议
tests/unit/                 MVP 单元测试
probe-extension/            技术验证阶段的最小扩展探针
scripts/                    Chrome/Edge 自动化验收脚本
fixtures/                   YouTube 风格字幕测试页面
```

## 当前边界

- 只支持桌面版 YouTube，且视频必须存在可显示的原始字幕。
- 源语言需要手动选择，尚未实现自动识别。
- 第一次下载语言模型可能需要几十秒到数分钟；暂时没有云翻译兜底。
- 浏览器不支持某个语言组合时，扩展仍会显示原文并给出错误提示。
- 页面注入的字幕不会进入浏览器原生画中画窗口。
- 真正的浏览器全屏模式仍建议进行人工视觉验收。

## 更多文档

- [使用文档](./USER_GUIDE.md)
- [技术验证报告](./TECHNICAL_VALIDATION.md)
- [MVP 开发验收报告](./MVP_DEVELOPMENT_REPORT.md)

欢迎通过 [Issues](https://github.com/YChao18/YouTube-subtitle-translation/issues) 报告问题或提出建议。

## 许可证

本项目基于 [MIT License](./LICENSE) 开源。
