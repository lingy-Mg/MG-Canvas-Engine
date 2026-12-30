use super::*;
use serde_json::json;

// Tauri CLI 2.12.4, one-time key. The test binary contains b"update fixture".
// The signed mismatches below use the same key to exercise binding checks.
const KEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEFBMDlENkM4Mjg2OTZDMzMKUldRemJHa295TllKcXNhb3U1RWp5SE9PUS9FV085Y0pZeDVlMzNIUVlsQjNRUzF1RUgySW5CZDUK";
const SIG: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVRemJHa295TllKcXM5Ty9PRFk5SnlORmd2ZlI3dUpjY3B1S3JQT1FaeTV0VWhUbnZYUmNTakN6ckZ0YmdkaDRVZFB4U0NMMklnY0w1clFRWjJZYUFZSm9kSDJ5b2YyVlFnPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4NjE0Mzg1CWZpbGU6TWFwLUl0LU91dC0xLjIuMy13aW5kb3dzLXg2NC1zZXR1cC5leGUJdmVyc2lvbjoxLjIuMwp1UERSdHlxa1grNmd0OStQdVVEejVHS0FHTmVOc29zdWxWZzlFRlVEc0piU3duT2NoRVJ4dDlRUVdKcmc1ZkhYNkRDY0F2dWZtaE1QSUozYUNlQWtCQT09Cg==";
const BODY: &str =
    r#"{"version":"1.2.3","title":"导出与保存","changes":["支持导出 PNG","保留窗口大小"]}"#;
const NOTES_SIG: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVRemJHa295TllKcWd0bG9HUWlKVEZlcXBUbkQrb0tRT1d3OHNIVWpvUCtDWTIySWhnVzc0NjV0MC9vUGp5NmNGY0xDMWMrOTR6UzYzV1piTjNYUWNuc1RzL0V6bDRNMXdjPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4NjE0Mzg1CWZpbGU6TWFwLUl0LU91dC0xLjIuMy1ub3Rlcy5qc29uCXZlcnNpb246MS4yLjMKY0VPdVdqRmpHUUFJWlFWT3U2KytFOHBaSytBLzdWOGUrQ0RSVnJLM1Y5ZnFiY0pkVVh4ZGZCTHJkWTNtQythR2puUXF0N1JSZG4rQVUyR1ozU05IRHc9PQo=";
const WRONG_BODY_VERSION: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVRemJHa295TllKcW9DT0pZM0c5bC9MUTl2R3ZqNmZKc1ZYalpQS3A4MUxETnAvNThPZU5EN1VtNlBHTVF4WkpZQ1NrTnZHVEdlZnQ4ME5jSXc5WHN5bGR2WVNXaFBzV3dZPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4NjE0Mzg2CWZpbGU6TWFwLUl0LU91dC0xLjIuMy1ub3Rlcy5qc29uCXZlcnNpb246MS4yLjMKOUYvZ2F6dmR2MFVTZS95UmxHeU9QWU9IVUMyM3QyM0dPVmsvYlovZ0wxWUxiT0F5TkNZd0NFa3pRM3g5L2RIOFFPZnMvaStGTDhUbm14b2ZhZm5kQ3c9PQo=";
const WRONG_FILE: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVRemJHa295TllKcXFQRTQyYmpZQWk1S0IvRlRyV08zcUtnRDkyZ0g1cjFoZ1hWN243ayttZjk0QmxtRGRxTk1IR0FYU0xmcjhGd29Wek9HLzFlbGFwYmxUWFRHWVg5bkFjPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4NjE0Mzg2CWZpbGU6T3RoZXItMS4yLjMtbm90ZXMuanNvbgl2ZXJzaW9uOjEuMi4zCnN4SFJTZmxRcDZkZCtvYzJnanVWWGhjV09rdlN0eThOVldKZnZYeWFpd1loYkdyck9ZOWYwOFpNT1V5aHRWU1NYQTdrWTIxK0ZwWWhzYU55VnNDWkF3PT0K";
const WRONG_SIGNED_VERSION: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVRemJHa295TllKcXMrZUFwR3JzdGRwekVMNWdBZm1xeGtwTWN6ODN6ZXFqNGNtQVYwZW5zZGs4QVBjZU5WVm85NjRIWm5BcTdDU21Cc2FadDExYkIvZ0FuT2hWS1JVa3d3PQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4NjE0Mzg2CWZpbGU6TWFwLUl0LU91dC0xLjIuMy1ub3Rlcy5qc29uCXZlcnNpb246MS4yLjQKVTBTZFFWemxKRmZMK1dZRlk1M1g3bUNyeTB2dm9RTlJHbTFYV1FzYllBYlBXd2ZMb0lpN20rYnl5NUZEaU1OOEkrTGp2U0pHTWFvWnJkM1YzbFNiQkE9PQo=";

