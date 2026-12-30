use super::*;
use serde_json::json;

// Tauri CLI 2.12.4, one-time test key. Only the public key and detached
// signature over the exact bytes b"update fixture" are retained.
const KEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDgyQjhCODIwQTdDRjE5RjgKUldUNEdjK25JTGk0Z2p6c05WUitHOUVKdlpPQnBlekZ0eERTMTBDRTF1ejdKVkQ4T2lraXhTcVMK";
const SIG: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVUNEdjK25JTGk0Z3I1bnV0bFludkhveUgySkxlc0dlUzhMeEFSdC9BYlE1Q0xJUmorL2lvY2lqTS9Cc1lCRlg2QksxdDkrVHNSU3ErU2dUeVdXV0ZvWVdkZUNjeWZpRVFJPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4NjExNTk0CWZpbGU6TWFwLUl0LU91dC0xLjIuMy13aW5kb3dzLXg2NC1zZXR1cC5leGUJdmVyc2lvbjoxLjIuMwpTTEVFaHFWZFB5VE1TTjFYMld5Y0YvUk1BUyswVm5QQUhMTEFVUTJZK0RrUXFidEpCOXhGcFVuNXVlYUIwN1B1T1VNc2xxdWM0c1ZWNkNFOUt6Z3RCZz09Cg==";

fn manifest() -> serde_json::Value {
    json!({"version":"1.2.3","platforms":{"windows-x86_64":{
        "signature":SIG,
        "url":"https://github.com/lingy-Mg/MG-Canvas-Engine/releases/download/v1.2.3/Map-It-Out-1.2.3-windows-x64-setup.exe",
        "size":14
    }}})
}

#[test]
fn requires_newer_canonical_releases() {
    let body = manifest().to_string();
    assert!(parse(body.as_bytes(), "1.1.99").unwrap().is_some());
    for current in ["1.2.3", "1.2.10", "1.10.0", "2.0.0"] {
        assert!(parse(body.as_bytes(), current).unwrap().is_none());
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
    assert!(parse(value.to_string().as_bytes(), "1.0.0").is_err());
    for (field, bad) in [
        ("size", json!(0)),
        ("size", json!(MAX_PACKAGE + 1)),
        ("url", json!("https://github.com/elsewhere/other.exe")),
        ("signature", json!("")),
    ] {
        let mut value = manifest();
        value["platforms"]["windows-x86_64"][field] = bad;
        assert!(parse(value.to_string().as_bytes(), "1.0.0").is_err());
    }
}

#[test]
fn signature_covers_bytes_and_announced_version() {
    let mut candidate = parse(manifest().to_string().as_bytes(), "1.0.0")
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
