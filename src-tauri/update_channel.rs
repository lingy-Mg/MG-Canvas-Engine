//! Build-time trust policy. Public releases and local test packages receive
//! the same signed updates. Only GitHub's isolated signing job publishes them.
#[derive(Debug, PartialEq, Eq)]
pub enum Build {
    Disabled,
    LocalTest,
    Public,
}

pub fn public_key() -> &'static str {
    include_str!("updater.pub").trim()
}

pub fn select(
    release: bool,
    actions: bool,
    repository: &str,
    ref_type: &str,
    supplied: &str,
) -> Result<Build, &'static str> {
    if !release {
        return Ok(Build::Disabled);
    }
    let pinned = public_key();
    if pinned.is_empty()
        || !pinned
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"+/=".contains(&b))
    {
        return Err("Invalid src-tauri/updater.pub");
    }
    if !supplied.is_empty() && supplied != pinned {
        return Err("MGCANVAS_UPDATE_PUBKEY does not match src-tauri/updater.pub");
    }
    if !actions && repository.is_empty() && ref_type.is_empty() {
        return Ok(Build::LocalTest);
    }
    // CI also runs release-profile unit tests before the packaging step.
    // That step alone receives the key validated by release-info.
    if supplied.is_empty() {
        return Ok(Build::Disabled);
    }
    if repository == "lingy-Mg/MG-Canvas-Engine" && ref_type == "tag" {
        return Ok(Build::Public);
    }
    Err("Only an official release tag can enable updates in GitHub Actions")
}
