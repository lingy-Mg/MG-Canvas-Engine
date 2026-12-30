import { readFileSync } from "node:fs";

// Both origins use the same pinned trust root. The presence of a key on the
// build machine alone must never make a branch/fork artifact update-capable.
const { GITHUB_ACTIONS, GITHUB_REPOSITORY, GITHUB_REF_TYPE, MGCANVAS_UPDATE_PUBKEY: key } = process.env;
const pinned = readFileSync(new URL("../src-tauri/updater.pub", import.meta.url), "utf8").trim();
if (!/^untrusted comment: [^\r\n]+\r?\nRW[A-Za-z0-9+/]{54}\r?\n?$/.test(Buffer.from(pinned, "base64").toString("ascii"))) {
  throw new Error("Invalid src-tauri/updater.pub");
}
const binary = readFileSync(process.argv[2] === "-" ? 0 : process.argv[2]);
if (process.argv[3] !== undefined) {
  const { validateAndroidLibrary } = await import("./build-android.mjs");
  validateAndroidLibrary(binary, process.argv[3]);
}
const local = !GITHUB_ACTIONS && !GITHUB_REPOSITORY && !GITHUB_REF_TYPE;
const official = GITHUB_REPOSITORY === "lingy-Mg/MG-Canvas-Engine" && GITHUB_REF_TYPE === "tag";
if (official || local) {
  if ((official || key) && key !== pinned) throw new Error("Updater public key does not match src-tauri/updater.pub.");
  if (!binary.includes(pinned)) throw new Error("The native binary is missing the public channel key.");
} else if (key || binary.includes(pinned)) {
  throw new Error("Unexpected public update channel on a non-release CI build.");
}
