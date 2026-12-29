use mg_canvas_desktop::desktop_control::{open_input, stage_output, Failure, PROJECT_LIMIT};
use std::{
    ffi::OsStr,
    fs,
    io::{self, Read},
    os::windows::fs::MetadataExt,
    path::Path,
};
use windows::{
    core::{w, PCWSTR},
    Win32::UI::Shell::Common::COMDLG_FILTERSPEC,
};

const MAX_EXPORT_BYTES: usize = 48 * 1024 * 1024;
pub const OUTLINE_EXTENSIONS: &[&str] = &["md", "markdown", "opml", "docx"];

#[derive(Clone, Copy)]
pub enum DocumentExportFormat {
    Pdf,
    Svg,
    PowerPoint,
    Markdown,
    Png,
    PngArchive,
    Html,
    ProjectArchive,
    EditableProject,
    Attachment,
}

impl DocumentExportFormat {
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "pdf" => Some(Self::Pdf),
            "svg" => Some(Self::Svg),
            "pptx" => Some(Self::PowerPoint),
            "md" => Some(Self::Markdown),
            "png" => Some(Self::Png),
            "zip" => Some(Self::PngArchive),
            "html" => Some(Self::Html),
            "mgcanvas" => Some(Self::ProjectArchive),
            "mgcanvas-editable" => Some(Self::EditableProject),
            "attachment" => Some(Self::Attachment),
            _ => None,
        }
    }

    pub fn extension(self) -> &'static str {
        match self {
            Self::Pdf => "pdf",
            Self::Svg => "svg",
            Self::PowerPoint => "pptx",
            Self::Markdown => "md",
            Self::Png => "png",
            Self::PngArchive => "zip",
            Self::Html => "html",
            Self::ProjectArchive | Self::EditableProject => "mgcanvas",
            Self::Attachment => "",
        }
    }

    pub fn project_copy_suffix(self) -> Option<&'static str> {
        match self {
            Self::ProjectArchive => Some(" - 副本"),
            Self::EditableProject => Some(" - 易读"),
            _ => None,
        }
    }

    pub fn dialog(self) -> (PCWSTR, PCWSTR, COMDLG_FILTERSPEC) {
        let (title, extension, name, pattern) = match self {
            Self::Pdf => (
                w!("导出脑图为 PDF"),
                w!("pdf"),
                w!("PDF 文件 (*.pdf)"),
                w!("*.pdf"),
            ),
            Self::Svg => (
                w!("导出为 SVG"),
                w!("svg"),
                w!("SVG 图形 (*.svg)"),
                w!("*.svg"),
            ),
            Self::PowerPoint => (
                w!("导出脑图为 PowerPoint"),
                w!("pptx"),
                w!("PowerPoint 演示文稿 (*.pptx)"),
                w!("*.pptx"),
            ),
            Self::Markdown => (
                w!("导出画布为 Markdown"),
                w!("md"),
                w!("Markdown 文档 (*.md)"),
                w!("*.md"),
            ),
            Self::Png => (
                w!("导出为 PNG"),
                w!("png"),
                w!("PNG 图像 (*.png)"),
                w!("*.png"),
            ),
            Self::PngArchive => (
                w!("批量导出 PNG"),
                w!("zip"),
                w!("ZIP 压缩包 (*.zip)"),
                w!("*.zip"),
            ),
            Self::Html => (
                w!("导出画板为 HTML"),
                w!("html"),
                w!("HTML 网页 (*.html)"),
                w!("*.html"),
            ),
            Self::ProjectArchive | Self::EditableProject => (
                match self {
                    Self::ProjectArchive => w!("导出工程文件"),
                    _ => w!("导出易读工程"),
                },
                w!("mgcanvas"),
                w!("图个明白工程 · Map It Out project (*.mgcanvas)"),
                w!("*.mgcanvas"),
            ),
            Self::Attachment => (w!("保存附件"), w!(""), w!("所有文件 (*.*)"), w!("*.*")),
        };
        (
            title,
            extension,
            COMDLG_FILTERSPEC {
                pszName: name,
                pszSpec: pattern,
            },
        )
    }

    pub fn valid_bytes(self, bytes: &[u8]) -> bool {
        let limit = match self {
            Self::Png => usize::MAX,
            Self::PngArchive => 512 * 1024 * 1024,
            Self::Markdown | Self::Html => 2 * PROJECT_LIMIT,
            Self::ProjectArchive | Self::EditableProject => PROJECT_LIMIT,
            Self::Attachment => mg_canvas_desktop::project_wire::ASSET_LIMIT,
            _ => MAX_EXPORT_BYTES,
        };
        bytes.len() <= limit
            && match self {
                Self::Pdf => bytes.starts_with(b"%PDF-"),
                Self::Svg => bytes.starts_with(b"<?xml ") && bytes.ends_with(b"</svg>\n"),
                Self::PowerPoint | Self::PngArchive => bytes.starts_with(b"PK\x03\x04"),
                Self::Markdown => !bytes.is_empty() && std::str::from_utf8(bytes).is_ok(),
                Self::Png => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
                Self::Html => std::str::from_utf8(bytes).is_ok_and(|text| {
                    text.starts_with("<!doctype html>") && text.trim_end().ends_with("</html>")
                }),
                Self::ProjectArchive => bytes.starts_with(b"PK\x03\x04"),
                Self::EditableProject => std::str::from_utf8(bytes)
                    .is_ok_and(|text| text.starts_with('{') && text.trim_end().ends_with('}')),
                Self::Attachment => true,
            }
    }
}

