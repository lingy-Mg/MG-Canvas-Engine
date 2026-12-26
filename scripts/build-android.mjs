import { run } from "@tauri-apps/cli";

export function androidBuildArgs(target) {
  if (target !== "aarch64" && target !== "x86_64") throw new Error("Expected aarch64 or x86_64");
  return ["android", "build", "--ci", "--apk", "--split-per-abi", "--target", target, "--", "--locked"];
}

if (import.meta.main) {
  if (process.argv.length !== 3) throw new Error("Use npm run android:build or npm run android:build:emulator");
  // Only local installs reuse the developer's Android certificate. CI signs in a separate job.
  process.env.MG_CANVAS_LOCAL_APK = "1";
  await run(androidBuildArgs(process.argv[2]), "npm run tauri");
}
