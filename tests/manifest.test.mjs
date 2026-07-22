import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const manifest = JSON.parse(
  await readFile(new URL("../probe-extension/manifest.json", import.meta.url), "utf8")
);

test("uses Manifest V3 with a narrow permission set", () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ["storage"]);
  assert.equal(manifest.host_permissions, undefined);
});

test("injects only into YouTube and the local validation fixture", () => {
  assert.deepEqual(manifest.content_scripts[0].matches, [
    "https://www.youtube.com/*",
    "http://127.0.0.1/*"
  ]);
});