#[test]
fn png_archive_export_uses_a_separate_zip_target() {
    let format = DocumentExportFormat::parse("zip").unwrap();
    assert_eq!(format.extension(), "zip");
    assert_eq!(format.project_copy_suffix(), None);
    assert!(format.valid_bytes(b"PK\x03\x04"));
    assert!(!format.valid_bytes(b"\x89PNG\r\n\x1a\n"));
}

pub fn read_mindmap_file(path: &Path) -> Result<Vec<u8>, Failure> {
    let extension = path.extension().unwrap_or_default();
    let limit_mib = if extension.eq_ignore_ascii_case("docx") {
        32
    } else {
        4
    };
    let limit = limit_mib * 1024 * 1024;
    let too_large = || Failure::new("TOO_LARGE", format!("文件超过 {limit_mib} MiB。"));
    let file = open_input(path)?;
    let metadata = file.metadata().map_err(Failure::io)?;
    if !metadata.is_file() {
        return Err(Failure::new("INVALID", "请选择普通文件。"));
    }
    if metadata.len() > limit {
        return Err(too_large());
    }
    let name = path
        .file_name()
        .and_then(OsStr::to_str)
        .ok_or_else(|| Failure::new("INVALID", "无法识别文件名。"))?;
    // Windows filenames cannot contain a newline. The remaining bytes are the original file.
    let mut payload = Vec::with_capacity(metadata.len() as usize + name.len() + 1);
    payload.extend_from_slice(name.as_bytes());
    payload.push(b'\n');
    let read = file
        .take(limit + 1)
        .read_to_end(&mut payload)
        .map_err(Failure::io)?;
    if read as u64 > limit {
        return Err(too_large());
    }
    Ok(payload)
}

pub fn save_document_export(path: &Path, bytes: &[u8]) -> Result<(), Failure> {
    if path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("mgcanvas"))
    {
        // Exporting over a closed board needs the same lock, recovery-file
        // checks, revision checks and durable history as Save As.
        return super::desktop_project::ProjectFile::selected(String::new(), path.to_owned())?
            .save_archive_as(bytes);
    }
    let stamp = || match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.is_file() => Ok(Some((
            metadata.creation_time(),
            metadata.last_write_time(),
            metadata.len(),
        ))),
        Ok(_) => Err(Failure::new("INVALID", "请选择普通文件作为导出目标。")),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(Failure::io(error)),
    };
    let expected = stamp()?;
    mg_canvas_desktop::desktop_control::require_unencrypted(path)?;
    let output = stage_output(path, bytes)?;
    if stamp()? != expected {
        return Err(Failure::new(
            "CONFLICT",
            "目标文件已变化，请重新选择保存位置。",
        ));
    }
    output.publish(expected.is_some()).map_err(Failure::io)?;
    Ok(())
}
