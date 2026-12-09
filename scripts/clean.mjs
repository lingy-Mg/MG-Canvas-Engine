import { readdir, realpath, rm } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";

const { values } = parseArgs({ options: { native: { type: "boolean" } } });
const root = await realpath(fileURLToPath(new URL("../", import.meta.url)));
const outputs = [
  "dist", "coverage", "test-results", "playwright-report", ".pytest_cache",
  "scripts/__pycache__", "scripts/ai/__pycache__",
];
if (values.native) outputs.push("src-tauri/target", "src-tauri/gen/schemas");

for (const dir of ["scripts", "scripts/ai"]) {
  for (const entry of await readdir(resolve(root, dir), { withFileTypes: true })) {
    if (entry.isFile() && /\.py[co]$/.test(entry.name)) outputs.push(dir + "/" + entry.name);
  }
}

for (const output of outputs) {
  const path = resolve(root, output);
  let target;
  try {
    target = await realpath(path);
  } catch (error) {
    if (error.code === "ENOENT") continue;
    throw error;
  }
  const within = relative(root, target);
  if (!within || within === ".." || within.startsWith(".." + sep) || isAbsolute(within) || target !== path) {
    throw new Error("Refusing to remove redirected output: " + path);
  }
  await rm(path, { recursive: true, force: true, maxRetries: 3 });
}
