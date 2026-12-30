mod update_channel;

fn setting(name: &str) -> String {
    println!("cargo:rerun-if-env-changed={name}");
    std::env::var(name).unwrap_or_default()
}

fn main() {
    use update_channel::Build;

    println!("cargo:rerun-if-changed=updater.pub");
    println!("cargo:rustc-check-cfg=cfg(mg_local_test_build)");
    let channel = update_channel::select(
        std::env::var("PROFILE").as_deref() == Ok("release"),
        !setting("GITHUB_ACTIONS").is_empty(),
        &setting("GITHUB_REPOSITORY"),
        &setting("GITHUB_REF_TYPE"),
        &setting("MGCANVAS_UPDATE_PUBKEY"),
    )
    .expect("Invalid update channel");
    if channel == Build::LocalTest {
        println!("cargo:rustc-cfg=mg_local_test_build");
    }
    let key = if channel == Build::Disabled {
        ""
    } else {
        update_channel::public_key()
    };
    println!("cargo:rustc-env=MGCANVAS_BUILD_UPDATE_KEY={key}");
    tauri_build::build();
}
