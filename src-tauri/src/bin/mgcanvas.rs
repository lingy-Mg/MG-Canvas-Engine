#[cfg(windows)]
#[path = "../desktop_mcp.rs"]
mod desktop_mcp;
#[cfg(windows)]
#[path = "../desktop_png.rs"]
mod desktop_png;

#[cfg(windows)]
mod cli {
    use super::{desktop_mcp, desktop_png};
    use mg_canvas_desktop::desktop_control::{
        lock_project, open_input, pipe, project_disk_bytes, read_project, read_project_bytes,
        read_utf8, stage_output, write_new, Failure, Request, ARGUMENT_LIMIT,
    };
    use serde_json::{json, Map, Value};
    use sha2::{Digest, Sha256};
    use std::{
        collections::BTreeMap,
        ffi::{OsStr, OsString},
        fmt::Write as _,
        io::{self, Read, Write},
        path::{Path, PathBuf},
    };

    type Result<T> = std::result::Result<T, Failure>;

    const USAGE: &[&str] = &[
        "mgcanvas --version",
        "mgcanvas tools",
        "mgcanvas boards",
        "mgcanvas disk-tools",
        "mgcanvas read [--board ID [--session SESSION]] [--args-file PATH | --stdin]",
        "mgcanvas read --file PATH [--args-file PATH | --stdin]",
        "mgcanvas new --out PATH [--id BOARD_ID] [--ops PATH|-]",
        "mgcanvas apply --file PATH --batch PATH|-",
        "mgcanvas verify --file PATH",
        "mgcanvas call canvas_TOOL [--board ID [--session SESSION]] [--args-file PATH | --stdin]",
        "mgcanvas open PATH",
        "mgcanvas export --out PATH",
        "mgcanvas png (--file PATH | --active) --out PATH [--id ID | --region X,Y,WIDTH,HEIGHT] [--scale auto|NUMBER] | --frames FILE|- (owner,times,columns?,world?,maxEdge?,events?,playing?)",
        "mgcanvas self-test [--out PATH]",
        "mgcanvas mcp [--stdio]",
    ];

    fn invalid(message: impl Into<String>) -> Failure {
        Failure::new("INVALID", message)
    }

    enum Command {
        Help,
        Version,
        DiskTools,
        Workbench(Request),
        Disk {
            tool: &'static str,
            path: PathBuf,
            arguments: Value,
        },
        Export(PathBuf),
        Png {
            input: Option<PathBuf>,
            output: PathBuf,
            options: Value,
        },
        SelfTest(Option<PathBuf>),
    }

    fn required_path(options: &mut BTreeMap<String, OsString>, flag: &str) -> Result<PathBuf> {
        options
            .remove(flag)
            .map(PathBuf::from)
            .ok_or_else(|| invalid(format!("Missing {flag} PATH")))
    }

    fn positional(args: &mut impl Iterator<Item = OsString>, label: &str) -> Result<OsString> {
        args.next()
            .filter(|value| !value.is_empty())
            .ok_or_else(|| invalid(format!("Missing {label}")))
    }

    fn flags(
        args: impl Iterator<Item = OsString>,
        values: &[&str],
        switches: &[&str],
    ) -> Result<BTreeMap<String, OsString>> {
        let mut options = BTreeMap::new();
        let mut args = args;
        while let Some(arg) = args.next() {
            let flag = arg
                .to_str()
                .ok_or_else(|| invalid("Expected an option name"))?;
            let value = if values.contains(&flag) {
                positional(&mut args, flag)?
            } else if switches.contains(&flag) {
                OsString::new()
            } else {
                return Err(invalid(format!("Unknown option {flag}")));
            };
            if options.insert(flag.to_owned(), value).is_some() {
                return Err(invalid(format!("Duplicate option {flag}")));
            }
        }
        Ok(options)
    }