fn manifest() -> serde_json::Value {
    json!({"version":"1.2.3","platforms":{"windows-x86_64":{
        "signature":SIG,
        "url":"https://github.com/lingy-Mg/MG-Canvas-Engine/releases/download/v1.2.3/Map-It-Out-1.2.3-windows-x64-setup.exe",
        "size":14
    }}})
}

#[test]
fn an_installer_is_specific_to_the_os_and_native_abi() {
    for (os, arch, suffix) in [
        ("windows", "x86_64", "windows-x64-setup.exe"),
        ("macos", "aarch64", "macos-universal.dmg"),
        ("macos", "x86_64", "macos-universal.dmg"),
        ("android", "aarch64", "android-arm64.apk"),
        ("android", "x86_64", "android-x86_64.apk"),
    ] {
        assert_eq!(package_suffix(os, arch), Some(suffix));
    }
    assert!(package_suffix("android", "arm").is_none());
    assert!(package_suffix("linux", "x86_64").is_none());
    assert!(is_cache_name(&filename("1.2.3")));
    assert!(is_cache_name("mgupdate-0123456789abcdef.part"));
    for name in [
        "Map-It-Out-0.0.0-windows-x64-setup.exe",
        "mgupdate-a.part",
        "../mgupdate-0123456789abcdef.part",
        "Map-It-Out-1.2.3-other.apk",
        "1.2.3",
    ] {
        assert!(!is_cache_name(name));
    }
}

#[test]
fn requires_newer_canonical_releases() {
    let body = manifest().to_string();
    assert!(parse(body.as_bytes(), "1.1.99", KEY).unwrap().is_some());
    for current in ["1.2.3", "1.2.10", "1.10.0", "2.0.0"] {
        assert!(parse(body.as_bytes(), current, KEY).unwrap().is_none());
    }
    for bad in [
        "1.0.0-beta",
        "01.0.0",
        "0.0.0",
        "0.9.1000",
        "2100.0.0",
        "1.2",
        "1.2.3.4",
        "1.2.+3",
        "handwriting-v1",
    ] {
        assert!(version(bad).is_err(), "{bad}");
    }
}

#[test]
fn rejects_wrong_target_url_missing_signature_and_unbounded_size() {
    let mut value = manifest();
    let asset = value["platforms"]
        .as_object_mut()
        .unwrap()
        .remove("windows-x86_64")
        .unwrap();
    value["platforms"]["windows-aarch64"] = asset;
    assert!(parse(value.to_string().as_bytes(), "1.0.0", KEY).is_err());
    for (field, bad) in [
        ("size", json!(0)),
        ("size", json!(MAX_PACKAGE + 1)),
        ("url", json!("https://github.com/elsewhere/other.exe")),
        ("signature", json!("")),
    ] {
        let mut value = manifest();
        value["platforms"]["windows-x86_64"][field] = bad;
        assert!(parse(value.to_string().as_bytes(), "1.0.0", KEY).is_err());
    }
}

