//! Unpack only the two critical frontend assets during WebView2 creation.
use std::{
    borrow::Cow,
    sync::{Arc, OnceLock},
};
use tauri::{
    utils::assets::{AssetKey, AssetsIter, CspHash},
    App, Assets, Context, Wry,
};

const ENTRY: [&str; 2] = ["/app/main.js", "/app/style.css"];

#[derive(Clone)]
struct EntryAssets {
    original: Arc<dyn Assets<Wry>>,
    cached: Arc<[OnceLock<Option<Vec<u8>>>; 2]>,
}

impl Assets<Wry> for EntryAssets {
    fn setup(&self, app: &App<Wry>) {
        self.original.setup(app);
    }

    fn get(&self, key: &AssetKey) -> Option<Cow<'_, [u8]>> {
        if let Some(i) = ENTRY.iter().position(|path| *path == key.as_ref()) {
            return self.cached[i]
                .get_or_init(|| self.original.get(key).map(Cow::into_owned))
                .as_deref()
                .map(Cow::Borrowed);
        }
        self.original.get(key)
    }

    fn iter(&self) -> Box<AssetsIter<'_>> {
        self.original.iter()
    }

    fn csp_hashes(&self, key: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
        self.original.csp_hashes(key)
    }
}

pub fn preload(mut context: Context<Wry>) -> Context<Wry> {
    let assets = EntryAssets {
        original: Arc::from(context.assets),
        cached: Arc::default(),
    };
    context.assets = Box::new(assets.clone());
    // Requests also populate the cache if the background thread can't start.
    let _ = std::thread::Builder::new()
        .name("workbench-entry".into())
        .spawn(move || {
            for path in ENTRY {
                let _ = assets.get(&path.into());
            }
        });
    context
}