    fn tool_args(options: BTreeMap<String, OsString>) -> Result<Value> {
        let input = match (options.get("--args-file"), options.contains_key("--stdin")) {
            (Some(_), true) => return Err(invalid("Use --args-file PATH or --stdin")),
            (None, true) => read_utf8(io::stdin().lock(), ARGUMENT_LIMIT)?,
            (Some(path), false) if path == "-" => read_utf8(io::stdin().lock(), ARGUMENT_LIMIT)?,
            (Some(path), false) => read_utf8(open_input(Path::new(path))?, ARGUMENT_LIMIT)?,
            (None, false) => return Ok(json!({})),
        };
        let args: Value =
            serde_json::from_str(&input).map_err(|error| invalid(error.to_string()))?;
        if !args.is_object() {
            return Err(invalid("Tool arguments must be a JSON object"));
        }
        Ok(args)
    }

    fn absolute(path: impl AsRef<Path>) -> Result<PathBuf> {
        let path = std::path::absolute(path).map_err(Failure::io)?;
        if path.to_str().is_none() {
            return Err(invalid("Expected a Unicode file path"));
        }
        Ok(path)
    }

    fn png_region(value: &OsStr) -> Result<Value> {
        let invalid_region = || {
            invalid("Expected --region X,Y,WIDTH,HEIGHT with finite coordinates and positive size")
        };
        let coordinates = value.to_str().ok_or_else(invalid_region)?;
        let mut values = coordinates.split(',').map(|number| {
            number
                .trim()
                .parse::<f64>()
                .ok()
                .filter(|value| value.is_finite())
        });
        let [Some(Some(x)), Some(Some(y)), Some(Some(width)), Some(Some(height))] =
            [values.next(), values.next(), values.next(), values.next()]
        else {
            return Err(invalid_region());
        };
        if values.next().is_some()
            || x + width <= x
            || y + height <= y
            || !(x + width).is_finite()
            || !(y + height).is_finite()
        {
            return Err(invalid_region());
        }
        Ok(json!({"x":x,"y":y,"width":width,"height":height}))
    }

