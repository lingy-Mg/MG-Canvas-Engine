import { readFileSync } from "node:fs";

// Check each native executable after packaging, including each ABI provided on stdin.
const { GITHUB_REPOSITORY, GITHUB_REF_TYPE, MGCANVAS_UPDATE_PUBKEY: key } = process.env;
const binary = readFileSync(process.argv[2] === "-" ? 0 : process.argv[2]);
if (GITHUB_REPOSITORY === "lingy-Mg/MG-Canvas-Engine" && GITHUB_REF_TYPE === "tag") {
  if (!key || !binary.includes(key)) throw new Error("Release binary is missing the validated updater public key.");
} else if (key) {
  throw new Error("Only official release builds may embed the updater public key.");
}
