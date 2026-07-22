import { defineContentScript } from "wxt/utils/define-content-script";
import { browser } from "wxt/browser";
import { SubtitleController } from "../src/content/subtitle-controller";
import { loadSettings } from "../src/shared/storage";

export default defineContentScript({
  matches: ["https://www.youtube.com/*"],
  runAt: "document_idle",
  async main(ctx) {
    const controller = new SubtitleController(await loadSettings());
    const messageListener = (message: unknown) => controller.handleMessage(message);
    browser.runtime.onMessage.addListener(messageListener);
    controller.start();

    ctx.onInvalidated(() => {
      browser.runtime.onMessage.removeListener(messageListener);
      controller.stop();
    });
  },
});