    fn parse(mut args: impl Iterator<Item = OsString>) -> Result<Command> {
        let command = args.next().unwrap_or_else(|| OsString::from("help"));
        let command = command
            .to_str()
            .ok_or_else(|| invalid("Expected a command name"))?;
        if matches!(
            command,
            "help"
                | "--help"
                | "-h"
                | "--version"
                | "tools"
                | "boards"
                | "capabilities"
                | "disk-tools"
                | "open"
        ) {
            let parsed = match command {
                "help" | "--help" | "-h" => Command::Help,
                "--version" => Command::Version,
                "tools" | "capabilities" => Command::Workbench(Request::Tools),
                "boards" => Command::Workbench(Request::Call {
                    name: "canvas_boards".into(),
                    arguments: json!({}),
                }),
                "disk-tools" => Command::DiskTools,
                "open" => Command::Workbench(Request::Open {
                    path: absolute(positional(&mut args, "PATH")?)?,
                }),
                _ => unreachable!(),
            };
            if args.next().is_some() {
                return Err(invalid(format!("Unexpected extra arguments for {command}")));
            }
            return Ok(parsed);
        }

        match command {
            "new" => {
                let mut opts = flags(args, &["--out", "--id", "--ops"], &[])?;
                let path = absolute(required_path(&mut opts, "--out")?)?;
                let mut arguments = json!({});
                if let Some(id) = opts.remove("--id") {
                    arguments["id"] = json!(id
                        .to_str()
                        .ok_or_else(|| invalid("Expected a Unicode board ID"))?);
                }
                if let Some(source) = opts.remove("--ops") {
                    let input = if source == "-" {
                        read_utf8(io::stdin().lock(), ARGUMENT_LIMIT)?
                    } else {
                        read_utf8(open_input(Path::new(&source))?, ARGUMENT_LIMIT)?
                    };
                    let ops: Value =
                        serde_json::from_str(&input).map_err(|error| invalid(error.to_string()))?;
                    if !ops
                        .as_array()
                        .is_some_and(|a| (1..=1000).contains(&a.len()))
                    {
                        return Err(invalid("Expected a JSON array of 1–1000 operations"));
                    }
                    arguments["operations"] = ops;
                }
                Ok(Command::Disk {
                    tool: "new",
                    path,
                    arguments,
                })
            }
            "apply" | "verify" => {
                let allowed: &[&str] = if command == "apply" {
                    &["--file", "--batch"]
                } else {
                    &["--file"]
                };
                let mut opts = flags(args, allowed, &[])?;
                let path = absolute(required_path(&mut opts, "--file")?)?;
                let arguments = if command == "apply" {
                    let batch = required_path(&mut opts, "--batch")?;
                    tool_args(BTreeMap::from([(
                        "--args-file".into(),
                        batch.into_os_string(),
                    )]))?
                } else {
                    json!({})
                };
                Ok(Command::Disk {
                    tool: if command == "apply" {
                        "apply"
                    } else {
                        "verify"
                    },
                    path,
                    arguments,
                })
            }
            "read" | "status" | "call" => {
                let name = if command == "call" {
                    let name = positional(&mut args, "canvas_TOOL")?;
                    let name = name
                        .into_string()
                        .map_err(|_| invalid("Expected a tool name"))?;
                    if !name.starts_with("canvas_") || name.len() > 128 {
                        return Err(invalid(
                            "Expected a canvas tool name. Use mgcanvas tools to discover tools",
                        ));
                    }
                    name
                } else {
                    String::from("canvas_read")
                };
                let allowed: &[&str] = if command == "call" {
                    &["--args-file", "--board", "--session"]
                } else {
                    &["--args-file", "--file", "--board", "--session"]
                };
                let mut options = flags(args, allowed, &["--stdin"])?;
                if let Some(path) = options.remove("--file") {
                    if options.contains_key("--board") || options.contains_key("--session") {
                        return Err(invalid("Desktop targets cannot be used with --file"));
                    }
                    return Ok(Command::Disk {
                        tool: "read",
                        path: absolute(path)?,
                        arguments: tool_args(options)?,
                    });
                }
                let board = options.remove("--board");
                let session = options.remove("--session");
                let mut arguments = tool_args(options)?;
                for (key, value) in [("boardId", board), ("sessionId", session)] {
                    if let Some(value) = value {
                        if arguments.get(key).is_some() {
                            return Err(invalid("Duplicate desktop target"));
                        }
                        arguments[key] =
                            json!(value.to_str().ok_or_else(|| invalid("Invalid target"))?);
                    }
                }
                if arguments.get("sessionId").is_some() && arguments.get("boardId").is_none() {
                    return Err(invalid("--session requires --board"));
                }
                Ok(Command::Workbench(Request::Call { name, arguments }))
            }
            "export" => {
                let mut options = flags(args, &["--out"], &[])?;
                Ok(Command::Export(absolute(required_path(
                    &mut options,
                    "--out",
                )?)?))
            }
            "png" => {
                let mut flags = flags(
                    args,
                    &["--file", "--out", "--id", "--region", "--scale", "--frames"],
                    &["--active"],
                )?;
                let input = match (flags.remove("--file"), flags.contains_key("--active")) {
                    (Some(path), false) => Some(absolute(path)?),
                    (None, true) => None,
                    _ => return Err(invalid("Use exactly one of --file PATH or --active")),
                };
                let output = absolute(required_path(&mut flags, "--out")?)?;
                let mut options = Map::new();
                if let Some(path) = flags.remove("--frames") {
                    if ["--id", "--region", "--scale"]
                        .iter()
                        .any(|k| flags.contains_key(*k))
                    {
                        return Err(invalid("Use --frames without --id, --region or --scale"));
                    }
                    options.insert(
                        "frames".into(),
                        tool_args(BTreeMap::from([("--args-file".into(), path)]))?,
                    );
                }
                if let Some(region) = flags.get("--region") {
                    if flags.contains_key("--id") {
                        return Err(invalid("Use --id or --region"));
                    }
                    options.insert("region".into(), png_region(region)?);
                }
                if let Some(id) = flags.get("--id") {
                    options.insert(
                        "id".into(),
                        json!(id
                            .to_str()
                            .ok_or_else(|| invalid("Expected a Unicode object ID"))?),
                    );
                }
                if let Some(scale) = flags
                    .get("--scale")
                    .filter(|scale| *scale != OsStr::new("auto"))
                {
                    let scale = scale
                        .to_str()
                        .and_then(|value| value.parse::<f64>().ok())
                        .filter(|value| (0.05..=8.0).contains(value))
                        .ok_or_else(|| invalid("Scale must be auto or a number from 0.05 to 8"))?;
                    options.insert("scale".into(), json!(scale));
                }
                Ok(Command::Png {
                    input,
                    output,
                    options: Value::Object(options),
                })
            }
            "self-test" => {
                let mut options = flags(args, &["--out"], &[])?;
                let output = options.remove("--out").map(absolute).transpose()?;
                Ok(Command::SelfTest(output))
            }
            _ => Err(invalid(format!(
                "Unknown command {command}. See mgcanvas --help"
            ))),
        }
    }