#[test]
fn signature_covers_bytes_and_announced_version() {
    let mut candidate = parse(manifest().to_string().as_bytes(), "1.0.0", KEY)
        .unwrap()
        .unwrap();
    assert!(valid_key(KEY));
    assert!(!valid_key("unconfigured"));
    let bytes = b"update fixture".as_slice();
    verify_signature(bytes, &candidate, KEY).unwrap();
    assert_eq!(
        verify_signature(b"Update fixture".as_slice(), &candidate, KEY).unwrap_err(),
        "signature"
    );
    // Even correctly signed content still needs this application's PE metadata.
    let mut file = tempfile::NamedTempFile::new().unwrap();
    file.write_all(bytes).unwrap();
    let path = file.into_temp_path();
    assert_eq!(
        lock_verified(&path, &candidate, KEY).unwrap_err(),
        "invalid"
    );
    candidate.version = "1.2.4".into();
    assert_eq!(
        verify_signature(bytes, &candidate, KEY).unwrap_err(),
        "invalid"
    );
}

fn candidate(notes: Option<serde_json::Value>) -> Candidate {
    let mut value = manifest();
    if let Some(notes) = notes {
        value["releaseNotes"] = notes;
    }
    let candidate = parse(value.to_string().as_bytes(), "1.0.0", KEY)
        .unwrap()
        .unwrap();
    verify_signature(b"update fixture".as_slice(), &candidate, KEY).unwrap();
    candidate
}

#[test]
fn only_verified_notes_are_served_on_demand_for_the_current_candidate() {
    use super::super::{Action, Phase, State};
    let target = candidate(Some(json!({"body":BODY, "signature":NOTES_SIG})));
    let mut state = State {
        phase: Phase::Downloading,
        candidate: Some(target),
        ..Default::default()
    };
    let status = serde_json::to_value(state.snapshot(1)).unwrap();
    assert_eq!(status["notesId"].as_str().unwrap().len(), 64);
    assert!(status.get("notes").is_none());
    let (reply, work) = state.action(Action::Notes, 100_000, 1, "main");
    assert!(work.is_none());
    let result = serde_json::to_value(reply).unwrap();
    assert_eq!(result["notesId"], status["notesId"]);
    assert_eq!(result["revision"], status["revision"]);
    assert_eq!(
        result["notes"],
        serde_json::from_str::<serde_json::Value>(BODY).unwrap()
    );
    state.reset(Phase::Checking);
    state.candidate = Some(candidate(None));
    let without = state.action(Action::Notes, 100_100, 1, "other").0;
    assert!(without.notes.is_none() && without.notes_id.is_none());
}

#[test]
fn absent_invalid_or_mismatched_notes_do_not_block_the_signed_package() {
    assert!(candidate(None).notes.is_none());
    for notes in [
        json!(false),
        json!({"body":BODY}),
        json!({"body":BODY, "signature":"malformed"}),
        json!({"body":format!("{BODY} "), "signature":NOTES_SIG}),
        json!({"body":BODY.replace("PNG", "PDF"), "signature":NOTES_SIG}),
        json!({"body":"文".repeat(MAX_NOTES / 3 + 1), "signature":NOTES_SIG}),
        json!({"body":BODY.replace("1.2.3", "1.2.4"), "signature":WRONG_BODY_VERSION}),
        json!({"body":BODY, "signature":WRONG_FILE}),
        json!({"body":BODY, "signature":WRONG_SIGNED_VERSION}),
    ] {
        assert!(candidate(Some(notes)).notes.is_none());
    }
}

#[test]
fn notes_limits_count_code_points_and_exclude_invisible_controls() {
    for bad in [
        "",
        " ",
        " 前",
        "后\u{feff}",
        "a\nb",
        "a\u{009f}b",
        "a\u{061c}b",
        "a\u{2028}b",
        "a\u{202e}b",
        "a\u{2069}b",
        "a\u{200f}b",
    ] {
        assert!(!valid_line(bad, 160));
    }
    let accept = |title: &str, changes: Vec<&str>| {
        let body = json!({"version":"1.2.3", "title":title, "changes":changes});
        parse_notes(&body.to_string(), "1.2.3").is_some()
    };
    assert!(accept(&"📝".repeat(160), vec![&"📝".repeat(1024)]));
    assert!(!accept(&"📝".repeat(161), vec!["a"]));
    assert!(!accept("a", vec![&"字".repeat(1025)]));
    assert!(accept("a", vec!["b"; 100]));
    assert!(!accept("a", vec!["b"; 101]));
    assert!(!accept("a", vec![]));
}
