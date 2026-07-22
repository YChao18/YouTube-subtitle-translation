import { defineConfig } from "wxt";

export default defineConfig({
  manifest: {
    name: "双语字幕助手",
    description: "在 YouTube 播放器中显示可定制的原文与本地翻译双语字幕。",
    permissions: ["storage"],
    commands: {
      "toggle-bilingual-subtitles": {
        suggested_key: {
          default: "Alt+Shift+B"
        },
        description: "开启或关闭双语字幕"
      }
    }
  }
});