    fn exchange(request: Request) -> Result<Value> {
        let endpoint = pipe::Endpoint::current().map_err(Failure::io)?;
        pipe::runtime()
            .map_err(Failure::io)?
            .block_on(endpoint.exchange(&request))
    }

    fn encoded(snapshot: &mut Value) -> Result<String> {
        match snapshot
            .as_object_mut()
            .and_then(|object| object.remove("encoded"))
        {
            Some(Value::String(encoded)) => Ok(encoded),
            _ => Err(Failure::new(
                "IO",
                "The workbench did not return an encoded project",
            )),
        }
    }

    fn write_new_board(path: &Path, bytes: &[u8]) -> Result<()> {
        let _lock = lock_project(path)?;
        if path.try_exists().map_err(Failure::io)? {
            return Err(Failure::new("EXISTS", "Output already exists"));
        }
        mg_canvas_desktop::project_tail::require_idle(path)?;
        if path
            .with_extension("mgcanvas-recovery")
            .try_exists()
            .map_err(Failure::io)?
        {
            return Err(Failure::new(
                "CONFLICT",
                "Recovery exists. Choose another name.",
            ));
        }
        let history = mg_canvas_desktop::project_history::History::prepare(
            path,
            None,
            Sha256::digest(bytes).into(),
            &[bytes],
        )
        .map_err(Failure::io)?;
        write_new(path, bytes)?;
        history.published();
        Ok(())
    }

