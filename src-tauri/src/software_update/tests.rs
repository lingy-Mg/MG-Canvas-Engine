use super::*;
use std::fs;

#[path = "../../update_channel.rs"]
mod channel;

#[test]
fn local_packages_and_release_tags_trust_the_same_public_channel() {
    use channel::{select, Build::*};
    let key = channel::public_key();
    let repo = "lingy-Mg/MG-Canvas-Engine";
    assert!(transfer::valid_key(key));
    assert_eq!(select(true, false, "", "", "").unwrap(), LocalTest);
    assert_eq!(select(true, false, "", "", key).unwrap(), LocalTest);
    assert_eq!(select(true, true, repo, "tag", key).unwrap(), Public);
    assert_eq!(select(false, false, "", "", key).unwrap(), Disabled);
    assert_eq!(select(true, true, repo, "branch", "").unwrap(), Disabled);
    assert_eq!(select(true, true, repo, "tag", "").unwrap(), Disabled);
    assert!(select(true, true, repo, "branch", key).is_err());
    assert!(select(true, true, "other/fork", "tag", key).is_err());
    assert!(select(true, true, repo, "tag", "other").is_err());
    assert!(select(true, false, "", "", "other").is_err());
    let (_root, state) = installed(true);
    let status = serde_json::to_value(state.snapshot(1)).unwrap();
    assert_eq!(status["testBuild"], cfg!(mg_local_test_build));
    assert_eq!(status["enabled"], false);
}

fn installed(fresh: bool) -> (tempfile::TempDir, State) {
    let root = tempfile::tempdir().unwrap();
    let store = Store {
        path: root.path().join("software-update.json"),
        fresh,
    };
    (
        root,
        State {
            store: Some(store),
            ..Default::default()
        },
    )
}

fn stored(state: &State) -> Preferences {
    serde_json::from_slice(&fs::read(&state.store.as_ref().unwrap().path).unwrap()).unwrap()
}

#[test]
fn unsupported_and_unconfirmed_installs_never_start_automatic_work() {
    let mut unsupported = State::default();
    for action in [
        Action::Enable,
        Action::Check,
        Action::Tick,
        Action::Prompt,
        Action::Install,
    ] {
        let (status, task) = unsupported.action(action, 1_000_000, 1, "main");
        assert!(!status.supported && !status.prompt && !status.enabled && task.is_none());
    }
    let (_root, mut existing) = installed(false);
    assert!(!existing.snapshot(1).prompt);
    assert!(existing
        .action(Action::Tick, 1_000_000, 1, "main")
        .1
        .is_none());
    let (status, manual) = existing.action(Action::Check, 1_000_000, 1, "main");
    assert!(!status.enabled && matches!(manual, Some((Work::Check, _))));
    assert!(!existing.store.unwrap().path.exists());
}

#[test]
fn only_one_editor_can_show_the_prompt_and_display_is_not_consent() {
    let (_root, mut state) = installed(true);
    assert!(state.action(Action::Tick, 200_000, 2, "main").1.is_none());
    assert!(state.action(Action::Prompt, 200_000, 2, "main").0.prompt);
    assert!(!state.action(Action::Prompt, 200_000, 2, "other").0.prompt);
    state.action(Action::Shown, 200_000, 2, "other");
    assert!(!state.store.as_ref().unwrap().path.exists());
    let (snapshot, work) = state.action(Action::Shown, 200_000, 2, "main");
    assert!(work.is_none() && !snapshot.enabled && !snapshot.prompt);
    let disk = stored(&state);
    assert!(disk.prompted && !disk.enabled);
    assert!(!state.action(Action::Prompt, 200_000, 2, "other").0.prompt);
    assert!(state.action(Action::Tick, 400_000, 2, "main").1.is_none());
}

#[test]
fn automatic_checks_commit_before_start_and_deduplicate_across_editors_and_restarts() {
    let (_root, mut state) = installed(true);
    let (_, task) = state.action(Action::Enable, 100_000, 2, "main");
    let (Work::Check, cancel) = task.unwrap() else {
        panic!()
    };
    let disk = stored(&state);
    assert!(disk.enabled && disk.prompted && disk.last_attempt == 100_000);
    for action in [Action::Enable, Action::Tick, Action::Check] {
        assert!(state.action(action, 100_001, 2, "second").1.is_none());
    }
    state.action(Action::Cancel, 100_002, 2, "second");
    assert!(cancel.load(Ordering::Acquire));
    state.prefs = stored(&state);
    assert!(state.action(Action::Tick, 186_399, 1, "main").1.is_none());
    let (_, task) = state.action(Action::Tick, 186_400, 1, "main");
    let (Work::Check, cancel) = task.unwrap() else {
        panic!()
    };
    assert_eq!(stored(&state).last_attempt, 186_400);
    state.action(Action::Disable, 186_401, 1, "main");
    assert!(cancel.load(Ordering::Acquire));
    assert!(!stored(&state).enabled);
    assert!(state.action(Action::Tick, 500_000, 1, "main").1.is_none());
}

#[test]
fn failed_preference_write_never_starts_work_and_stops_the_current_task() {
    let (root, mut state) = installed(true);
    state.store.as_mut().unwrap().path = root.path().to_owned();
    let (status, task) = state.action(Action::Enable, 100_000, 1, "main");
    assert_eq!(status.error.as_deref(), Some("preferences"));
    assert!(!status.enabled && task.is_none());
    state.prefs.enabled = true;
    let cancel = Arc::new(AtomicBool::new(false));
    state.task = Some(cancel.clone());
    let (status, task) = state.action(Action::Disable, 100_000, 1, "main");
    assert!(cancel.load(Ordering::Acquire));
    assert!(!status.enabled && task.is_none());
    assert_eq!(status.error.as_deref(), Some("preferences"));
}