    fn output_metadata(path: &Path, bytes: &[u8]) -> Result<Map<String, Value>> {
        if path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("mgcanvas"))
        {
            write_new_board(path, bytes)?;
        } else {
            write_new(path, bytes)?;
        }
        Ok(Map::from_iter([
            ("ok".into(), json!(true)),
            ("path".into(), json!(path)),
            ("bytes".into(), json!(bytes.len())),
            (
                "sha256".into(),
                json!(format!("{:x}", Sha256::digest(bytes))),
            ),
        ]))
    }

    fn add_snapshot_metadata(output: &mut Map<String, Value>, snapshot: &Value) {
        for key in ["revision", "fileName"] {
            if let Some(field) = snapshot.get(key) {
                output.insert(key.into(), field.clone());
            }
        }
    }

    fn render_output(
        project: Option<String>,
        options: Value,
        output: Option<&Path>,
    ) -> Result<Map<String, Value>> {
        // WebView2/COM rendering owns the console process's main thread.
        let (bytes, metadata) = desktop_png::render(project, options).map_err(render_failure)?;
        let mut metadata = metadata.as_object().cloned().ok_or_else(|| {
            Failure::new("RENDER_FAILED", "The renderer returned invalid metadata")
        })?;
        if let Some(path) = output {
            metadata.extend(output_metadata(path, &bytes)?);
        } else {
            metadata.insert("ok".into(), Value::Bool(true));
        }
        Ok(metadata)
    }

    fn execute(command: Command) -> Result<Value> {
        match command {
            Command::Help => Ok(
                json!({"ok":true,"usage":USAGE,"target":"Windows workbench by board ID or active window","arguments":"One UTF-8 JSON object. Omitted arguments default to {}."}),
            ),
            Command::Version => {
                let path = std::env::current_exe().map_err(Failure::io)?;
                let mut exe = open_input(&path)?;
                let mut digest = Sha256::new();
                io::copy(&mut exe, &mut digest).map_err(Failure::io)?;
                Ok(json!({"ok":true,"version":env!("CARGO_PKG_VERSION"),
                    "buildId":format!("sha256.{:x}", digest.finalize())}))
            }
            Command::Workbench(request) => exchange(request),
            Command::DiskTools => {
                let (_, report) =
                    desktop_png::disk_tool(None, json!({"diskCommand":"tools"}), BTreeMap::new())
                        .map_err(render_failure)?;
                Ok(report)
            }
            Command::Disk {
                tool,
                path,
                arguments,
            } => disk_tool(tool, path, arguments),
            Command::Export(path) => {
                let mut snapshot = exchange(Request::Snapshot)?;
                if snapshot["ok"] != true {
                    return Ok(snapshot);
                }
                let project = encoded(&mut snapshot)?;
                let mut output = output_metadata(&path, &project_disk_bytes(&project)?)?;
                add_snapshot_metadata(&mut output, &snapshot);
                Ok(Value::Object(output))
            }
            Command::Png {
                input,
                output,
                options,
            } => {
                let (project, snapshot) = if let Some(path) = input {
                    (read_project(&path)?, Value::Null)
                } else {
                    let mut snapshot = exchange(Request::Snapshot)?;
                    if snapshot["ok"] != true {
                        return Ok(snapshot);
                    }
                    (encoded(&mut snapshot)?, snapshot)
                };
                let mut metadata = render_output(Some(project), options, Some(&output))?;
                add_snapshot_metadata(&mut metadata, &snapshot);
                Ok(Value::Object(metadata))
            }
            Command::SelfTest(output) => {
                let mut report = render_output(None, json!({"selfTest":true}), output.as_deref())?;
                report.insert("version".into(), json!(env!("CARGO_PKG_VERSION")));
                Ok(Value::Object(report))
            }
        }
    }

    fn disk_revision(bytes: &[u8]) -> String {
        format!("disk.sha256.{:x}", Sha256::digest(bytes))
    }

    fn read_local_asset(path: &Path, limit: usize) -> Result<Vec<u8>> {
        // The same decoded-asset limits are enforced by the engine during the transaction.
        let file = open_input(path)?;
        let metadata = file.metadata().map_err(Failure::io)?;
        if !metadata.is_file() {
            return Err(invalid("Expected a regular asset file"));
        }
        let too_large = || {
            Failure::new(
                "TOO_LARGE",
                "Assets exceed 8 MiB per image or 48 MiB per batch",
            )
        };
        if metadata.len() > limit as u64 {
            return Err(too_large());
        }
        let mut bytes = Vec::new();
        file.take(limit as u64 + 1)
            .read_to_end(&mut bytes)
            .map_err(Failure::io)?;
        if bytes.len() > limit {
            return Err(too_large());
        }
        Ok(bytes)
    }

    fn local_asset_inputs(
        arguments: &Value,
    ) -> std::result::Result<BTreeMap<usize, Vec<u8>>, (usize, Failure)> {
        let mut assets = BTreeMap::new();
        let mut remaining = 48 * 1024 * 1024;
        if let Some(operations) = arguments["operations"]
            .as_array()
            .filter(|ops| ops.len() <= 1000)
        {
            for (index, op) in operations
                .iter()
                .enumerate()
                .filter(|(_, op)| op["op"] == "addImageFile" || op["op"] == "addAttachmentFile")
            {
                let bytes = (|| {
                    let path = op["path"]
                        .as_str()
                        .filter(|path| !path.is_empty())
                        .ok_or_else(|| invalid("Expected a local asset path"))?;
                    let limit = if op["op"] == "addImageFile" {
                        remaining.min(8 * 1024 * 1024)
                    } else {
                        remaining
                    };
                    read_local_asset(&absolute(path)?, limit)
                })()
                .map_err(|error| (index, error))?;
                remaining -= bytes.len();
                assets.insert(index, bytes);
            }
        }
        Ok(assets)
    }

    fn disk_tool(tool: &str, path: PathBuf, arguments: Value) -> Result<Value> {
        if !path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("mgcanvas"))
        {
            return Err(invalid("Expected a .mgcanvas project file"));
        }
        let input = if tool == "new" {
            None
        } else {
            Some(read_project_bytes(&path)?)
        };
        let revision = input.as_deref().map(disk_revision);
        if tool == "apply" && !arguments["baseRevision"].is_string() {
            return Err(invalid("apply requires baseRevision from a disk read"));
        }
        if (tool == "apply" || arguments.get("baseRevision").is_some())
            && arguments["baseRevision"].as_str() != revision.as_deref()
        {
            return Err(Failure::new(
                "STALE",
                "Read the current disk revision before editing or paging",
            ));
        }
        let assets = if tool == "apply" || tool == "new" {
            match local_asset_inputs(&arguments) {
                Ok(assets) => assets,
                Err((index, error)) => {
                    let mut report = error.result();
                    report["operationIndex"] = json!(index);
                    report["path"] = json!(format!("arguments.operations[{index}].path"));
                    return Ok(report);
                }
            }
        } else {
            BTreeMap::new()
        };
        let (bytes, mut report) = desktop_png::disk_tool(
            input,
            json!({"diskCommand":tool,"arguments":arguments}),
            assets,
        )
        .map_err(render_failure)?;
        if report["ok"] != true {
            return Ok(report);
        }
        report["source"] = json!("disk");
        if tool == "new" {
            if bytes.is_empty() {
                return Err(invalid("Empty project result"));
            }
            write_new_board(&path, &bytes)?;
            report["revision"] = json!(disk_revision(&bytes));
        } else if tool == "apply" {
            let _lock = lock_project(&path)?;
            let original = read_project_bytes(&path)?;
            if Some(disk_revision(&original)) != revision {
                return Err(Failure::new("STALE", "Project changed before saving"));
            }
            if report["changed"] == true {
                if bytes.is_empty() {
                    return Err(invalid("Missing edited project"));
                }
                let stage = stage_output(&path, &bytes)?;
                let hash = Sha256::digest(&original).into();
                drop(original);
                let history = mg_canvas_desktop::project_history::History::prepare(
                    &path,
                    Some((&mut open_input(&path)?, hash)),
                    Sha256::digest(&bytes).into(),
                    &[&bytes],
                )
                .map_err(Failure::io)?;
                if Some(disk_revision(&read_project_bytes(&path)?)) != revision {
                    return Err(Failure::new("STALE", "Project changed before saving"));
                }
                stage.publish(true).map_err(Failure::io)?;
                history.published();
                report["revision"] = json!(disk_revision(&bytes));
            } else {
                report["revision"] = json!(revision);
            }
            report["appliedRevision"] = report["revision"].clone();
        } else {
            report["revision"] = json!(revision);
        }
        Ok(report)
    }

    fn render_failure(error: String) -> Failure {
        if let Some((kind, message)) = error.split_once(": ") {
            let code = match kind {
                "INVALID" => "INVALID",
                "NOT_FOUND" => "NOT_FOUND",
                "TOO_LARGE" => "TOO_LARGE",
                "CONFLICT" => "CONFLICT",
                "BUSY" => "BUSY",
                "CANCELLED" => "CANCELLED",
                "RENDER_DEPENDENCY" => "RENDER_DEPENDENCY",
                "RENDER_TIMEOUT" => "RENDER_TIMEOUT",
                _ => "RENDER_FAILED",
            };
            return Failure::new(code, message);
        }
        Failure::new("RENDER_FAILED", error)
    }

    fn exit_code(result: &Value) -> i32 {
        if result["ok"] == true {
            return 0;
        }
        match result["code"]
            .as_str()
            .or_else(|| result["error"]["code"].as_str())
            .unwrap_or_default()
        {
            "UNKNOWN_OUTCOME" => 5,
            "IO" | "NO_WINDOW" | "NOT_READY" | "ACCESS_DENIED" | "RENDER_FAILED"
            | "RENDER_DEPENDENCY" | "RENDER_TIMEOUT" => 4,
            "BUSY" | "STALE" | "ID_CONFLICT" | "CONFLICT" | "EXISTS" | "CANCELLED" => 3,
            _ => 2,
        }
    }

    // ASCII JSON survives both Windows PowerShell's OEM decoding and UTF-8 clients.
    fn json_line(value: &Value) -> String {
        let encoded = value.to_string();
        let mut line = String::with_capacity(encoded.len() + 1);
        for character in encoded.chars() {
            if character.is_ascii() {
                line.push(character);
            } else {
                for unit in character.encode_utf16(&mut [0; 2]) {
                    write!(line, "\\u{unit:04x}").unwrap();
                }
            }
        }
        line.push('\n');
        line
    }

    pub fn run() -> i32 {
        let mut args = std::env::args_os().skip(1).peekable();
        let result = if args.peek().is_some_and(|argument| argument == "mcp") {
            args.next();
            match (args.next(), args.next()) {
                (None, None) => return run_mcp(),
                (Some(argument), None) if argument == "--stdio" => return run_mcp(),
                _ => invalid("Usage: mgcanvas mcp [--stdio]").result(),
            }
        } else {
            parse(args)
                .and_then(execute)
                .unwrap_or_else(|failure| failure.result())
        };
        if io::stdout()
            .lock()
            .write_all(json_line(&result).as_bytes())
            .is_err()
        {
            return 4;
        }
        exit_code(&result)
    }

    fn run_mcp() -> i32 {
        if let Err(error) = desktop_mcp::serve(exchange) {
            eprintln!("mgcanvas mcp: {error}");
            return 4;
        }
        0
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn new_project_writes_history_once_and_preserves_a_pending_recovery() {
            let root = tempfile::tempdir().unwrap();
            let path = root.path().join("new.mgcanvas");
            let recovery = path.with_extension("mgcanvas-recovery");
            let history = path.with_extension("mgcanvas-history");
            std::fs::write(&recovery, b"pending").unwrap();
            assert_eq!(
                write_new_board(&path, b"first").unwrap_err().code,
                "CONFLICT"
            );
            assert!(!history.exists());
            assert_eq!(std::fs::read(&recovery).unwrap(), b"pending");
            std::fs::remove_file(recovery).unwrap();
            write_new_board(&path, b"first").unwrap();
            assert_eq!(
                write_new_board(&path, b"second").unwrap_err().code,
                "EXISTS"
            );
            let entries: Vec<_> = std::fs::read_dir(history)
                .unwrap()
                .map(|entry| std::fs::read(entry.unwrap().path()).unwrap())
                .collect();
            assert_eq!(entries, [b"first"]);
        }

        #[test]
        fn new_accepts_only_nonempty_operation_arrays() {
            let dir = tempfile::tempdir().unwrap();
            let source = dir.path().join("ops.json");
            let parse_new = || {
                parse(
                    [
                        "new".into(),
                        "--out".into(),
                        "test.mgcanvas".into(),
                        "--ops".into(),
                        source.as_os_str().to_owned(),
                    ]
                    .into_iter(),
                )
            };
            for bad in ["{}", "[]", "null"] {
                std::fs::write(&source, bad).unwrap();
                assert!(parse_new().is_err());
            }
            std::fs::write(&source, r#"[{"op":"theme","theme":"paper"}]"#).unwrap();
            let Ok(Command::Disk { arguments, .. }) = parse_new() else {
                panic!("Expected a disk batch")
            };
            assert_eq!(arguments["operations"][0]["op"], "theme");
        }

        #[test]
        fn disk_assets_preserve_operation_indices_and_limit_only_images_to_eight_mib() {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("附件.bin");
            let file = std::fs::File::create(&path).unwrap();
            file.set_len(8 * 1024 * 1024 + 1).unwrap();
            drop(file);
            let mut batch = json!({"operations":[
                {"op":"create"},
                {"op":"addAttachmentFile","path":path},
                {"op":"addImage","base64":"AA=="}
            ]});
            let assets = local_asset_inputs(&batch).unwrap_or_else(|_| panic!("valid attachment"));
            assert_eq!(assets.len(), 1);
            assert_eq!(assets[&1].len(), 8 * 1024 * 1024 + 1);
            batch["operations"][1]["op"] = json!("addImageFile");
            let (index, error) = local_asset_inputs(&batch).unwrap_err();
            assert_eq!(index, 1);
            assert_eq!(error.result()["code"], "TOO_LARGE");
        }

        #[test]
        fn png_frame_sheet_reads_json_without_interpreting_it_as_renderer_options() {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("frames.json");
            let frames = json!({"owner":"run","times":[1,3,5]});
            std::fs::write(&path, frames.to_string()).unwrap();
            let args = "png --active --out result.png --frames"
                .split_whitespace()
                .map(OsString::from)
                .chain([path.into_os_string()]);
            let Command::Png { options, .. } = parse(args).unwrap_or_else(|e| panic!("{e}")) else {
                panic!("Expected PNG command")
            };
            assert_eq!(options, json!({"frames":frames}));
        }

        #[test]
        fn png_validates_input_and_scale() {
            let parse_png = |args: &str| parse(args.split_whitespace().map(OsString::from));
            let Command::Png { options, input, .. } =
                parse_png("png --active --out result.png --scale auto")
                    .unwrap_or_else(|error| panic!("{error}"))
            else {
                panic!("Expected PNG command")
            };
            assert!(input.is_none());
            assert_eq!(options, json!({}));
            assert!(parse_png("png --active --file board.mgcanvas --out result.png").is_err());
            assert!(parse_png("png --active --out result.png --scale NaN").is_err());
            assert!(
                parse_png("png --file board.mgcanvas --out result.png --scale 2 --id 节点").is_ok()
            );
            let Command::Png { options, .. } =
                parse_png("png --active --out result.png --region -32,18,160,120")
                    .unwrap_or_else(|error| panic!("{error}"))
            else {
                panic!("Expected PNG command")
            };
            assert_eq!(
                options["region"],
                json!({"x":-32.0,"y":18.0,"width":160.0,"height":120.0})
            );
            for args in [
                "png --active --out result.png --region 0,0,0,80",
                "png --active --out result.png --region Inf,0,50,80",
                "png --active --out result.png --region 0,0,50,80 --id node",
                "png --active --out result.png --frames frames.json --scale auto",
                "png --active --out result.png --frames frames.json --region 0,0,50,80",
            ] {
                assert!(parse_png(args).is_err());
            }
        }

        #[test]
        fn board_targets_are_explicit_and_live_only() {
            let command = |args: &str| parse(args.split_whitespace().map(OsString::from));
            let Command::Workbench(Request::Call { name, arguments }) =
                command("read --board sample --session page").unwrap()
            else {
                panic!()
            };
            assert_eq!(name, "canvas_read");
            assert_eq!(arguments, json!({"boardId":"sample","sessionId":"page"}));
            assert!(command("call canvas_edit --session page").is_err());
            assert!(command("read --board sample --file sample.mgcanvas").is_err());
            assert!(command("read --board a --board b").is_err());
            assert!(command("boards").is_ok());
        }

        #[test]
        fn self_test_accepts_an_optional_png_path() {
            let command = |args: &str| parse(args.split_whitespace().map(OsString::from));
            assert!(matches!(command("self-test"), Ok(Command::SelfTest(None))));
            assert!(matches!(
                command("self-test --out sample.png"),
                Ok(Command::SelfTest(Some(path))) if path.is_absolute() && path.ends_with("sample.png")
            ));
            assert!(command("self-test --out").is_err());
            assert!(command("self-test --active").is_err());
        }

        #[test]
        fn stdout_escapes_non_ascii_without_losing_unicode() {
            let message = json!({"text":"项目信息📎\n"});
            let line = json_line(&message);
            assert!(line.is_ascii());
            assert_eq!(serde_json::from_str::<Value>(&line).unwrap(), message);
        }
    }
}

#[cfg(windows)]
fn main() {
    std::process::exit(cli::run());
}

#[cfg(not(windows))]
fn main() {
    println!(
        r#"{{"ok":false,"code":"UNSUPPORTED","message":"The desktop CLI is available on Windows."}}"#
    );
    std::process::exit(4);
}