#[test]
fn only_an_exact_post_install_version_receives_a_single_success_notice() {
    let (_root, mut state) = installed(false);
    state.prefs.installing = Some("different".into());
    assert!(!state.snapshot(2).updated);
    state
        .persist(|p| p.installing = Some(CURRENT.into()))
        .unwrap();
    assert!(state.action(Action::Prompt, 0, 2, "main").0.updated);
    assert_eq!(stored(&state).installing.as_deref(), Some(CURRENT));
    assert!(!state.snapshot(2).updated);
    assert!(!state.action(Action::Prompt, 0, 2, "other").0.updated);
    state.action(Action::Shown, 0, 2, "other");
    assert_eq!(stored(&state).installing.as_deref(), Some(CURRENT));
    state.action(Action::Shown, 0, 2, "main");
    assert!(stored(&state).installing.is_none());
    assert!(!state.action(Action::Prompt, 0, 2, "other").0.updated);
}

#[test]
fn interrupted_success_notice_can_be_claimed_again_without_losing_consent() {
    let (_root, mut state) = installed(true);
    state
        .persist(|p| p.installing = Some(CURRENT.into()))
        .unwrap();
    let claim = state.action(Action::Prompt, 0, 2, "first").0;
    assert!(claim.updated && !claim.prompt);
    assert!(!state.release_claim("other"));
    assert!(!state.snapshot(2).updated);
    assert!(state.release_claim("first"));
    let claimed_again = state.action(Action::Prompt, 1, 2, "second").0;
    assert!(claimed_again.updated && !claimed_again.prompt);
    state.action(Action::Shown, 1, 2, "first");
    assert_eq!(stored(&state).installing.as_deref(), Some(CURRENT));
    state.action(Action::Enable, 2, 2, "first");
    let shown = state.action(Action::Shown, 2, 2, "second").0;
    assert!(shown.enabled && !shown.prompt && !shown.updated);
    assert!(stored(&state).installing.is_none());
}

#[test]
fn manual_check_cancellation_is_visible_without_enabling_automatic_checks() {
    let (_root, mut state) = installed(false);
    let (_, work) = state.action(Action::Check, 1, 1, "main");
    let (_, cancel) = work.unwrap();
    let (status, work) = state.action(Action::Cancel, 2, 1, "main");
    assert!(cancel.load(Ordering::Acquire));
    assert_eq!(status.phase, Phase::Cancelled);
    assert!(!status.enabled && work.is_none());
    assert!(!state.store.as_ref().unwrap().path.exists());
    assert!(state.action(Action::Check, 3, 1, "main").1.is_some());
}

#[test]
fn stale_download_cannot_replace_the_package_from_a_newer_attempt() {
    let (root, mut state) = installed(false);
    let pending = |body: &[u8]| {
        let file = tempfile::NamedTempFile::new_in(root.path())
            .unwrap()
            .into_temp_path();
        fs::write(&file, body).unwrap();
        file
    };
    let old = pending(b"old");
    let old_path = old.to_path_buf();
    let cancelled = Arc::new(AtomicBool::new(false));
    state.phase = Phase::Verifying;
    state.task = Some(cancelled.clone());
    state.action(Action::Cancel, 1, 1, "main");
    let retry = Arc::new(AtomicBool::new(false));
    state.task = Some(retry.clone());
    let accept = |path| {
        move |state: &mut State| {
            state.package = Some(Arc::new(transfer::promote(path, "1.2.3").unwrap()));
            state.phase = Phase::Ready;
            state.task = None;
        }
    };
    assert!(state.complete(&retry, accept(pending(b"retry"))));
    let revision = state.revision;
    assert!(!state.complete(&cancelled, accept(old)));
    assert_eq!(state.revision, revision);
    assert!(!old_path.exists());
    assert_eq!(
        fs::read(state.package.as_deref().unwrap()).unwrap(),
        b"retry"
    );
}

#[test]
fn deferring_a_ready_package_dismisses_the_previous_handoff_error() {
    let (_root, mut state) = installed(false);
    state.phase = Phase::Ready;
    state.error = Some("permission".into());
    let (status, work) = state.action(Action::Later, 0, 1, "main");
    assert_eq!(status.phase, Phase::Ready);
    assert!(work.is_none() && status.error.is_none());
}

#[test]
fn system_installers_can_be_retried_but_only_the_new_binary_can_report_success() {
    let (_root, mut state) = installed(false);
    let target = "1.2.999".to_owned();
    for error in ["permission", "busy", "install", "signature"] {
        state.phase = Phase::Preparing;
        state
            .persist(|p| p.installing = Some(target.clone()))
            .unwrap();
        state.finish_handoff(target.clone(), Err(error.into()));
        assert!(stored(&state).installing.is_none());
        assert_eq!(state.error.as_deref(), Some(error));
        assert_eq!(
            state.phase,
            if error == "signature" {
                Phase::Error
            } else {
                Phase::Ready
            }
        );
    }
    state.reset(Phase::Preparing);
    state
        .persist(|p| p.installing = Some(target.clone()))
        .unwrap();
    state.finish_handoff(target.clone(), Ok(()));
    assert_eq!(stored(&state).installing.as_ref(), Some(&target));
    assert_eq!(state.later, Some(target));
    assert!(!state.updated());
}
