use crate::ignore_rules::IgnoreStack;
use serde::Serialize;
use std::{
    collections::HashSet,
    env,
    fmt::Write as FmtWrite,
    fs::{self, File, OpenOptions},
    io::Write,
    path::{Component, Path, PathBuf},
    process::Command,
    sync::{
        atomic::{AtomicU64, Ordering},
        OnceLock,
    },
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

const MAX_TRAVERSAL_DEPTH: usize = 64;
static TEMP_COUNTER: AtomicU64 = AtomicU64::new(1);

fn next_temp_suffix() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let pid = std::process::id();
    let seq = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("{pid}-{nanos}-{seq}")
}

fn create_unique_temp_file(parent: &Path, prefix: &str) -> Result<(PathBuf, File), String> {
    for _ in 0..8 {
        let candidate = parent.join(format!("{prefix}{}.tmp", next_temp_suffix()));
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        match options.open(&candidate) {
            Ok(file) => return Ok((candidate, file)),
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(err) => return Err(err.to_string()),
        }
    }
    Err("Could not allocate a unique temporary file.".into())
}

#[cfg(unix)]
fn copy_existing_permissions(target: &Path, temporary: &Path) {
    if let Ok(meta) = fs::metadata(target) {
        let _ = fs::set_permissions(temporary, meta.permissions());
    }
}

#[cfg(windows)]
fn copy_existing_permissions(target: &Path, temporary: &Path) {
    use std::os::windows::{ffi::OsStrExt, fs::MetadataExt};
    #[link(name = "kernel32")]
    extern "system" {
        fn SetFileAttributesW(lp_file_name: *const u16, dw_file_attributes: u32) -> i32;
    }
    // Preserve Windows HIDDEN (0x2), SYSTEM (0x4), and ARCHIVE (0x20) attributes across atomic replace.
    const PRESERVED_ATTRS: u32 = 0x0000_0002 | 0x0000_0004 | 0x0000_0020;
    if let Ok(meta) = fs::metadata(target) {
        let attrs = meta.file_attributes() & PRESERVED_ATTRS;
        if attrs != 0 {
            let wide: Vec<u16> = temporary
                .as_os_str()
                .encode_wide()
                .chain(std::iter::once(0))
                .collect();
            // SAFETY: `wide` is a valid NUL-terminated UTF-16 path slice alive across this FFI call.
            unsafe {
                let _ = SetFileAttributesW(wide.as_ptr(), attrs);
            }
        }
    }
}

#[cfg(all(not(unix), not(windows)))]
fn copy_existing_permissions(_target: &Path, _temporary: &Path) {}

fn rename_with_transient_retry(temporary: &Path, target: &Path) -> Result<(), String> {
    let retry_delays_ms: &[u64] = &[15, 30, 60, 120, 240];
    let mut attempt = 0usize;
    loop {
        match fs::rename(temporary, target) {
            Ok(()) => return Ok(()),
            Err(err) => {
                let is_transient = err.kind() == std::io::ErrorKind::PermissionDenied
                    || matches!(err.raw_os_error(), Some(5) | Some(32));
                if is_transient && attempt < retry_delays_ms.len() {
                    thread::sleep(Duration::from_millis(retry_delays_ms[attempt]));
                    attempt += 1;
                    continue;
                }
                return Err(err.to_string());
            }
        }
    }
}

fn atomic_write_bytes(target: &Path, prefix: &str, bytes: &[u8]) -> Result<(), String> {
    let parent = target.parent().ok_or("The file has no parent directory.")?;
    let (temporary, file) = create_unique_temp_file(parent, prefix)?;
    let result = (|| -> Result<(), String> {
        {
            let mut file = file;
            file.write_all(bytes).map_err(|error| error.to_string())?;
            file.sync_all().map_err(|error| error.to_string())?;
        }
        copy_existing_permissions(target, &temporary);
        rename_with_transient_retry(&temporary, target)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct FileNode {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub extension: Option<String>,
    pub children: Option<Vec<FileNode>>,
}
#[derive(Serialize)]
pub struct StartupFile {
    pub path: String,
    pub workspace: String,
}
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct DropTarget {
    pub workspace: String,
    pub file: Option<String>,
}
#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct SearchResult {
    pub path: String,
    pub line: usize,
    pub text: String,
}
#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct DecodedTextFile {
    pub content: String,
    pub encoding: String,
    pub byte_len: u64,
}

pub fn decode_text_bytes(bytes: &[u8]) -> DecodedTextFile {
    let byte_len = bytes.len() as u64;
    if let Some(rest) = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        let (cow, _) = encoding_rs::UTF_8.decode_without_bom_handling(rest);
        return DecodedTextFile {
            content: cow.into_owned(),
            encoding: "utf-8-bom".into(),
            byte_len,
        };
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFF, 0xFE]) {
        let (cow, _) = encoding_rs::UTF_16LE.decode_without_bom_handling(rest);
        return DecodedTextFile {
            content: cow.into_owned(),
            encoding: "utf-16le".into(),
            byte_len,
        };
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFE, 0xFF]) {
        let (cow, _) = encoding_rs::UTF_16BE.decode_without_bom_handling(rest);
        return DecodedTextFile {
            content: cow.into_owned(),
            encoding: "utf-16be".into(),
            byte_len,
        };
    }
    let utf8_err = match std::str::from_utf8(bytes) {
        Ok(valid_utf8) => {
            return DecodedTextFile {
                content: valid_utf8.to_string(),
                encoding: "utf-8".into(),
                byte_len,
            };
        }
        Err(err) => err,
    };

    const COMMON_ZH: &str = "的一是不了人我在有他这中大为来上国个到说们时要就出会可也你对生能子那得于着下自之年过发后作里用道行所然家种事成方多经么去法学如都同现当没动面起看定天分还进好小部其些主样理心她本前开但因只从想实日军者意无力它与长把机十民第公此已工使情明性知全三又关点正业外将两高间由问很最重并物手应战向头文体政美相见被利什二等产或新己制身果加西斯月话合回特代内信表化老给世位次度门任常先海通教儿原东声提立及比员解水名真论处走义各入几口认条平系气题活尔更别打女变四神总何电数安少报才结反受目太量再感建务做接必场件计管期市直德资命山金指克许统区保至队形社便空决治展马科司五基眼书非则听白却界达光放强即像难且权思王象完设式色路记南品住告类求据程北边死张该交规万取拉格望觉术领共确传师观清今切院让识候带导争运笑飞风步改收根干造言联持组每济车亲极林服快办议往元英士证近失转夫令准布始怎呢存未远叫台单影具罗字爱击流备兵连调深商算质团集百需价花党华城石级整府离况亚请技际约示复病息究线似官火断精满支视消越器容照须九增研写称企八功吗包片史委乎查轻易于早曾除农找装广显吧阿李标谈吃图念六引历首医局突专费号另周语编姓注订错译词句段页码值列额态";
    const COMMON_KO: &str = "이가을를은는의에하다로고지요안녕세계대사키한글어보기삭제저장번호이름내용시간상태수량메모값열행문서설정추가수정파일폴더목록선택검색변환내보내기가져오기오류경고확인취소닫기열기복사붙여넣기실행취소다시실행제목본문줄칸표데이터결과합계평균최소최대중복공백필터정렬고정숨기기번역언어한국어일본어영어중국어";
    const ENCODING_DETECT_SAMPLE_BYTES: usize = 64 * 1024;
    const ENCODING_ERR_WINDOW_BYTES: usize = 16 * 1024;

    static COMMON_ZH_SET: OnceLock<HashSet<char>> = OnceLock::new();
    static COMMON_KO_SET: OnceLock<HashSet<char>> = OnceLock::new();
    let zh_set = COMMON_ZH_SET.get_or_init(|| COMMON_ZH.chars().collect());
    let ko_set = COMMON_KO_SET.get_or_init(|| COMMON_KO.chars().collect());

    // Anchor the 64 KB sampling window at the first non-ASCII byte so files with a >64 KB
    // ASCII header (e.g., Shift-JIS / EUC-KR / lossy UTF-8 logs/CSV) never get misclassified
    // from an all-ASCII prefix. When the first UTF-8 invalid byte lies past that 64 KB window,
    // also sample a 16 KB window around `utf8_err.valid_up_to()` so >64 KB legacy CJK files
    // whose header happens to contain 2-byte UTF-8-compatible pairs (e.g., GB18030 `系统`,
    // EUC-KR `키/칸/표`, Shift-JIS half-width katakana) are never misclassified as UTF-8.
    let first_non_ascii = bytes.iter().position(|&b| b >= 0x80).unwrap_or(0);
    let sample_start = first_non_ascii.saturating_sub(64);
    let sample_end = (sample_start + ENCODING_DETECT_SAMPLE_BYTES).min(bytes.len());
    let sample = &bytes[sample_start..sample_end];
    let is_last = sample_end == bytes.len();
    let err_pos = utf8_err.valid_up_to();
    // Trigger an additional error-centered sample both when the first invalid UTF-8 byte lies
    // past the 64 KB window AND when it falls in the final 1..3 bytes of a non-final window
    // (where `encoding_rs::UTF_8` buffers incomplete lead bytes without flagging `had_errors`).
    // Sync exclusively on bytes `< 0x30` (never a trailing byte in UTF-8, GB18030, Shift-JIS,
    // or EUC-KR), scanning forward near `search_lo` when `err_pos >= sample_end` so up to 4 KB
    // of valid pre-error context is preserved alongside the error region.
    let err_sample: Option<(&[u8], bool)> = if err_pos >= sample_end {
        let search_lo = err_pos.saturating_sub(4096).max(sample_end);
        let err_start = bytes[search_lo..err_pos]
            .iter()
            .position(|&b| b < 0x30)
            .map(|offset| search_lo + offset)
            .unwrap_or(err_pos);
        let err_end = (err_pos + ENCODING_ERR_WINDOW_BYTES).min(bytes.len());
        if err_start < err_end {
            Some((&bytes[err_start..err_end], err_end == bytes.len()))
        } else {
            None
        }
    } else if !is_last && err_pos.saturating_add(3) >= sample_end {
        let search_lo = err_pos.saturating_sub(256).max(sample_start);
        let err_start = bytes[search_lo..err_pos]
            .iter()
            .rposition(|&b| b < 0x30)
            .map(|offset| search_lo + offset)
            .unwrap_or(err_pos);
        let err_end = (err_pos + ENCODING_ERR_WINDOW_BYTES).min(bytes.len());
        if err_start < err_end {
            Some((&bytes[err_start..err_end], err_end == bytes.len()))
        } else {
            None
        }
    } else {
        None
    };
    let is_whole = sample_start == 0 && sample_end == bytes.len() && err_sample.is_none();

    let candidates: &[(&'static encoding_rs::Encoding, &str)] = &[
        (encoding_rs::GB18030, "gb18030"),
        (encoding_rs::SHIFT_JIS, "shift-jis"),
        (encoding_rs::EUC_KR, "euc-kr"),
        (encoding_rs::UTF_8, "utf-8"),
    ];

    let mut best: Option<(i64, &'static encoding_rs::Encoding, &'static str, Option<String>)> = None;
    for &(enc, label) in candidates {
        let mut decoder = enc.new_decoder();
        let max_len = decoder
            .max_utf8_buffer_length(sample.len())
            .unwrap_or(sample.len().saturating_mul(3).saturating_add(16));
        let mut text = String::with_capacity(max_len);
        let (_, _, mut had_errors) = decoder.decode_to_string(sample, &mut text, is_last);
        let mut err_text = String::new();
        if let Some((err_slice, err_is_last)) = err_sample {
            let mut err_decoder = enc.new_decoder();
            let err_max_len = err_decoder
                .max_utf8_buffer_length(err_slice.len())
                .unwrap_or(err_slice.len().saturating_mul(3).saturating_add(16));
            err_text.reserve(err_max_len);
            let (_, _, err_had_errors) =
                err_decoder.decode_to_string(err_slice, &mut err_text, err_is_last);
            had_errors = had_errors || err_had_errors;
        }
        let mut score: i64 = if had_errors { -10_000 } else { 1_000 };
        let mut kana_count = 0i64;
        let mut common_ko_count = 0i64;
        let mut common_zh_count = 0i64;
        let mut hangul_count = 0i64;
        let mut cjk_count = 0i64;
        let mut valid_wide_utf8_count = 0i64;
        let mut valid_2byte_script_count = 0i64;
        let mut replacement_count = 0i64;
        let mut control_count = 0i64;

        for ch in text.chars().chain(err_text.chars()) {
            if ch != '\u{FFFD}' {
                let code = ch as u32;
                if code >= 0x0800 {
                    valid_wide_utf8_count += 1;
                } else if code >= 0x00C0 {
                    valid_2byte_script_count += 1;
                }
            }
            match ch {
                '\u{FFFD}' => replacement_count += 1,
                '\u{3041}'..='\u{3096}' | '\u{30A1}'..='\u{30FA}' | '\u{30FC}' => kana_count += 1,
                '\u{AC00}'..='\u{D7AF}' => {
                    hangul_count += 1;
                    if ko_set.contains(&ch) {
                        common_ko_count += 1;
                    }
                }
                '\u{4E00}'..='\u{9FFF}' => {
                    cjk_count += 1;
                    if zh_set.contains(&ch) {
                        common_zh_count += 1;
                    }
                }
                c if c.is_control() && !matches!(c, '\n' | '\r' | '\t') => control_count += 1,
                _ => {}
            }
        }

        match label {
            "utf-8" => {
                // 1. Strong statistical evidence for lossy UTF-8 with wide (>= U+0800) chars
                //    (or error-free sample with wide chars).
                // 2. Lossy European/Cyrillic/Greek/Arabic/Hebrew 2-byte UTF-8 (>= U+00C0) with low error ratio
                //    beats error-bearing GB18030/Shift-JIS without ever overriding error-free legacy encodings.
                if !had_errors && replacement_count == 0 && valid_wide_utf8_count > 0 {
                    score = 2_000
                        + valid_wide_utf8_count * 40
                        + valid_2byte_script_count * 25
                        + (common_zh_count + kana_count + common_ko_count) * 35
                        - control_count * 120;
                } else if valid_wide_utf8_count >= 2
                    && replacement_count * 4 <= valid_wide_utf8_count
                {
                    score = 1_000
                        + valid_wide_utf8_count * 40
                        + (common_zh_count + kana_count + common_ko_count) * 35
                        - replacement_count * 100
                        - control_count * 120;
                } else if valid_2byte_script_count >= 3
                    && replacement_count * 3 <= valid_2byte_script_count
                    && control_count == 0
                {
                    score = -10_000
                        + valid_2byte_script_count * 20
                        - replacement_count * 500
                        + 200;
                } else {
                    score = -10_000
                        - replacement_count * 500
                        - control_count * 120
                        + (common_zh_count + kana_count + common_ko_count) * 30
                        + 10;
                }
            }
            "shift-jis" => {
                score -= replacement_count * 500 + control_count * 120;
                score += kana_count * 30 + cjk_count * 2;
            }
            "euc-kr" => {
                score -= replacement_count * 500 + control_count * 120;
                score += common_ko_count * 30 + hangul_count * 2 + cjk_count;
            }
            "gb18030" => {
                score -= replacement_count * 500 + control_count * 120;
                score += common_zh_count * 30 + cjk_count * 3 + 5;
            }
            _ => {
                score -= replacement_count * 500 + control_count * 120;
            }
        }

        let is_better = match &best {
            None => true,
            Some((best_score, _, _, _)) => score > *best_score,
        };
        if is_better {
            best = Some((score, enc, label, if is_whole { Some(text) } else { None }));
        }
    }

    let (encoding, content) = match best {
        Some((_, _, label, Some(whole_text))) => (label.to_string(), whole_text),
        Some((_, enc, label, None)) => {
            let (cow, _, _) = enc.decode(bytes);
            (label.to_string(), cow.into_owned())
        }
        None => {
            let (cow, _, _) = encoding_rs::UTF_8.decode(bytes);
            ("utf-8".into(), cow.into_owned())
        }
    };
    DecodedTextFile {
        content,
        encoding,
        byte_len,
    }
}

pub fn encode_text_bytes(content: &str, encoding: Option<&str>) -> Result<Vec<u8>, String> {
    let enc = encoding.unwrap_or("utf-8").trim().to_ascii_lowercase();
    match enc.as_str() {
        "" | "utf-8" | "utf8" => Ok(content.as_bytes().to_vec()),
        "utf-8-bom" | "utf8-bom" => {
            let mut out = Vec::with_capacity(3 + content.len());
            out.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
            out.extend_from_slice(content.as_bytes());
            Ok(out)
        }
        "gb18030" | "gbk" => {
            let (cow, _, had_unmappable) = encoding_rs::GB18030.encode(content);
            if had_unmappable {
                return Err("Content contains characters that cannot be represented in GB18030. Please switch encoding to UTF-8 before saving.".into());
            }
            Ok(cow.into_owned())
        }
        "shift-jis" | "shift_jis" | "sjis" => {
            let (cow, _, had_unmappable) = encoding_rs::SHIFT_JIS.encode(content);
            if had_unmappable {
                return Err("Content contains characters that cannot be represented in Shift-JIS. Please switch encoding to UTF-8 before saving.".into());
            }
            Ok(cow.into_owned())
        }
        "euc-kr" | "euc_kr" => {
            let (cow, _, had_unmappable) = encoding_rs::EUC_KR.encode(content);
            if had_unmappable {
                return Err("Content contains characters that cannot be represented in EUC-KR. Please switch encoding to UTF-8 before saving.".into());
            }
            Ok(cow.into_owned())
        }
        "utf-16le" | "utf16le" => {
            let mut out = Vec::with_capacity(2 + content.len() * 2);
            out.extend_from_slice(&[0xFF, 0xFE]);
            for unit in content.encode_utf16() {
                out.extend_from_slice(&unit.to_le_bytes());
            }
            Ok(out)
        }
        "utf-16be" | "utf16be" => {
            let mut out = Vec::with_capacity(2 + content.len() * 2);
            out.extend_from_slice(&[0xFE, 0xFF]);
            for unit in content.encode_utf16() {
                out.extend_from_slice(&unit.to_be_bytes());
            }
            Ok(out)
        }
        other => Err(format!("Unsupported text encoding: {other}")),
    }
}

const SAFE_DOTENV_SEGMENTS: &[&str] = &[
    "local",
    "example",
    "sample",
    "template",
    "default",
    "defaults",
    "dist",
    "dev",
    "development",
    "prod",
    "production",
    "stage",
    "staging",
    "test",
    "testing",
    "qa",
    "uat",
    "preview",
    "ci",
    "docker",
    "override",
    "common",
    "shared",
    "base",
    "alpha",
    "beta",
    "rc",
    "sandbox",
    "debug",
    "release",
    "build",
    "serve",
    "server",
    "client",
    "web",
    "desktop",
    "mobile",
    "ios",
    "android",
    "win",
    "windows",
    "mac",
    "macos",
    "linux",
];

fn is_safe_dotenv_name(file_name_lower: &str) -> bool {
    if file_name_lower == ".env" {
        return true;
    }
    let Some(suffix) = file_name_lower.strip_prefix(".env.") else {
        return false;
    };
    !suffix.is_empty()
        && suffix
            .split('.')
            .all(|seg| SAFE_DOTENV_SEGMENTS.contains(&seg))
}

pub fn supported(path: &Path, extensions: &[String]) -> Option<String> {
    let file_name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let kind = match path
        .extension()
        .map(|ext| ext.to_string_lossy().to_lowercase())
        .as_deref()
    {
        Some("md" | "markdown") => "md",
        Some("json" | "jsonl" | "ndjson" | "jsonc") => "json",
        Some("txt" | "log" | "ini" | "cfg" | "conf" | "properties" | "env" | "sql" | "yaml" | "yml" | "toml" | "xml") => "text",
        Some("csv" | "tsv" | "xlsx") => "csv",
        _ if is_safe_dotenv_name(&file_name) => "text",
        _ => return None,
    };
    extensions
        .iter()
        .any(|item| item == kind)
        .then(|| kind.to_string())
}
const MAX_SEARCH_FILE_BYTES: u64 = 5 * 1024 * 1024;
const MAX_SEARCH_RESULTS: usize = 500;
const MAX_IMAGE_FILE_BYTES: u64 = 20 * 1024 * 1024;
const MAX_BINARY_FILE_BYTES: u64 = 50 * 1024 * 1024;
const MAX_TEXT_FILE_BYTES: u64 = 100 * 1024 * 1024;
const MAX_LISTED_ASSETS: usize = 5000;

fn is_xlsx_file(path: &Path) -> bool {
    path.extension()
        .map(|ext| ext.to_string_lossy().eq_ignore_ascii_case("xlsx"))
        .unwrap_or(false)
}

fn image_mime_type(path: &Path) -> Option<&'static str> {
    match path.extension()?.to_string_lossy().to_lowercase().as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        "svg" => Some("image/svg+xml"),
        "bmp" => Some("image/bmp"),
        "ico" => Some("image/x-icon"),
        "avif" => Some("image/avif"),
        _ => None,
    }
}

pub(crate) fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = chunk.get(1).copied().unwrap_or(0) as u32;
        let b2 = chunk.get(2).copied().unwrap_or(0) as u32;
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3f) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

pub(crate) fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    fn val(byte: u8) -> Option<u8> {
        match byte {
            b'A'..=b'Z' => Some(byte - b'A'),
            b'a'..=b'z' => Some(byte - b'a' + 26),
            b'0'..=b'9' => Some(byte - b'0' + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }

    let cleaned: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    if !cleaned.len().is_multiple_of(4) {
        return Err("Invalid base64 payload length.".into());
    }
    let chunks = cleaned.as_chunks::<4>().0;
    let mut out = Vec::with_capacity(chunks.len() * 3);
    for (idx, chunk) in chunks.iter().enumerate() {
        let a = val(chunk[0]).ok_or_else(|| "Invalid base64 character.".to_string())?;
        let b = val(chunk[1]).ok_or_else(|| "Invalid base64 character.".to_string())?;
        out.push((a << 2) | (b >> 4));
        if chunk[2] == b'=' {
            if chunk[3] != b'=' || idx + 1 != chunks.len() {
                return Err("Invalid base64 padding.".into());
            }
        } else {
            let c = val(chunk[2]).ok_or_else(|| "Invalid base64 character.".to_string())?;
            out.push((b << 4) | (c >> 2));
            if chunk[3] == b'=' {
                if idx + 1 != chunks.len() {
                    return Err("Invalid base64 padding.".into());
                }
            } else {
                let d = val(chunk[3]).ok_or_else(|| "Invalid base64 character.".to_string())?;
                out.push((c << 6) | d);
            }
        }
    }
    Ok(out)
}

pub fn read_workspace_image_data_url(root: &Path, path: &Path) -> Result<String, String> {
    let (_, canonical) = resolve_workspace_path(root, path)?;
    if !canonical.is_file() {
        return Err("Image file does not exist.".into());
    }
    let mime = image_mime_type(&canonical)
        .ok_or_else(|| "Unsupported image format.".to_string())?;
    let meta = canonical.metadata().map_err(|error| error.to_string())?;
    if meta.len() > MAX_IMAGE_FILE_BYTES {
        return Err("Image file exceeds the 20 MB preview limit.".into());
    }
    let bytes = fs::read(&canonical).map_err(|error| error.to_string())?;
    Ok(format!("data:{mime};base64,{}", encode_base64(&bytes)))
}

#[tauri::command]
pub async fn read_workspace_image(root: String, path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        read_workspace_image_data_url(Path::new(&root), Path::new(&path))
    })
    .await
    .map_err(|err| err.to_string())?
}

fn ensure_workspace_image_dir(root: &Path, dir: &Path) -> Result<PathBuf, String> {
    let normalized_dir = reject_symlink_or_parent_traversal(
        root,
        dir,
        "Refusing to write image through a symbolic link.",
    )?;
    let canonical_root = root.canonicalize().map_err(|error| error.to_string())?;
    let canonical_dir = if normalized_dir.exists() {
        normalized_dir
            .canonicalize()
            .map_err(|error| error.to_string())?
    } else {
        let mut cursor = normalized_dir.as_path();
        let mut missing_segments: Vec<String> = Vec::new();
        while !cursor.exists() {
            if cursor.symlink_metadata().is_ok() {
                return Err("Cannot operate on a broken symbolic link.".into());
            }
            let dir_name = cursor
                .file_name()
                .ok_or("Invalid image directory name.")?
                .to_string_lossy()
                .into_owned();
            if !valid_entry_name(&dir_name) {
                return Err("Invalid image directory name.".into());
            }
            missing_segments.push(dir_name);
            cursor = cursor
                .parent()
                .ok_or("The image directory has no parent directory.")?;
        }
        let mut created = cursor.canonicalize().map_err(|error| error.to_string())?;
        if created != canonical_root && !created.starts_with(&canonical_root) {
            return Err("Image directory must belong to the current workspace.".into());
        }
        for segment in missing_segments.into_iter().rev() {
            created.push(segment);
        }
        fs::create_dir_all(&created).map_err(|error| error.to_string())?;
        created.canonicalize().map_err(|error| error.to_string())?
    };

    if canonical_dir != canonical_root && !canonical_dir.starts_with(&canonical_root) {
        return Err("Image directory must belong to the current workspace.".into());
    }
    if !canonical_dir.is_dir() {
        return Err("Image target path is not a directory.".into());
    }
    Ok(canonical_dir)
}

pub fn save_workspace_image_in_workspace(
    root: &Path,
    dir: &Path,
    file_name: &str,
    base64_data: &str,
) -> Result<PathBuf, String> {
    if !valid_entry_name(file_name) {
        return Err("Invalid image file name.".into());
    }
    if image_mime_type(Path::new(file_name)).is_none() {
        return Err("Unsupported image file extension.".into());
    }
    let bytes = decode_base64(base64_data)?;
    if bytes.len() as u64 > MAX_IMAGE_FILE_BYTES {
        return Err("Pasted image exceeds the 20 MB limit.".into());
    }
    let canonical_root = root.canonicalize().map_err(|error| error.to_string())?;
    let canonical_dir = ensure_workspace_image_dir(root, dir)?;

    let target = canonical_dir.join(file_name);
    if let Ok(meta) = target.symlink_metadata() {
        if meta.file_type().is_symlink() || is_symlink_or_junction(&target) {
            return Err("Refusing to overwrite a symbolic link.".into());
        }
    }
    atomic_write_bytes(&target, ".folio-img-", &bytes)?;
    Ok(rebase_to_logical_root(root, &canonical_root, &target))
}

#[tauri::command]
pub async fn save_workspace_image(
    root: String,
    dir: String,
    file_name: String,
    base64_data: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        save_workspace_image_in_workspace(
            Path::new(&root),
            Path::new(&dir),
            &file_name,
            &base64_data,
        )
        .map(|path| path.to_string_lossy().into_owned())
    })
    .await
    .map_err(|err| err.to_string())?
}

pub fn copy_image_to_workspace_assets_in_workspace(
    root: &Path,
    source_path: &Path,
    target_dir: &Path,
) -> Result<String, String> {
    let orig_name = source_path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or("Invalid source image name.")?
        .to_string();
    if !valid_entry_name(&orig_name) {
        return Err("Invalid source image name.".into());
    }
    if !source_path.is_file() {
        return Err("Source image file does not exist.".into());
    }
    let canonical_source = source_path
        .canonicalize()
        .map_err(|error| error.to_string())?;
    if !canonical_source.is_file() {
        return Err("Source image file does not exist.".into());
    }
    let canonical_name = canonical_source
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or("Invalid source image name.")?
        .to_string();
    if !valid_entry_name(&canonical_name) {
        return Err("Invalid source image name.".into());
    }
    if image_mime_type(source_path).is_none() || image_mime_type(&canonical_source).is_none() {
        return Err("Unsupported image file extension.".into());
    }
    let meta = canonical_source
        .metadata()
        .map_err(|error| error.to_string())?;
    if meta.len() > MAX_IMAGE_FILE_BYTES {
        return Err("Image file exceeds the 20 MB limit.".into());
    }

    let canonical_dir = ensure_workspace_image_dir(root, target_dir)?;

    let stem = source_path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "image".into());
    let ext = source_path
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_else(|| "png".into());

    if canonical_source.parent() == Some(canonical_dir.as_path()) {
        return Ok(canonical_name);
    }

    let mut candidate_name = orig_name;
    let mut counter = 2u32;
    while canonical_dir.join(&candidate_name).symlink_metadata().is_ok() {
        candidate_name = format!("{stem}-{counter}.{ext}");
        counter += 1;
    }
    let destination = canonical_dir.join(&candidate_name);
    fs::copy(&canonical_source, &destination).map_err(|error| error.to_string())?;
    Ok(candidate_name)
}

#[tauri::command]
pub async fn copy_image_to_workspace_assets(
    root: String,
    source_path: String,
    target_dir: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        copy_image_to_workspace_assets_in_workspace(
            Path::new(&root),
            Path::new(&source_path),
            Path::new(&target_dir),
        )
    })
    .await
    .map_err(|err| err.to_string())?
}

fn can_descend_workspace_dir(
    item: &Path,
    canonical_root: &Path,
    visited: &mut HashSet<PathBuf>,
    depth: usize,
) -> bool {
    if depth >= MAX_TRAVERSAL_DEPTH {
        return false;
    }
    let Ok(canonical_item) = item.canonicalize() else {
        return false;
    };
    if canonical_item != canonical_root && !canonical_item.starts_with(canonical_root) {
        return false;
    }
    visited.insert(canonical_item)
}

fn collect_images_recursive(
    dir: &Path,
    logical_root: &Path,
    canonical_root: &Path,
    ignore: &IgnoreStack,
    visited: &mut HashSet<PathBuf>,
    depth: usize,
    results: &mut Vec<String>,
) {
    if results.len() >= MAX_LISTED_ASSETS || depth > MAX_TRAVERSAL_DEPTH {
        return;
    }
    let Ok(read_dir) = fs::read_dir(dir) else {
        return;
    };
    for entry in read_dir.flatten() {
        if results.len() >= MAX_LISTED_ASSETS {
            break;
        }
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            continue;
        }
        let path = entry.path();
        if is_entry_symlink_or_junction(&path, &file_type) {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        let is_dir = file_type.is_dir();
        if ignore.should_ignore(dir, &path, &name, is_dir) {
            continue;
        }
        if is_dir {
            if can_descend_workspace_dir(&path, canonical_root, visited, depth) {
                let child_ignore = ignore.enter_dir(&path);
                collect_images_recursive(
                    &path,
                    logical_root,
                    canonical_root,
                    &child_ignore,
                    visited,
                    depth + 1,
                    results,
                );
            }
        } else if file_type.is_file() && image_mime_type(&path).is_some() {
            results.push(
                rebase_to_logical_root(logical_root, canonical_root, &path)
                    .to_string_lossy()
                    .into_owned(),
            );
        }
    }
}

pub fn list_workspace_assets_in_workspace(root: &Path, dir: &Path) -> Result<Vec<String>, String> {
    let canonical_root = root.canonicalize().map_err(|error| error.to_string())?;
    if !dir.exists() || !dir.is_dir() {
        return Ok(Vec::new());
    }
    let canonical_dir = dir.canonicalize().map_err(|error| error.to_string())?;
    if canonical_dir != canonical_root && !canonical_dir.starts_with(&canonical_root) {
        return Err("Asset directory must belong to the current workspace.".into());
    }
    let mut ignore = IgnoreStack::for_root(&canonical_root);
    if canonical_dir != canonical_root {
        if let Ok(rel_dir) = canonical_dir.strip_prefix(&canonical_root) {
            let mut cursor = canonical_root.clone();
            for comp in rel_dir.components() {
                if let Component::Normal(part) = comp {
                    let name = part.to_string_lossy();
                    let next = cursor.join(part);
                    if ignore.should_ignore(&cursor, &next, &name, true) {
                        return Ok(Vec::new());
                    }
                    ignore = ignore.enter_dir(&next);
                    cursor = next;
                }
            }
        }
    }
    let mut visited = HashSet::new();
    visited.insert(canonical_dir.clone());
    let mut results = Vec::new();
    collect_images_recursive(
        &canonical_dir,
        root,
        &canonical_root,
        &ignore,
        &mut visited,
        0,
        &mut results,
    );
    results.sort_by_key(|item| item.to_lowercase());
    Ok(results)
}

#[tauri::command]
pub async fn list_workspace_assets(root: String, dir: String) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        list_workspace_assets_in_workspace(Path::new(&root), Path::new(&dir))
    })
    .await
    .map_err(|err| err.to_string())?
}

pub fn read_binary_file_to_base64(path: &Path) -> Result<String, String> {
    if !path.is_file() {
        return Err("Binary file does not exist.".into());
    }
    let canonical = path
        .canonicalize()
        .map_err(|_| "Binary file does not exist.".to_string())?;
    if !canonical.is_file() {
        return Err("Binary file does not exist.".into());
    }
    if !is_xlsx_file(path) || !is_xlsx_file(&canonical) {
        return Err("Only .xlsx workbook files can be read via binary read.".into());
    }
    let meta = canonical.metadata().map_err(|error| error.to_string())?;
    if meta.len() > MAX_BINARY_FILE_BYTES {
        return Err("Binary file exceeds the 50 MB limit.".into());
    }
    let bytes = fs::read(&canonical).map_err(|error| error.to_string())?;
    Ok(encode_base64(&bytes))
}

#[tauri::command]
pub async fn read_binary_file_base64(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || read_binary_file_to_base64(Path::new(&path)))
        .await
        .map_err(|err| err.to_string())?
}

fn has_trailing_dir_syntax(path: &Path) -> bool {
    let raw = path.to_string_lossy();
    raw == "."
        || raw.ends_with('/')
        || raw.ends_with('\\')
        || raw.ends_with("/.")
        || raw.ends_with("\\.")
}

fn resolve_writable_workspace_file(
    root: &Path,
    path: &Path,
    allow_xlsx: bool,
) -> Result<PathBuf, String> {
    if has_trailing_dir_syntax(path) {
        return Err(
            "Target file path must not end with a path separator or directory segment.".into(),
        );
    }
    let normalized_path = reject_symlink_or_parent_traversal(
        root,
        path,
        "Refusing to overwrite a symbolic link.",
    )?;
    let canonical_root = root.canonicalize().map_err(|error| error.to_string())?;
    if let Ok(meta) = normalized_path.symlink_metadata() {
        if meta.file_type().is_symlink() || is_symlink_or_junction(&normalized_path) {
            return Err("Refusing to overwrite a symbolic link.".into());
        }
        let target = normalized_path
            .canonicalize()
            .map_err(|error| error.to_string())?;
        if !target.starts_with(&canonical_root) {
            return Err("The file must belong to the current workspace.".into());
        }
        if !target.is_file() {
            return Err("Target path is not a regular file.".into());
        }
        let valid_kind = if allow_xlsx {
            is_xlsx_file(&target)
        } else {
            !is_xlsx_file(&target)
                && supported(
                    &target,
                    &["md".into(), "json".into(), "text".into(), "csv".into()],
                )
                .is_some()
        };
        if !valid_kind {
            return Err(if allow_xlsx {
                "Only .xlsx workbooks can be saved with binary write.".into()
            } else {
                "Only Markdown, JSON, text, or CSV/TSV files can be saved as text.".into()
            });
        }
        return Ok(target);
    }

    // Re-create a file that was externally deleted while kept open ("Keep Content")
    let file_name = normalized_path
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or("The file has no valid file name.")?;
    if !valid_entry_name(file_name) {
        return Err("Invalid file name.".into());
    }
    let valid_kind = if allow_xlsx {
        is_xlsx_file(&normalized_path)
    } else {
        !is_xlsx_file(&normalized_path)
            && supported(
                &normalized_path,
                &["md".into(), "json".into(), "text".into(), "csv".into()],
            )
            .is_some()
    };
    if !valid_kind {
        return Err(if allow_xlsx {
            "Only .xlsx workbooks can be saved with binary write.".into()
        } else {
            "Only Markdown, JSON, text, or CSV/TSV files can be saved as text.".into()
        });
    }

    let mut missing_dirs: Vec<String> = Vec::new();
    let mut cursor = normalized_path
        .parent()
        .ok_or("The file has no parent directory.")?;
    while cursor.symlink_metadata().is_err() {
        let dir_name = cursor
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or("The file must belong to the current workspace.")?;
        if !valid_entry_name(dir_name) {
            return Err("Invalid parent directory name.".into());
        }
        missing_dirs.push(dir_name.to_string());
        cursor = cursor
            .parent()
            .ok_or("The file must belong to the current workspace.")?;
    }
    let canonical_ancestor = cursor.canonicalize().map_err(|error| error.to_string())?;
    if !canonical_ancestor.starts_with(&canonical_root) {
        return Err("The file must belong to the current workspace.".into());
    }
    if !canonical_ancestor.is_dir() {
        return Err("Target parent path is not a directory.".into());
    }
    let mut target_parent = canonical_ancestor;
    for seg in missing_dirs.into_iter().rev() {
        target_parent.push(seg);
    }
    if !target_parent.exists() {
        fs::create_dir_all(&target_parent).map_err(|error| error.to_string())?;
    }
    let target = target_parent.join(file_name);
    if let Ok(meta) = target.symlink_metadata() {
        if meta.file_type().is_symlink() || is_symlink_or_junction(&target) {
            return Err("Refusing to overwrite a symbolic link.".into());
        }
        if !meta.is_file() {
            return Err("Target path is not a regular file.".into());
        }
    }
    Ok(target)
}

pub fn write_binary_file_in_workspace(
    root: &Path,
    path: &Path,
    base64_data: &str,
) -> Result<(), String> {
    let bytes = decode_base64(base64_data)?;
    if bytes.len() as u64 > MAX_BINARY_FILE_BYTES {
        return Err("Binary file exceeds the 50 MB limit.".into());
    }
    let canonical_path = resolve_writable_workspace_file(root, path, true)?;
    atomic_write_bytes(&canonical_path, ".folio-bin-", &bytes)
}

#[tauri::command]
pub async fn write_binary_file_base64(
    root: String,
    path: String,
    base64_data: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        write_binary_file_in_workspace(Path::new(&root), Path::new(&path), &base64_data)
    })
    .await
    .map_err(|err| err.to_string())?
}

fn validate_export_target_path(path: &Path) -> Result<(PathBuf, String), String> {
    if has_trailing_dir_syntax(path) {
        return Err("Export target path must not end with a directory separator or '.'.".into());
    }
    if path
        .components()
        .any(|component| matches!(component, Component::ParentDir))
    {
        return Err("Export target path must not contain parent '..' segments.".into());
    }
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or("Export target must have a valid file name.")?;
    if !valid_entry_name(file_name) {
        return Err("Export target file name contains invalid or reserved characters.".into());
    }
    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .ok_or("Export target directory does not exist.")?;
    if !parent.is_dir() {
        return Err("Export target directory does not exist.".into());
    }
    let canon_parent = parent
        .canonicalize()
        .map_err(|_| "Export target directory does not exist.".to_string())?;
    let resolved_target = canon_parent.join(file_name);
    if is_symlink_or_junction(path) || is_symlink_or_junction(&resolved_target) {
        return Err("Refusing to overwrite a symbolic link or junction.".into());
    }
    if let Ok(meta) = fs::symlink_metadata(&resolved_target) {
        if meta.file_type().is_symlink() {
            return Err("Refusing to overwrite a symbolic link.".into());
        }
        if meta.is_dir() {
            return Err("Refusing to overwrite an existing directory.".into());
        }
    }
    let ext = resolved_target
        .extension()
        .map(|ext| ext.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    Ok((resolved_target, ext))
}

pub fn export_binary_file_to_path(path: &Path, base64_data: &str) -> Result<(), String> {
    let (resolved_target, ext) = validate_export_target_path(path)?;
    if !matches!(ext.as_str(), "xlsx" | "png" | "svg") {
        return Err("Binary export target must use .xlsx, .png, or .svg.".into());
    }
    let bytes = decode_base64(base64_data)?;
    if bytes.len() as u64 > MAX_BINARY_FILE_BYTES {
        return Err("Exported binary file exceeds the 50 MB limit.".into());
    }
    atomic_write_bytes(&resolved_target, ".folio-exp-bin-", &bytes)
}

#[tauri::command]
pub async fn export_binary_file_base64(path: String, base64_data: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        export_binary_file_to_path(Path::new(&path), &base64_data)
    })
    .await
    .map_err(|err| err.to_string())?
}

pub fn export_text_file_to_path_with_encoding(
    path: &Path,
    content: &str,
    encoding: Option<&str>,
) -> Result<(), String> {
    let (resolved_target, ext) = validate_export_target_path(path)?;
    if !matches!(
        ext.as_str(),
        "html"
            | "htm"
            | "csv"
            | "tsv"
            | "md"
            | "txt"
            | "json"
            | "jsonl"
            | "jsonc"
            | "sql"
            | "svg"
            | "gd"
            | "ts"
            | "yaml"
            | "yml"
            | "toml"
            | "xml"
            | "java"
    ) {
        return Err(
            "Export target must use a supported text extension (.html, .csv, .tsv, .md, .txt, .json, .jsonl, .sql, .svg, .gd, .ts, .yaml, .yml, .toml, .xml, .java)."
                .into(),
        );
    }
    if content.len() as u64 > MAX_TEXT_FILE_BYTES {
        return Err("Exported text file exceeds the 100 MB limit.".into());
    }
    let bytes = encode_text_bytes(content, encoding)?;
    if bytes.len() as u64 > MAX_TEXT_FILE_BYTES {
        return Err("Exported text file exceeds the 100 MB limit.".into());
    }
    atomic_write_bytes(&resolved_target, ".folio-exp-", &bytes)
}

#[cfg(test)]
pub fn export_text_file_to_path(path: &Path, content: &str) -> Result<(), String> {
    export_text_file_to_path_with_encoding(path, content, None)
}

#[tauri::command]
pub async fn export_text_file(
    path: String,
    content: String,
    encoding: Option<String>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        export_text_file_to_path_with_encoding(Path::new(&path), &content, encoding.as_deref())
    })
    .await
    .map_err(|err| err.to_string())?
}

fn reveal_in_explorer_sync(path: &str) -> Result<(), String> {
    let raw = Path::new(path);
    if !raw.exists() {
        return Err("Target file or folder does not exist.".into());
    }
    let clean = strip_verbatim_prefix(&raw.canonicalize().map_err(|error| error.to_string())?);

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        if clean.is_file() {
            let escaped = clean.to_string_lossy().replace('"', "");
            Command::new("explorer.exe")
                .raw_arg(format!("/select,\"{escaped}\""))
                .spawn()
                .map_err(|error| error.to_string())?;
        } else {
            Command::new("explorer.exe")
                .arg(&clean)
                .spawn()
                .map_err(|error| error.to_string())?;
        }
        Ok(())
    }

    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg("-R")
            .arg(&clean)
            .spawn()
            .map_err(|error| error.to_string())?;
        Ok(())
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let target_dir = if clean.is_dir() {
            clean.as_path()
        } else {
            clean.parent().unwrap_or(clean.as_path())
        };
        Command::new("xdg-open")
            .arg(target_dir)
            .spawn()
            .map_err(|error| error.to_string())?;
        Ok(())
    }
}

#[tauri::command]
pub async fn reveal_in_explorer(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || reveal_in_explorer_sync(&path))
        .await
        .map_err(|err| err.to_string())?
}

fn percent_encode_external_url(url: &str) -> String {
    let mut out = String::with_capacity(url.len());
    for byte in url.as_bytes() {
        match byte {
            b' ' | b'"' | b'<' | b'>' | 0x80..=0xFF => {
                let _ = write!(&mut out, "%{byte:02X}");
            }
            _ => out.push(*byte as char),
        }
    }
    out
}

pub fn validate_external_url(url: &str) -> Result<String, String> {
    let trimmed = url.trim();
    if trimmed.is_empty()
        || trimmed.chars().any(|ch| ch.is_control())
        || trimmed.len() > 2048
    {
        return Err("Invalid external URL.".into());
    }
    let parsed = tauri::Url::parse(trimmed).map_err(|_| "Invalid external URL.".to_string())?;
    if !matches!(parsed.scheme(), "https" | "http" | "mailto") {
        return Err("Only http://, https://, and mailto: links can be opened externally.".into());
    }
    let encoded = percent_encode_external_url(parsed.as_str());
    if encoded.len() > 4096 {
        return Err("Invalid external URL.".into());
    }
    Ok(encoded)
}

#[tauri::command]
pub fn open_external_url(url: String) -> Result<(), String> {
    let safe = validate_external_url(&url)?;

    #[cfg(target_os = "windows")]
    {
        Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", &safe])
            .spawn()
            .map_err(|error| error.to_string())?;
        Ok(())
    }

    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&safe)
            .spawn()
            .map_err(|error| error.to_string())?;
        Ok(())
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(&safe)
            .spawn()
            .map_err(|error| error.to_string())?;
        Ok(())
    }
}

fn scan_with_ignore(
    path: &Path,
    canonical_root: &Path,
    extensions: &[String],
    ignore: &IgnoreStack,
    visited: &mut HashSet<PathBuf>,
    depth: usize,
) -> Vec<FileNode> {
    if depth > MAX_TRAVERSAL_DEPTH {
        return Vec::new();
    }
    let mut nodes = fs::read_dir(path)
        .ok()
        .into_iter()
        .flatten()
        .filter_map(|entry| {
            let entry = entry.ok()?;
            let file_type = entry.file_type().ok()?;
            if file_type.is_symlink() {
                return None;
            }
            let item = entry.path();
            if is_entry_symlink_or_junction(&item, &file_type) {
                return None;
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            let is_dir = file_type.is_dir();
            if ignore.should_ignore(path, &item, &name, is_dir) {
                return None;
            }
            if is_dir {
                if !can_descend_workspace_dir(&item, canonical_root, visited, depth) {
                    return None;
                }
                let child_ignore = ignore.enter_dir(&item);
                Some(FileNode {
                    name,
                    path: item.to_string_lossy().into_owned(),
                    is_dir: true,
                    extension: None,
                    children: Some(scan_with_ignore(
                        &item,
                        canonical_root,
                        extensions,
                        &child_ignore,
                        visited,
                        depth + 1,
                    )),
                })
            } else if file_type.is_file() {
                supported(&item, extensions).map(|extension| FileNode {
                    name,
                    path: item.to_string_lossy().into_owned(),
                    is_dir: false,
                    extension: Some(extension),
                    children: None,
                })
            } else {
                None
            }
        })
        .collect::<Vec<_>>();
    nodes.sort_by_key(|node| (!node.is_dir, node.name.to_lowercase()));
    nodes
}

pub fn scan(path: &Path, extensions: &[String]) -> Vec<FileNode> {
    let Ok(canonical_root) = path.canonicalize() else {
        return Vec::new();
    };
    let ignore = IgnoreStack::for_root(path);
    let mut visited = HashSet::new();
    visited.insert(canonical_root.clone());
    scan_with_ignore(path, &canonical_root, extensions, &ignore, &mut visited, 0)
}
pub fn scan_root(path: &Path, extensions: &[String]) -> Result<Vec<FileNode>, String> {
    if !path.exists() {
        return Err("Workspace folder does not exist or has been deleted.".into());
    }
    if !path.is_dir() {
        return Err("Workspace path is not a folder.".into());
    }
    fs::read_dir(path).map_err(|error| error.to_string())?;
    Ok(scan(path, extensions))
}

#[tauri::command]
pub async fn scan_workspace(
    root: String,
    extensions: Vec<String>,
) -> Result<Vec<FileNode>, String> {
    tauri::async_runtime::spawn_blocking(move || scan_root(Path::new(&root), &extensions))
        .await
        .map_err(|err| err.to_string())?
}

pub fn filter_existing_dirs(paths: &[String]) -> Vec<String> {
    paths
        .iter()
        .filter(|path| Path::new(path).is_dir())
        .cloned()
        .collect()
}

#[tauri::command]
pub async fn filter_existing_directories(paths: Vec<String>) -> Vec<String> {
    tauri::async_runtime::spawn_blocking(move || filter_existing_dirs(&paths))
        .await
        .unwrap_or_default()
}
pub fn read_text_file_decoded(path: &Path) -> Result<DecodedTextFile, String> {
    if !path.is_file() {
        return Err("Target file does not exist.".into());
    }
    let canonical = path
        .canonicalize()
        .map_err(|_| "Target file does not exist.".to_string())?;
    if !canonical.is_file() {
        return Err("Target file does not exist.".into());
    }
    let allowed = allowed_extensions();
    if is_xlsx_file(path)
        || is_xlsx_file(&canonical)
        || supported(path, &allowed).is_none()
        || supported(&canonical, &allowed).is_none()
    {
        return Err(
            "Only supported text document formats (.md, .json, .csv, .tsv, .txt, .log, .ini, .cfg, .conf, .properties, .env, .sql, .yaml, .yml, .toml, .xml) can be read as text."
                .into(),
        );
    }
    let meta = canonical.metadata().map_err(|error| error.to_string())?;
    if meta.len() > MAX_TEXT_FILE_BYTES {
        return Err("File exceeds the 100 MB text reader limit.".into());
    }
    let bytes = fs::read(&canonical).map_err(|error| error.to_string())?;
    Ok(decode_text_bytes(&bytes))
}
#[tauri::command]
pub async fn read_text_file(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        read_text_file_decoded(Path::new(&path)).map(|decoded| decoded.content)
    })
    .await
    .map_err(|err| err.to_string())?
}
#[tauri::command]
pub async fn read_text_file_with_encoding(path: String) -> Result<DecodedTextFile, String> {
    tauri::async_runtime::spawn_blocking(move || read_text_file_decoded(Path::new(&path)))
        .await
        .map_err(|err| err.to_string())?
}
pub fn write_text_file_in_workspace_with_encoding(
    root: &Path,
    path: &Path,
    content: &str,
    encoding: Option<&str>,
) -> Result<(), String> {
    let bytes = encode_text_bytes(content, encoding)?;
    let path = resolve_writable_workspace_file(root, path, false)?;
    atomic_write_bytes(&path, ".folio-", &bytes)
}
#[cfg(test)]
pub fn write_text_file_in_workspace(root: &Path, path: &Path, content: &str) -> Result<(), String> {
    write_text_file_in_workspace_with_encoding(root, path, content, None)
}
#[tauri::command]
pub async fn write_text_file(
    root: String,
    path: String,
    content: String,
    encoding: Option<String>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        write_text_file_in_workspace_with_encoding(
            Path::new(&root),
            Path::new(&path),
            &content,
            encoding.as_deref(),
        )
    })
    .await
    .map_err(|err| err.to_string())?
}
fn allowed_extensions() -> Vec<String> {
    vec!["md".into(), "json".into(), "text".into(), "csv".into()]
}
fn normalize_path_for_symlink_check(path: &Path) -> PathBuf {
    let mut components: Vec<Component<'_>> = Vec::new();
    for component in path.components() {
        match component {
            Component::CurDir => {
                if components.is_empty() {
                    components.push(component);
                }
            }
            Component::Normal(part) if part == "." => {
                // Verbatim paths (`\\?\...`) emit `.` as `Component::Normal(".")`.
                if components.is_empty() {
                    components.push(Component::CurDir);
                }
            }
            other => components.push(other),
        }
    }
    if components.is_empty() {
        return path.to_path_buf();
    }
    let mut normalized = PathBuf::new();
    for component in components {
        normalized.push(component.as_os_str());
    }
    normalized
}

fn is_symlink_or_junction(path: &Path) -> bool {
    if fs::symlink_metadata(path).is_ok_and(|meta| meta.file_type().is_symlink()) {
        return true;
    }
    #[cfg(windows)]
    {
        if fs::read_link(path).is_ok() {
            return true;
        }
    }
    false
}

fn is_entry_symlink_or_junction(path: &Path, file_type: &fs::FileType) -> bool {
    if file_type.is_symlink() {
        return true;
    }
    #[cfg(windows)]
    {
        if file_type.is_dir() && fs::read_link(path).is_ok() {
            return true;
        }
    }
    #[cfg(not(windows))]
    {
        let _ = path;
    }
    false
}

fn is_parent_dir_component(comp: &Component<'_>) -> bool {
    matches!(comp, Component::ParentDir)
        || matches!(comp, Component::Normal(part) if *part == "..")
}

fn path_components_equal(left: &Component<'_>, right: &Component<'_>) -> bool {
    if left == right {
        return true;
    }
    #[cfg(windows)]
    {
        left.as_os_str().to_string_lossy().to_lowercase()
            == right.as_os_str().to_string_lossy().to_lowercase()
    }
    #[cfg(not(windows))]
    {
        false
    }
}

fn match_normalized_root_prefix(
    base: &Path,
    normalized_target: &Path,
    target_comp_count: usize,
) -> Option<usize> {
    let base_clean = strip_verbatim_prefix(&normalize_path_for_symlink_check(base));
    let target_clean = strip_verbatim_prefix(normalized_target);
    let base_comps: Vec<Component<'_>> = base_clean.components().collect();
    let target_comps: Vec<Component<'_>> = target_clean.components().collect();
    if base_comps.is_empty()
        || target_comps.len() != target_comp_count
        || target_comps.len() < base_comps.len()
    {
        return None;
    }
    if base_comps
        .iter()
        .zip(target_comps.iter())
        .all(|(b, t)| path_components_equal(b, t))
    {
        Some(base_comps.len())
    } else {
        None
    }
}

fn reject_symlink_or_parent_traversal(
    root: &Path,
    path: &Path,
    symlink_err: &str,
) -> Result<PathBuf, String> {
    let normalized_input = normalize_path_for_symlink_check(path);
    let canon_root = root.canonicalize().map_err(|error| error.to_string())?;
    let input_comps: Vec<Component<'_>> = normalized_input.components().collect();

    if let Some(root_len) =
        match_normalized_root_prefix(root, &normalized_input, input_comps.len()).or_else(|| {
            match_normalized_root_prefix(&canon_root, &normalized_input, input_comps.len())
        })
    {
        let mut cursor = PathBuf::new();
        for comp in &input_comps[..root_len] {
            cursor.push(comp.as_os_str());
        }
        for comp in &input_comps[root_len..] {
            if is_parent_dir_component(comp) {
                return Err("Refusing path containing parent directory traversal ('..').".into());
            }
            cursor.push(comp.as_os_str());
            if is_symlink_or_junction(&cursor) {
                return Err(symlink_err.into());
            }
        }
        return Ok(normalized_input);
    }

    if input_comps.iter().any(is_parent_dir_component) {
        return Err("Refusing path containing parent directory traversal ('..').".into());
    }
    let has_root_or_prefix = matches!(
        input_comps.first(),
        Some(Component::Prefix(_) | Component::RootDir)
    );
    let mut entered_root = !has_root_or_prefix
        && Path::new(".")
            .canonicalize()
            .ok()
            .is_some_and(|cwd| cwd.starts_with(&canon_root));
    let mut cursor = PathBuf::new();
    for (idx, comp) in input_comps.iter().enumerate() {
        cursor.push(comp.as_os_str());
        if matches!(comp, Component::Normal(_)) {
            if is_symlink_or_junction(&cursor) {
                if entered_root {
                    return Err(symlink_err.into());
                }
                let is_strict_root_ancestor = cursor.canonicalize().ok().is_some_and(|canon_p| {
                    canon_root != canon_p && canon_root.starts_with(&canon_p)
                });
                if !is_strict_root_ancestor {
                    return Err(symlink_err.into());
                }
            } else if !entered_root
                && cursor
                    .canonicalize()
                    .ok()
                    .is_some_and(|canon_p| canon_p.starts_with(&canon_root))
            {
                entered_root = true;
            }
        } else if !entered_root {
            let is_complete_anchor = matches!(comp, Component::RootDir)
                || (matches!(comp, Component::Prefix(_))
                    && !matches!(input_comps.get(idx + 1), Some(Component::RootDir)));
            if is_complete_anchor
                && cursor
                    .canonicalize()
                    .ok()
                    .is_some_and(|canon_p| canon_p.starts_with(&canon_root))
            {
                entered_root = true;
            }
        }
    }
    Ok(normalized_input)
}

fn resolve_workspace_path(root: &Path, path: &Path) -> Result<(PathBuf, PathBuf), String> {
    let root = root.canonicalize().map_err(|error| error.to_string())?;
    let normalized_path = normalize_path_for_symlink_check(path);
    let path = if normalized_path.symlink_metadata().is_ok() {
        normalized_path
            .canonicalize()
            .map_err(|_| "Cannot operate on a broken or external symbolic link.".to_string())?
    } else {
        let parent = normalized_path
            .parent()
            .ok_or("The target path has no parent directory.")?
            .canonicalize()
            .map_err(|error| error.to_string())?;
        let name = normalized_path
            .file_name()
            .ok_or("The target path has no file name.")?;
        parent.join(name)
    };
    if path == root || !path.starts_with(&root) {
        return Err("The path must belong to the current workspace.".into());
    }
    Ok((root, path))
}
fn is_windows_reserved_device_name(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or(name).trim_end_matches(' ');
    matches!(
        stem.to_ascii_uppercase().as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    )
}
fn valid_entry_name(name: &str) -> bool {
    let trimmed = name.trim();
    if trimmed.is_empty()
        || trimmed != name
        || name == "."
        || name == ".."
        || name.ends_with('.')
        || name.contains('/')
        || name.contains('\\')
        || name.contains(':')
        || name.chars().any(|ch| ch.is_control() || matches!(ch, '<' | '>' | '"' | '|' | '?' | '*'))
        || is_windows_reserved_device_name(name)
    {
        return false;
    }
    let path = Path::new(name);
    path.components().count() == 1
        && matches!(path.components().next(), Some(Component::Normal(_)))
}
pub fn create_workspace_entry_in_workspace(
    root: &Path,
    path: &Path,
    is_dir: bool,
) -> Result<(), String> {
    if !is_dir && has_trailing_dir_syntax(path) {
        return Err(
            "Target file path must not end with a path separator or directory segment.".into(),
        );
    }
    let normalized_input = reject_symlink_or_parent_traversal(
        root,
        path,
        "Refusing to create entry through a symbolic link.",
    )?;
    let entry_name = normalized_input
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or("The name must not contain a path or invalid characters.")?;
    if !valid_entry_name(entry_name) {
        return Err("The name must not contain a path or invalid characters.".into());
    }
    let (_, path) = resolve_workspace_path(root, &normalized_input)?;
    if path.symlink_metadata().is_ok() {
        return Err("A file or folder with this name already exists.".into());
    }
    if is_dir {
        fs::create_dir(&path).map_err(|error| error.to_string())
    } else if is_xlsx_file(&path) || supported(&path, &allowed_extensions()).is_none() {
        Err("New files must use a supported format (.md, .markdown, .json, .jsonl, .ndjson, .jsonc, .csv, .tsv, .txt, .log, .ini, .cfg, .conf, .properties, .env, .sql, .yaml, .yml, .toml, or .xml).".into())
    } else {
        OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
            .and_then(|file| file.sync_all())
            .map_err(|error| error.to_string())
    }
}
#[tauri::command]
pub async fn create_workspace_entry(
    root: String,
    path: String,
    is_dir: bool,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        create_workspace_entry_in_workspace(Path::new(&root), Path::new(&path), is_dir)
    })
    .await
    .map_err(|err| err.to_string())?
}
fn rebase_to_logical_root(logical_root: &Path, canon_root: &Path, canon_target: &Path) -> PathBuf {
    if let Ok(rel) = canon_target.strip_prefix(canon_root) {
        return strip_verbatim_prefix(logical_root).join(rel);
    }
    strip_verbatim_prefix(canon_target)
}

pub fn rename_workspace_entry_in_workspace(
    root: &Path,
    path: &Path,
    new_name: &str,
) -> Result<PathBuf, String> {
    if !valid_entry_name(new_name) {
        return Err("The new name must not contain a path or invalid characters.".into());
    }
    let raw_has_trailing_dir = has_trailing_dir_syntax(path);
    let normalized_input =
        reject_symlink_or_parent_traversal(root, path, "Refusing to rename a symbolic link.")?;
    let (canon_root, path) = resolve_workspace_path(root, &normalized_input)?;
    let src_meta = path
        .symlink_metadata()
        .map_err(|_| "The source file or folder does not exist.".to_string())?;
    if src_meta.is_file() && raw_has_trailing_dir {
        return Err("Target file path must not end with a directory separator or '.'.".into());
    }
    let parent = path
        .parent()
        .ok_or("The target path has no parent directory.")?;
    let current_name = path
        .file_name()
        .ok_or("The source path has no file name.")?
        .to_string_lossy()
        .into_owned();
    if current_name == new_name {
        return Ok(rebase_to_logical_root(root, &canon_root, &path));
    }
    let target = parent.join(new_name);
    let target_meta = target.symlink_metadata().ok();
    let target_is_symlink = target_meta
        .as_ref()
        .is_some_and(|meta| meta.file_type().is_symlink())
        || is_symlink_or_junction(&target);
    let same_underlying_entry = !target_is_symlink
        && target
            .canonicalize()
            .ok()
            .is_some_and(|canon_target| canon_target == path);
    if !same_underlying_entry && target_meta.is_some() {
        return Err("A file or folder with this name already exists.".into());
    }
    if src_meta.is_file() {
        if supported(&target, &allowed_extensions()).is_none() {
            return Err("Files must use a supported format (.md, .markdown, .json, .jsonl, .ndjson, .jsonc, .csv, .tsv, .xlsx, .txt, .log, .ini, .cfg, .conf, .properties, .env, .sql, .yaml, .yml, .toml, or .xml).".into());
        }
        if is_xlsx_file(&path) != is_xlsx_file(&target) {
            return Err("Cannot change file extension between binary .xlsx and text formats.".into());
        }
    }
    if same_underlying_entry {
        let mut temp = parent.join(format!(".folio-rename-{}.tmp", next_temp_suffix()));
        while temp.symlink_metadata().is_ok() {
            temp = parent.join(format!(".folio-rename-{}.tmp", next_temp_suffix()));
        }
        rename_with_transient_retry(&path, &temp)?;
        if let Err(err) = rename_with_transient_retry(&temp, &target) {
            let _ = rename_with_transient_retry(&temp, &path);
            return Err(err);
        }
    } else {
        rename_with_transient_retry(&path, &target)?;
    }
    Ok(rebase_to_logical_root(root, &canon_root, &target))
}
#[tauri::command]
pub async fn rename_workspace_entry(
    root: String,
    path: String,
    new_name: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        rename_workspace_entry_in_workspace(Path::new(&root), Path::new(&path), &new_name)
            .map(|path| path.to_string_lossy().into_owned())
    })
    .await
    .map_err(|err| err.to_string())?
}
pub(crate) fn strip_verbatim_prefix(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    if text
        .as_bytes()
        .get(..8)
        .is_some_and(|p| p.eq_ignore_ascii_case(br"\\?\UNC\"))
    {
        return PathBuf::from(format!(r"\\{}", &text[8..]));
    }
    if let Some(stripped) = text.strip_prefix(r"\\?\") {
        return PathBuf::from(stripped);
    }
    path.to_path_buf()
}

fn delete_workspace_entry_with<F>(root: &Path, path: &Path, deleter: F) -> Result<(), String>
where
    F: FnOnce(&Path) -> Result<(), String>,
{
    let trailing_dir_syntax = has_trailing_dir_syntax(path);
    let normalized_input =
        reject_symlink_or_parent_traversal(root, path, "Refusing to delete a symbolic link.")?;
    let (_, canonical) = resolve_workspace_path(root, &normalized_input)?;
    if trailing_dir_syntax && canonical.is_file() {
        return Err("Target file path must not end with a directory separator or '.'.".to_string());
    }
    let normalized = strip_verbatim_prefix(&canonical);
    deleter(&normalized)
}

pub fn delete_workspace_entry_in_workspace(root: &Path, path: &Path) -> Result<(), String> {
    delete_workspace_entry_with(root, path, |target| {
        trash::delete(target).map_err(|error| error.to_string())
    })
}
#[tauri::command]
pub async fn delete_workspace_entry(root: String, path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        delete_workspace_entry_in_workspace(Path::new(&root), Path::new(&path))
    })
    .await
    .map_err(|err| err.to_string())?
}
#[tauri::command]
pub fn startup_file() -> Option<StartupFile> {
    let supported_types = vec![
        "md".to_string(),
        "json".to_string(),
        "text".to_string(),
        "csv".to_string(),
    ];
    env::args_os().skip(1).find_map(|argument| {
        let raw_path = PathBuf::from(argument);
        if let Ok(meta) = fs::symlink_metadata(&raw_path) {
            if meta.file_type().is_symlink() {
                return None;
            }
        }
        let canonical = raw_path.canonicalize().ok()?;
        if !canonical.is_file() || supported(&canonical, &supported_types).is_none() {
            return None;
        }
        let path = strip_verbatim_prefix(&canonical);
        Some(StartupFile {
            path: path.to_string_lossy().into_owned(),
            workspace: path.parent()?.to_string_lossy().into_owned(),
        })
    })
}
#[tauri::command]
pub fn startup_targets() -> Vec<DropTarget> {
    let args: Vec<String> = env::args_os()
        .map(|arg| arg.to_string_lossy().into_owned())
        .collect();
    let cwd = env::current_dir()
        .ok()
        .map(|dir| dir.to_string_lossy().into_owned());
    resolve_cli_targets(&args, cwd.as_deref())
}
enum LineMatcher {
    PlainInsensitive(String),
    PlainSensitive(String),
    Regex(regex::Regex),
}

const MAX_SEARCH_SNIPPET_CHARS: usize = 400;

impl LineMatcher {
    fn build(query: &str, case_sensitive: bool, is_regex: bool) -> Result<Option<Self>, String> {
        if query.trim().is_empty() {
            return Ok(None);
        }
        if is_regex {
            let compiled = regex::RegexBuilder::new(query)
                .case_insensitive(!case_sensitive)
                .build()
                .map_err(|error| format!("Invalid regular expression: {error}"))?;
            Ok(Some(Self::Regex(compiled)))
        } else if case_sensitive {
            Ok(Some(Self::PlainSensitive(query.to_string())))
        } else {
            Ok(Some(Self::PlainInsensitive(query.to_lowercase())))
        }
    }

    fn find_match_start(&self, line: &str) -> Option<usize> {
        match self {
            Self::PlainInsensitive(needle) => {
                let lowered = line.to_lowercase();
                let pos = lowered.find(needle)?;
                if line.is_ascii() {
                    Some(pos)
                } else {
                    // Map byte offset in `lowered` back to exact byte offset in `line`
                    // even when case-expanding ('İ' -> "i\u{0307}") and case-shrinking ('ẞ' -> "ß", 'K' -> "k")
                    // Unicode chars cancel out in total byte length or a match starts mid-expansion.
                    let mut lowered_bytes = 0usize;
                    for (byte_idx, ch) in line.char_indices() {
                        let ch_lower_len: usize = ch.to_lowercase().map(char::len_utf8).sum();
                        if lowered_bytes + ch_lower_len > pos {
                            return Some(byte_idx);
                        }
                        lowered_bytes += ch_lower_len;
                    }
                    Some(line.len())
                }
            }
            Self::PlainSensitive(needle) => line.find(needle),
            Self::Regex(re) => re.find(line).map(|m| m.start()),
        }
    }
}

fn truncate_search_line_snippet(line: &str, match_byte_start: usize, max_chars: usize) -> String {
    if line.len() <= max_chars {
        return line.to_string();
    }
    let chars: Vec<(usize, char)> = line.char_indices().collect();
    if chars.len() <= max_chars {
        return line.to_string();
    }
    let match_char_idx = chars
        .binary_search_by_key(&match_byte_start, |(byte_idx, _)| *byte_idx)
        .unwrap_or_else(|idx| idx.min(chars.len().saturating_sub(1)));
    let before = max_chars / 3;
    let start_char = match_char_idx.saturating_sub(before);
    let end_char = (start_char + max_chars).min(chars.len());
    let start_char = end_char.saturating_sub(max_chars);
    let start_byte = chars[start_char].0;
    let end_byte = if end_char < chars.len() {
        chars[end_char].0
    } else {
        line.len()
    };
    let mut out = String::with_capacity(end_byte - start_byte + 8);
    if start_char > 0 {
        out.push('…');
    }
    out.push_str(&line[start_byte..end_byte]);
    if end_char < chars.len() {
        out.push('…');
    }
    out
}

struct SearchWalkContext<'a> {
    canonical_root: &'a Path,
    extensions: &'a [String],
    matcher: &'a LineMatcher,
    visited: HashSet<PathBuf>,
    results: &'a mut Vec<SearchResult>,
}

fn collect_files_with_matcher(
    path: &Path,
    ignore: &IgnoreStack,
    depth: usize,
    ctx: &mut SearchWalkContext<'_>,
) {
    if ctx.results.len() >= MAX_SEARCH_RESULTS || depth > MAX_TRAVERSAL_DEPTH {
        return;
    }
    let Ok(read_dir) = fs::read_dir(path) else {
        return;
    };
    let mut entries: Vec<_> = read_dir.flatten().collect();
    entries.sort_by(|left, right| {
        let left_is_dir = left.file_type().map(|ft| ft.is_dir()).unwrap_or(false);
        let right_is_dir = right.file_type().map(|ft| ft.is_dir()).unwrap_or(false);
        left_is_dir
            .cmp(&right_is_dir)
            .then_with(|| {
                left.file_name()
                    .to_string_lossy()
                    .to_lowercase()
                    .cmp(&right.file_name().to_string_lossy().to_lowercase())
            })
    });
    for entry in entries {
        if ctx.results.len() >= MAX_SEARCH_RESULTS {
            break;
        }
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            continue;
        }
        let item = entry.path();
        if is_entry_symlink_or_junction(&item, &file_type) {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        let is_dir = file_type.is_dir();
        if ignore.should_ignore(path, &item, &name, is_dir) {
            continue;
        }
        if is_dir {
            if can_descend_workspace_dir(&item, ctx.canonical_root, &mut ctx.visited, depth) {
                let child_ignore = ignore.enter_dir(&item);
                collect_files_with_matcher(&item, &child_ignore, depth + 1, ctx);
            }
        } else if file_type.is_file() && supported(&item, ctx.extensions).is_some() {
            let is_binary_sheet = item
                .extension()
                .map(|e| e.to_string_lossy().eq_ignore_ascii_case("xlsx"))
                .unwrap_or(false);
            if is_binary_sheet {
                continue;
            }
            let within_limit = item
                .metadata()
                .map(|meta| meta.len() <= MAX_SEARCH_FILE_BYTES)
                .unwrap_or(false);
            if !within_limit {
                continue;
            }
            if let Ok(decoded) = read_text_file_decoded(&item) {
                for (index, line) in decoded.content.lines().enumerate() {
                    if let Some(match_start) = ctx.matcher.find_match_start(line) {
                        ctx.results.push(SearchResult {
                            path: item.to_string_lossy().into_owned(),
                            line: index + 1,
                            text: truncate_search_line_snippet(
                                line,
                                match_start,
                                MAX_SEARCH_SNIPPET_CHARS,
                            ),
                        });
                        if ctx.results.len() >= MAX_SEARCH_RESULTS {
                            break;
                        }
                    }
                }
            }
        }
    }
}

pub fn collect_files_with_options(
    path: &Path,
    extensions: &[String],
    query: &str,
    case_sensitive: bool,
    is_regex: bool,
    results: &mut Vec<SearchResult>,
) -> Result<(), String> {
    let Some(matcher) = LineMatcher::build(query, case_sensitive, is_regex)? else {
        return Ok(());
    };
    let Ok(canonical_root) = path.canonicalize() else {
        return Ok(());
    };
    let ignore = IgnoreStack::for_root(path);
    let mut visited = HashSet::new();
    visited.insert(canonical_root.clone());
    let mut ctx = SearchWalkContext {
        canonical_root: &canonical_root,
        extensions,
        matcher: &matcher,
        visited,
        results,
    };
    collect_files_with_matcher(path, &ignore, 0, &mut ctx);
    Ok(())
}

#[cfg(test)]
pub fn collect_files(
    path: &Path,
    extensions: &[String],
    query: &str,
    results: &mut Vec<SearchResult>,
) {
    let _ = collect_files_with_options(path, extensions, query, false, false, results);
}

#[tauri::command]
pub async fn search_workspace(
    root: String,
    extensions: Vec<String>,
    query: String,
    case_sensitive: Option<bool>,
    is_regex: Option<bool>,
) -> Result<Vec<SearchResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut results = Vec::new();
        collect_files_with_options(
            &PathBuf::from(root),
            &extensions,
            &query,
            case_sensitive.unwrap_or(false),
            is_regex.unwrap_or(false),
            &mut results,
        )?;
        Ok(results)
    })
    .await
    .map_err(|err| err.to_string())?
}

pub fn resolve_drop_path_with_root(
    raw: &Path,
    active_root: Option<&Path>,
) -> Result<DropTarget, String> {
    if !raw.exists() {
        return Err("The dropped path does not exist.".into());
    }
    let canonical_raw = raw.canonicalize().map_err(|error| error.to_string())?;
    let resolved = if let Some(logical_root) = active_root {
        if let Ok(canonical_root) = logical_root.canonicalize() {
            if canonical_raw.starts_with(&canonical_root) {
                rebase_to_logical_root(logical_root, &canonical_root, &canonical_raw)
            } else {
                strip_verbatim_prefix(&canonical_raw)
            }
        } else {
            strip_verbatim_prefix(&canonical_raw)
        }
    } else {
        strip_verbatim_prefix(&canonical_raw)
    };
    if canonical_raw.is_dir() {
        return Ok(DropTarget {
            workspace: resolved.to_string_lossy().into_owned(),
            file: None,
        });
    }
    if canonical_raw.is_file() && supported(&canonical_raw, &allowed_extensions()).is_some() {
        let workspace = if let Some(logical_root) = active_root {
            if let Ok(canonical_root) = logical_root.canonicalize() {
                if canonical_raw.starts_with(&canonical_root) {
                    strip_verbatim_prefix(logical_root)
                } else {
                    resolved
                        .parent()
                        .ok_or("The dropped file has no parent directory.")?
                        .to_path_buf()
                }
            } else {
                resolved
                    .parent()
                    .ok_or("The dropped file has no parent directory.")?
                    .to_path_buf()
            }
        } else {
            resolved
                .parent()
                .ok_or("The dropped file has no parent directory.")?
                .to_path_buf()
        };
        return Ok(DropTarget {
            workspace: workspace.to_string_lossy().into_owned(),
            file: Some(resolved.to_string_lossy().into_owned()),
        });
    }
    Err("Only folders or supported Markdown, JSON, CSV/Excel, and Text/Log/Config files can be opened.".into())
}

pub fn resolve_drop_path(raw: &Path) -> Result<DropTarget, String> {
    resolve_drop_path_with_root(raw, None)
}

#[tauri::command]
pub async fn resolve_drop_target(
    path: String,
    active_root: Option<String>,
) -> Result<DropTarget, String> {
    tauri::async_runtime::spawn_blocking(move || {
        resolve_drop_path_with_root(Path::new(&path), active_root.as_deref().map(Path::new))
    })
    .await
    .map_err(|err| err.to_string())?
}

pub fn resolve_cli_targets(args: &[String], cwd: Option<&str>) -> Vec<DropTarget> {
    let mut targets = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut after_double_dash = false;

    for raw in args.iter().skip(1) {
        if raw.is_empty() {
            continue;
        }
        if !after_double_dash && raw == "--" {
            after_double_dash = true;
            continue;
        }
        let candidate = PathBuf::from(raw);
        let resolved_input = if candidate.is_absolute() {
            candidate
        } else if let Some(base) = cwd {
            Path::new(base).join(candidate)
        } else {
            candidate
        };
        // Skip CLI flags unless after `--` or matching an existing path on disk (e.g. `-draft.md`)
        if !after_double_dash && raw.starts_with('-') && !resolved_input.exists() {
            continue;
        }
        if let Ok(target) = resolve_drop_path(&resolved_input) {
            let dedup_key = format!(
                "{}|{}",
                target.workspace.to_lowercase(),
                target.file.as_deref().unwrap_or("").to_lowercase()
            );
            if seen.insert(dedup_key) {
                targets.push(target);
            }
        }
    }
    targets
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};
    fn fixture() -> PathBuf {
        let suffix = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("time")
            .as_nanos();
        let root = env::temp_dir().join(format!("bettermd-{suffix}"));
        fs::create_dir_all(root.join("docs")).expect("dir");
        fs::write(root.join("README.md"), "BetterMD\nwelcome").expect("md");
        fs::write(root.join("docs/config.json"), "{\"name\":\"bettermd\"}").expect("json");
        fs::write(root.join("image.png"), "ignored").expect("image");
        root
    }
    #[test]
    fn filters_supported_types() {
        let kinds = vec!["md".into(), "json".into()];
        assert_eq!(supported(Path::new("README.MD"), &kinds), Some("md".into()));
        assert_eq!(supported(Path::new("notes.txt"), &kinds), None);
    }
    #[test]
    fn scans_nested_workspace() {
        let root = fixture();
        let nodes = scan(&root, &["md".into(), "json".into()]);
        assert_eq!(nodes.len(), 2);
        assert!(nodes[0].is_dir);
        assert_eq!(
            nodes[0].children.as_ref().expect("children")[0].name,
            "config.json"
        );
        assert_eq!(nodes[1].name, "README.md");
        fs::remove_dir_all(root).expect("cleanup");
    }
    #[test]
    fn searches_case_insensitively() {
        let root = fixture();
        let mut results = Vec::new();
        collect_files(
            &root,
            &["md".into(), "json".into()],
            "BETTERMD",
            &mut results,
        );
        assert_eq!(results.len(), 2);
        assert!(results.iter().all(|result| result.line == 1));
        fs::remove_dir_all(root).expect("cleanup");
    }
    #[test]
    fn searches_with_case_sensitivity_and_regex() {
        let root = fixture();
        let mut sensitive = Vec::new();
        collect_files_with_options(
            &root,
            &["md".into(), "json".into()],
            "BetterMD",
            true,
            false,
            &mut sensitive,
        )
        .expect("case-sensitive search");
        assert_eq!(sensitive.len(), 1);
        assert!(sensitive[0].path.ends_with("README.md"));

        let mut regex_hits = Vec::new();
        collect_files_with_options(
            &root,
            &["md".into(), "json".into()],
            r"wel\w+|name.*better",
            false,
            true,
            &mut regex_hits,
        )
        .expect("regex search");
        assert_eq!(regex_hits.len(), 2);

        let err = collect_files_with_options(
            &root,
            &["md".into()],
            "[unclosed",
            false,
            true,
            &mut Vec::new(),
        )
        .expect_err("invalid regex must error");
        assert!(err.contains("Invalid regular expression"));
        fs::remove_dir_all(root).expect("cleanup");
    }
    #[test]
    fn writes_supported_file_inside_workspace() {
        let root = fixture();
        let file = root.join("README.md");
        write_text_file_in_workspace(&root, &file, "saved content").expect("write");
        assert_eq!(fs::read_to_string(&file).expect("read"), "saved content");
        fs::remove_dir_all(root).expect("cleanup");
    }
    #[test]
    fn refuses_to_write_outside_workspace() {
        let root = fixture();
        let outside = env::temp_dir().join("bettermd-outside.md");
        fs::write(&outside, "keep me").expect("outside fixture");
        let error = write_text_file_in_workspace(&root, &outside, "overwrite")
            .expect_err("outside write must fail");
        assert!(error.contains("current workspace"));
        assert_eq!(fs::read_to_string(&outside).expect("read"), "keep me");
        fs::remove_file(outside).expect("cleanup outside");
        fs::remove_dir_all(root).expect("cleanup");
    }
    #[test]
    fn creates_and_renames_supported_entries_inside_workspace() {
        let root = fixture();
        let new_file = root.join("note.md");
        create_workspace_entry_in_workspace(&root, &new_file, false).expect("create file");
        let renamed = rename_workspace_entry_in_workspace(&root, &new_file, "renamed.md")
            .expect("rename file");
        assert!(renamed.exists());
        assert!(create_workspace_entry_in_workspace(&root, &root.join("folder"), true).is_ok());
        fs::remove_dir_all(root).expect("cleanup");
    }
    #[test]
    fn rejects_unsafe_entry_paths_and_deletes_workspace_files() {
        let root = fixture();
        let invalid = create_workspace_entry_in_workspace(&root, &root.join("bad.exe"), false)
            .expect_err("unsupported type must fail");
        assert!(invalid.contains(".md"));
        let source = root.join("README.md");
        assert!(rename_workspace_entry_in_workspace(&root, &source, "../outside.md").is_err());

        // Verify deletion routes through normalized non-verbatim path without polluting real OS Recycle Bin
        let mut trashed = Vec::new();
        delete_workspace_entry_with(&root, &source, |target| {
            let text = target.to_string_lossy().into_owned();
            assert!(!text.starts_with(r"\\?\"), "verbatim prefix should be stripped for OS trash");
            trashed.push(target.to_path_buf());
            fs::remove_file(target).map_err(|e| e.to_string())
        })
        .expect("trash file");
        assert_eq!(trashed.len(), 1);
        assert!(!source.exists());

        // Refuses deleting the workspace root itself or paths outside workspace
        assert!(delete_workspace_entry_with(&root, &root, |_| Ok(())).is_err());
        let outside = env::temp_dir().join("folio-outside-delete-check.md");
        fs::write(&outside, "safe").expect("outside");
        assert!(delete_workspace_entry_with(&root, &outside, |_| Ok(())).is_err());
        fs::remove_file(outside).expect("cleanup outside");
        fs::remove_dir_all(root).expect("cleanup");
    }
    #[test]
    fn skips_ignored_directories_when_scanning_and_searching() {
        let root = fixture();
        fs::create_dir_all(root.join(".git")).expect("git dir");
        fs::create_dir_all(root.join("node_modules/pkg")).expect("nm dir");
        fs::write(root.join(".git/notes.md"), "BETTERMD hidden").expect("git md");
        fs::write(root.join("node_modules/pkg/README.md"), "BETTERMD dep").expect("nm md");

        let nodes = scan(&root, &["md".into(), "json".into()]);
        assert!(nodes.iter().all(|node| node.name != ".git" && node.name != "node_modules"));

        let mut results = Vec::new();
        collect_files(&root, &["md".into(), "json".into()], "BETTERMD", &mut results);
        assert_eq!(results.len(), 2);
        fs::remove_dir_all(root).expect("cleanup");
    }
    #[test]
    fn preserves_build_dir_in_plain_docs_and_respects_gitignore_rules() {
        let root = fixture();
        fs::create_dir_all(root.join("build")).expect("build dir");
        fs::write(root.join("build/roadmap.md"), "BETTERMD roadmap").expect("roadmap");
        fs::write(root.join("draft.md"), "BETTERMD draft").expect("draft");
        fs::write(root.join("keep.draft.md"), "BETTERMD keep").expect("keep");
        fs::write(root.join(".gitignore"), "draft.md\n*.draft.md\n!keep.draft.md\n").expect("gi");

        // No package.json/Cargo.toml -> build/ is visible & searchable; gitignored draft.md is hidden, negated keep.draft.md stays!
        let nodes = scan(&root, &["md".into(), "json".into()]);
        assert!(nodes.iter().any(|node| node.name == "build"));
        assert!(nodes.iter().all(|node| node.name != "draft.md"));
        assert!(nodes.iter().any(|node| node.name == "keep.draft.md"));

        let mut results = Vec::new();
        collect_files(&root, &["md".into()], "BETTERMD", &mut results);
        assert!(results.iter().any(|r| r.path.ends_with("roadmap.md")));
        assert!(results.iter().any(|r| r.path.ends_with("keep.draft.md")));
        assert!(results.iter().all(|r| !r.path.ends_with("draft.md") || r.path.ends_with("keep.draft.md")));

        // Once package.json is present beside build/, build/ is treated as build artifact & skipped
        fs::write(root.join("package.json"), "{}").expect("pkg");
        let code_nodes = scan(&root, &["md".into(), "json".into()]);
        assert!(code_nodes.iter().all(|node| node.name != "build"));
        fs::remove_dir_all(root).expect("cleanup");
    }
    #[test]
    fn resolves_dropped_folders_and_supported_files() {
        let root = fixture();
        let expected_root = strip_verbatim_prefix(&root.canonicalize().expect("canon root"));
        let dir_target = resolve_drop_path(&root).expect("drop folder");
        assert_eq!(dir_target.workspace, expected_root.to_string_lossy());
        assert!(!dir_target.workspace.starts_with(r"\\?\"));
        assert_eq!(dir_target.file, None);

        let md_path = root.join("README.md");
        let file_target = resolve_drop_path(&md_path).expect("drop md");
        assert_eq!(file_target.workspace, expected_root.to_string_lossy());
        let expected_md = strip_verbatim_prefix(&md_path.canonicalize().expect("canon md"));
        assert_eq!(
            file_target.file,
            Some(expected_md.to_string_lossy().into_owned())
        );

        assert!(resolve_drop_path(&root.join("image.png")).is_err());
        fs::remove_dir_all(root).expect("cleanup");
    }
    #[test]
    fn resolves_single_instance_cli_args_with_cwd_and_dedup() {
        let root = fixture();
        let args = vec![
            "folio.exe".to_string(),
            "--flag".to_string(),
            "README.md".to_string(),
            root.join("docs/config.json").to_string_lossy().into_owned(),
            "README.md".to_string(),
            "image.png".to_string(),
        ];
        let targets = resolve_cli_targets(&args, Some(&root.to_string_lossy()));
        assert_eq!(targets.len(), 2);
        assert!(targets[0].file.as_deref().unwrap_or("").ends_with("README.md"));
        assert!(targets[1].file.as_deref().unwrap_or("").ends_with("config.json"));
        fs::remove_dir_all(root).expect("cleanup");
    }
    #[test]
    fn validates_workspace_root_and_filters_existing_directories() {
        let root = fixture();
        let docs = root.join("docs");
        let missing = root.join("deleted-project");
        let file = root.join("README.md");

        assert!(scan_root(&root, &["md".into(), "json".into()]).is_ok());
        assert!(scan_root(&missing, &["md".into()]).is_err());
        assert!(scan_root(&file, &["md".into()]).is_err());

        let input = vec![
            root.to_string_lossy().into_owned(),
            missing.to_string_lossy().into_owned(),
            file.to_string_lossy().into_owned(),
            docs.to_string_lossy().into_owned(),
        ];
        let existing = filter_existing_dirs(&input);
        assert_eq!(
            existing,
            vec![
                root.to_string_lossy().into_owned(),
                docs.to_string_lossy().into_owned(),
            ]
        );
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn reads_and_saves_workspace_images_safely_with_base64_roundtrip() {
        let root = fixture();
        let sample_png: &[u8] = &[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01];
        let encoded = encode_base64(sample_png);
        assert_eq!(decode_base64(&encoded).expect("decode"), sample_png);

        let assets_dir = root.join("assets");
        let saved = save_workspace_image_in_workspace(&root, &assets_dir, "shot.png", &encoded)
            .expect("save image");
        assert!(saved.exists());
        assert!(!saved.to_string_lossy().starts_with(r"\\?\"));

        let data_url =
            read_workspace_image_data_url(&root, &saved).expect("read saved image data url");
        assert_eq!(data_url, format!("data:image/png;base64,{encoded}"));

        // Rejects unsafe extensions & path traversal outside workspace
        assert!(
            save_workspace_image_in_workspace(&root, &assets_dir, "bad.exe", &encoded).is_err()
        );
        assert!(
            save_workspace_image_in_workspace(&root, &env::temp_dir(), "escape.png", &encoded)
                .is_err()
        );
        let outside_img = env::temp_dir().join("folio-outside-img.png");
        fs::write(&outside_img, sample_png).expect("outside img");
        assert!(read_workspace_image_data_url(&root, &outside_img).is_err());
        fs::remove_file(outside_img).expect("cleanup outside");
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn exports_allowed_formats_and_blocks_unsafe_extensions() {
        let root = fixture();
        let html_target = root.join("report.html");
        export_text_file_to_path(&html_target, "<h1>OK</h1>").expect("export html");
        assert_eq!(
            fs::read_to_string(&html_target).expect("read html"),
            "<h1>OK</h1>"
        );

        let csv_target = root.join("table.csv");
        export_text_file_to_path(&csv_target, "a,b\n1,2").expect("export csv");
        assert!(csv_target.exists());

        assert!(export_text_file_to_path(&root.join("run.exe"), "nope").is_err());
        assert!(export_text_file_to_path(&root.join("run.bat"), "nope").is_err());
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn validates_external_url_whitelist() {
        assert!(validate_external_url("https://github.com/silen2/folio").is_ok());
        assert!(validate_external_url("http://localhost:1420").is_ok());
        assert!(validate_external_url("mailto:hi@example.com").is_ok());

        assert!(validate_external_url("file:///C:/Windows/win.ini").is_err());
        assert!(validate_external_url("javascript:alert(1)").is_err());
        assert!(validate_external_url("https://example.com\nmalicious").is_err());
        assert!(validate_external_url("").is_err());
    }

    #[test]
    fn decodes_and_encodes_utf8_bom_gb18030_shift_jis_euc_kr_and_sql_exports() {
        let root = fixture();

        // 1. UTF-8 with BOM roundtrip
        let bom_bytes = encode_text_bytes("id,名称\n1,星河", Some("utf-8-bom")).expect("utf8 bom");
        assert!(bom_bytes.starts_with(&[0xEF, 0xBB, 0xBF]));
        let decoded_bom = decode_text_bytes(&bom_bytes);
        assert_eq!(decoded_bom.encoding, "utf-8-bom");
        assert_eq!(decoded_bom.content, "id,名称\n1,星河");

        // 2. GB18030 (Windows Excel Chinese CSV) auto-detection & workspace roundtrip
        let gbk_bytes =
            encode_text_bytes("编号,姓名,备注\n1001,张三,订单导数表", Some("gb18030")).expect("gbk");
        let gbk_file = root.join("excel_cn.csv");
        fs::write(&gbk_file, &gbk_bytes).expect("write gbk");
        let decoded_gbk = read_text_file_decoded(&gbk_file).expect("read gbk");
        assert_eq!(decoded_gbk.encoding, "gb18030");
        assert_eq!(decoded_gbk.content, "编号,姓名,备注\n1001,张三,订单导数表");

        // 3. Shift-JIS & EUC-KR & UTF-16LE auto-detection
        let sjis_bytes = encode_text_bytes("キー,セリフ\nDLG_1,こんにちは世界", Some("shift-jis")).expect("sjis");
        let decoded_sjis = decode_text_bytes(&sjis_bytes);
        assert_eq!(decoded_sjis.encoding, "shift-jis");
        assert_eq!(decoded_sjis.content, "キー,セリフ\nDLG_1,こんにちは世界");

        let euckr_bytes = encode_text_bytes("키,대사\nDLG_1,안녕하세요 세계", Some("euc-kr")).expect("euckr");
        let decoded_euckr = decode_text_bytes(&euckr_bytes);
        assert_eq!(decoded_euckr.encoding, "euc-kr");
        assert_eq!(decoded_euckr.content, "키,대사\nDLG_1,안녕하세요 세계");

        let u16_bytes = encode_text_bytes("hello,世界", Some("utf-16le")).expect("utf16le");
        let decoded_u16 = decode_text_bytes(&u16_bytes);
        assert_eq!(decoded_u16.encoding, "utf-16le");
        assert_eq!(decoded_u16.content, "hello,世界");

        // 4. SQL export + UTF-8 BOM CSV export
        let sql_target = root.join("dump.sql");
        export_text_file_to_path_with_encoding(&sql_target, "INSERT INTO t VALUES (1);", None)
            .expect("export sql");
        assert!(sql_target.exists());

        let bom_csv = root.join("excel_bom.csv");
        export_text_file_to_path_with_encoding(&bom_csv, "id,name\n1,中文", Some("utf-8-bom"))
            .expect("export bom csv");
        let raw_bom = fs::read(&bom_csv).expect("read bom bytes");
        assert!(raw_bom.starts_with(&[0xEF, 0xBB, 0xBF]));

        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn supports_extended_formats_binary_xlsx_and_asset_helpers() {
        let root = fixture();
        let all = allowed_extensions();

        assert_eq!(supported(Path::new("sheet.tsv"), &all), Some("csv".into()));
        assert_eq!(supported(Path::new("book.xlsx"), &all), Some("csv".into()));
        assert_eq!(supported(Path::new("events.jsonl"), &all), Some("json".into()));
        assert_eq!(supported(Path::new("bulk.ndjson"), &all), Some("json".into()));
        assert_eq!(supported(Path::new("tsconfig.jsonc"), &all), Some("json".into()));
        assert_eq!(supported(Path::new("guide.markdown"), &all), Some("md".into()));
        assert_eq!(supported(Path::new("server.log"), &all), Some("text".into()));
        assert_eq!(supported(Path::new("project.cfg"), &all), Some("text".into()));
        assert_eq!(supported(Path::new("application.properties"), &all), Some("text".into()));
        assert_eq!(supported(Path::new("schema.sql"), &all), Some("text".into()));
        assert_eq!(supported(Path::new(".env"), &all), Some("text".into()));
        assert_eq!(supported(Path::new(".env.local"), &all), Some("text".into()));

        // Binary XLSX roundtrip + export guard
        let xlsx_path = root.join("demo.xlsx");
        fs::write(&xlsx_path, b"PK\x03\x04initial").expect("seed xlsx");
        let b64 = read_binary_file_to_base64(&xlsx_path).expect("read b64");
        assert_eq!(decode_base64(&b64).expect("decode"), b"PK\x03\x04initial");

        let updated = encode_base64(b"PK\x03\x04updated");
        write_binary_file_in_workspace(&root, &xlsx_path, &updated).expect("write xlsx");
        assert_eq!(fs::read(&xlsx_path).expect("verify xlsx"), b"PK\x03\x04updated");

        let png_export = root.join("diagram.png");
        export_binary_file_to_path(&png_export, &encode_base64(&[137, 80, 78, 71])).expect("export png");
        assert!(png_export.exists());
        assert!(export_binary_file_to_path(&root.join("bad.exe"), &updated).is_err());

        // Copy dropped image to assets with deduplication & list assets
        let assets_dir = root.join("assets");
        let copied_1 = copy_image_to_workspace_assets_in_workspace(&root, &png_export, &assets_dir)
            .expect("copy first");
        assert_eq!(copied_1, "diagram.png");
        let copied_2 = copy_image_to_workspace_assets_in_workspace(&root, &png_export, &assets_dir)
            .expect("copy second dedup");
        assert_eq!(copied_2, "diagram-2.png");

        let listed = list_workspace_assets_in_workspace(&root, &assets_dir).expect("list assets");
        assert_eq!(listed.len(), 2);

        // Nested nonexistent image subdirectory (e.g. images/shots) should create & save safely
        let nested_assets = root.join("images").join("shots");
        let nested_saved = save_workspace_image_in_workspace(
            &root,
            &nested_assets,
            "nested.png",
            &encode_base64(&[137, 80, 78, 71]),
        )
        .expect("save nested image");
        assert!(nested_saved.exists());
        let nested_copied =
            copy_image_to_workspace_assets_in_workspace(&root, &png_export, &root.join("media").join("2026"))
                .expect("copy nested image");
        assert_eq!(nested_copied, "diagram.png");

        // DecodedTextFile byte_len reporting
        let decoded = read_text_file_decoded(&root.join("README.md")).expect("read readme");
        assert_eq!(decoded.byte_len, "BetterMD\nwelcome".len() as u64);

        // Hardening checks: block text write / 0-byte create on .xlsx and non-xlsx binary reads
        assert!(write_text_file_in_workspace(&root, &xlsx_path, "corrupt").is_err());
        assert!(create_workspace_entry_in_workspace(&root, &root.join("empty.xlsx"), false).is_err());
        assert!(read_binary_file_to_base64(&root.join("README.md")).is_err());

        // Strict valid_entry_name rejects trailing slashes and NTFS ADS colons
        assert!(!valid_entry_name("notes/"));
        assert!(!valid_entry_name("foo:bar.md"));
        assert!(!valid_entry_name("bad?name.md"));

        // Case-only rename succeeds on case-insensitive filesystems (Windows)
        let renamed = rename_workspace_entry_in_workspace(&root, &root.join("README.md"), "readme.md")
            .expect("case-only rename");
        assert!(renamed.file_name().is_some_and(|n| n == "readme.md"));

        // Global search decodes legacy CJK (GB18030) files instead of silently skipping them
        let gbk_file = root.join("legacy_gbk.csv");
        let gbk_bytes = encode_text_bytes("id,title\n1,星河编年史", Some("gb18030")).expect("gbk");
        fs::write(&gbk_file, &gbk_bytes).expect("write gbk");
        let mut hits = Vec::new();
        collect_files(&root, &all, "星河编年史", &mut hits);
        assert_eq!(hits.len(), 1);
        assert!(hits[0].path.ends_with("legacy_gbk.csv"));

        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn rejects_unmappable_legacy_encoding_preserves_search_spaces_and_validates_create_name() {
        // Legacy encodings must refuse unmappable characters instead of silently writing &#NNNNN; entities
        assert!(encode_text_bytes("hello 🚀", Some("shift-jis")).is_err());
        assert!(encode_text_bytes("hello 🚀", Some("euc-kr")).is_err());
        assert!(encode_text_bytes("hello 🚀", Some("utf-8")).is_ok());

        // Creating an entry with invalid NTFS/Windows name must be rejected
        let root = fixture();
        assert!(
            create_workspace_entry_in_workspace(&root, &root.join("bad:stream.md"), false).is_err()
        );

        // Project search preserves leading/trailing whitespace in non-blank queries
        let spaced = root.join("spaced.md");
        fs::write(&spaced, "width=10\nlet id = 1\n").expect("spaced");
        let mut exact_hits = Vec::new();
        collect_files_with_options(&root, &["md".into()], " id ", false, false, &mut exact_hits)
            .expect("spaced search");
        assert_eq!(exact_hits.len(), 1);
        assert_eq!(exact_hits[0].line, 2);

        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn hardens_round4_exports_read_allowlist_utf16_bom_windows_names_and_urls() {
        let root = fixture();

        // 1. YAML & Java exports are allowed while dangerous binaries remain blocked
        let yaml_target = root.join("application.yaml");
        export_text_file_to_path(&yaml_target, "server:\n  port: 8080\n").expect("export yaml");
        assert!(yaml_target.exists());
        let yml_target = root.join("config.yml");
        export_text_file_to_path(&yml_target, "enabled: true\n").expect("export yml");
        assert!(yml_target.exists());
        let java_target = root.join("User.java");
        export_text_file_to_path(&java_target, "public class User {}\n").expect("export java");
        assert!(java_target.exists());

        // 2. read_text_file_decoded enforces supported text document extensions (blocks arbitrary binary/system reads)
        let secret_key = root.join("id_rsa");
        fs::write(&secret_key, "PRIVATE KEY").expect("write key");
        assert!(read_text_file_decoded(&secret_key).is_err());
        let exe_file = root.join("tool.exe");
        fs::write(&exe_file, "MZ").expect("write exe");
        assert!(read_text_file_decoded(&exe_file).is_err());
        let xlsx_file = root.join("sheet.xlsx");
        fs::write(&xlsx_file, "PK").expect("write xlsx");
        assert!(read_text_file_decoded(&xlsx_file).is_err());
        let env_file = root.join(".env.local");
        fs::write(&env_file, "PORT=8080\n").expect("write env");
        assert_eq!(read_text_file_decoded(&env_file).expect("read env").content, "PORT=8080\n");

        // 3. valid_entry_name rejects trailing dots and Windows reserved DOS device names
        assert!(!valid_entry_name("note."));
        assert!(!valid_entry_name("folder."));
        assert!(!valid_entry_name("CON"));
        assert!(!valid_entry_name("con.md"));
        assert!(!valid_entry_name("NUL.txt"));
        assert!(!valid_entry_name("com1.json"));
        assert!(!valid_entry_name("LPT9.csv"));
        assert!(valid_entry_name("config.json"));
        assert!(valid_entry_name("console.md"));
        assert!(valid_entry_name(".env"));
        assert!(valid_entry_name(".env.production"));

        // 4. validate_external_url encodes IDN hostnames to Punycode and percent-encodes UTF-8 paths & spaces
        assert_eq!(
            validate_external_url("https://zh.wikipedia.org/wiki/星河").expect("zh url"),
            "https://zh.wikipedia.org/wiki/%E6%98%9F%E6%B2%B3"
        );
        assert_eq!(
            validate_external_url("https://例え.jp/路径").expect("idn url"),
            "https://xn--r8jz45g.jp/%E8%B7%AF%E5%BE%84"
        );
        assert_eq!(
            validate_external_url("https://example.com/a b?q=1&x=%20#top").expect("space url"),
            "https://example.com/a%20b?q=1&x=%20#top"
        );
        assert_eq!(
            validate_external_url("mailto:hi@example.com?subject=hello world").expect("mailto url"),
            "mailto:hi@example.com?subject=hello%20world"
        );

        // 5. decode_text_bytes avoids BOM double-sniffing on UTF-16LE whose payload starts with EF BB BF ("믯겿")
        let utf16_tricky = "\u{BBEF}\u{ACBF}";
        let encoded_u16le = encode_text_bytes(utf16_tricky, Some("utf-16le")).expect("enc u16le");
        assert_eq!(&encoded_u16le[2..5], &[0xEF, 0xBB, 0xBF]);
        let decoded_u16le = decode_text_bytes(&encoded_u16le);
        assert_eq!(decoded_u16le.encoding, "utf-16le");
        assert_eq!(decoded_u16le.content, utf16_tricky);

        // UTF-16BE preserves a literal leading U+FEFF inside content without double-stripping
        let encoded_u16be = encode_text_bytes("\u{FEFF}hi", Some("utf-16be")).expect("enc u16be");
        let decoded_u16be = decode_text_bytes(&encoded_u16be);
        assert_eq!(decoded_u16be.encoding, "utf-16be");
        assert_eq!(decoded_u16be.content, "\u{FEFF}hi");

        // 6. Unicode case-only rename succeeds on case-insensitive filesystems (café.md -> CAFÉ.md)
        let cafe = root.join("café.md");
        fs::write(&cafe, "hello").expect("write cafe");
        let renamed_cafe =
            rename_workspace_entry_in_workspace(&root, &cafe, "CAFÉ.md").expect("unicode case rename");
        assert_eq!(
            renamed_cafe.file_name().and_then(|n| n.to_str()),
            Some("CAFÉ.md")
        );

        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn round5_assets_inherit_root_gitignore_and_logical_root_rebasing() {
        let root = fixture();
        fs::write(root.join(".gitignore"), "secret_*.png\ndrafts/\n").expect("write gitignore");
        let sub = root.join("docs").join("sub");
        let drafts = root.join("docs").join("drafts");
        fs::create_dir_all(&sub).expect("mkdir sub");
        fs::create_dir_all(&drafts).expect("mkdir drafts");
        fs::write(sub.join("ok.png"), b"png").expect("write ok");
        fs::write(sub.join("secret_1.png"), b"png").expect("write secret");
        fs::write(drafts.join("draft.png"), b"png").expect("write draft");

        // Scanning a nested subdirectory must inherit root .gitignore rules
        let assets =
            list_workspace_assets_in_workspace(&root, &root.join("docs")).expect("list assets");
        assert_eq!(assets.len(), 1);
        assert!(assets[0].ends_with("ok.png"));
        // Scanning a directory directly ignored by root .gitignore returns empty
        let ignored_dir_assets =
            list_workspace_assets_in_workspace(&root, &drafts).expect("list ignored dir");
        assert!(ignored_dir_assets.is_empty());

        let rebased = rebase_to_logical_root(
            Path::new("W:\\notes"),
            Path::new("D:\\real\\notes"),
            Path::new("D:\\real\\notes\\docs\\renamed.md"),
        );
        assert_eq!(rebased, PathBuf::from("W:\\notes\\docs\\renamed.md"));

        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn round6_assets_logical_root_rebasing_and_symlink_allowlist_hardening() {
        let root = fixture();
        let canonical_root = strip_verbatim_prefix(&root.canonicalize().expect("canon"));
        let logical_root = PathBuf::from("W:\\virtual-folio-ws");
        let assets_dir = canonical_root.join("assets");
        fs::create_dir_all(&assets_dir).expect("mkdir assets");
        fs::write(assets_dir.join("hero.png"), b"png").expect("write hero");

        // 1. collect_images_recursive rebases discovered asset paths back onto logical_root
        let mut results = Vec::new();
        let mut visited = std::collections::HashSet::new();
        let ignore = IgnoreStack::for_root(&canonical_root);
        collect_images_recursive(
            &assets_dir,
            &logical_root,
            &canonical_root,
            &ignore,
            &mut visited,
            0,
            &mut results,
        );
        assert_eq!(results.len(), 1);
        assert!(
            results[0].starts_with("W:\\virtual-folio-ws"),
            "expected logical root prefix, got {}",
            results[0]
        );
        assert!(results[0].ends_with("hero.png"));

        // 2. Symlink allowlist bypasses must be rejected across read, copy, and export commands
        let secret_bin = root.join("secret.exe");
        fs::write(&secret_bin, b"MZ-SECRET").expect("write secret");
        let link_md = root.join("sneaky.md");
        let link_png = root.join("sneaky.png");

        #[cfg(unix)]
        let symlink_created = std::os::unix::fs::symlink(&secret_bin, &link_md).is_ok()
            && std::os::unix::fs::symlink(&secret_bin, &link_png).is_ok();
        #[cfg(windows)]
        let symlink_created = std::os::windows::fs::symlink_file(&secret_bin, &link_md).is_ok()
            && std::os::windows::fs::symlink_file(&secret_bin, &link_png).is_ok();

        if symlink_created {
            assert!(
                read_text_file_decoded(&link_md).is_err(),
                "read_text_file_decoded must reject symlink pointing to unsupported .exe"
            );
            assert!(
                read_binary_file_to_base64(&link_png).is_err(),
                "read_binary_file_to_base64 must reject symlink pointing to unsupported .exe"
            );
            assert!(
                copy_image_to_workspace_assets_in_workspace(&root, &link_png, &root.join("assets"))
                    .is_err(),
                "copy_image_to_workspace_assets_in_workspace must reject symlink pointing to .exe"
            );
            assert!(
                export_text_file_to_path_with_encoding(&link_md, "overwrite", Some("utf-8")).is_err(),
                "export_text_file_to_path_with_encoding must reject symlink destination"
            );
            assert!(
                export_binary_file_to_path(&link_png, "AQID").is_err(),
                "export_binary_file_to_path must reject symlink destination"
            );
            // Target file must remain completely untouched
            assert_eq!(fs::read(&secret_bin).expect("read secret"), b"MZ-SECRET");
        }

        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn round7_recreate_externally_deleted_files_and_logical_root_rebasing() {
        let root = fixture();
        let canonical_root = strip_verbatim_prefix(&root.canonicalize().expect("canon"));

        // 1. Externally deleted text file (and even its parent folder) can be re-created on Save
        let deleted_md = root.join("nested").join("keep-me.md");
        assert!(!deleted_md.exists());
        write_text_file_in_workspace_with_encoding(
            &root,
            &deleted_md,
            "# Restored",
            Some("utf-8"),
        )
        .expect("re-create deleted markdown file");
        assert_eq!(fs::read_to_string(&deleted_md).expect("read"), "# Restored");

        // 2. Externally deleted .xlsx file can also be re-created via write_binary_file_in_workspace
        let deleted_xlsx = root.join("sheets").join("book.xlsx");
        write_binary_file_in_workspace(&root, &deleted_xlsx, "UEsDBA==").expect("re-create xlsx");
        assert_eq!(fs::read(&deleted_xlsx).expect("read xlsx"), b"PK\x03\x04");

        // 3. Traversal outside root & unsupported extensions are STILL rejected for non-existent paths
        assert!(
            write_text_file_in_workspace_with_encoding(
                &root,
                &root.join("..").join("escape.md"),
                "nope",
                Some("utf-8"),
            )
            .is_err(),
            "parent traversal must be rejected"
        );
        assert!(
            write_text_file_in_workspace_with_encoding(
                &root,
                &root.join("evil.exe"),
                "nope",
                Some("utf-8"),
            )
            .is_err(),
            "unsupported extension must be rejected"
        );
        assert!(
            write_binary_file_in_workspace(&root, &root.join("notes.md"), "AQID").is_err(),
            "binary write must only allow .xlsx"
        );

        // 4. save_workspace_image_in_workspace returns path under logical root
        let img_saved = save_workspace_image_in_workspace(
            &root,
            &root.join("assets"),
            "shot.png",
            "iVBORw0KGgo=",
        )
        .expect("save workspace image");
        assert!(img_saved.starts_with(&root));
        assert!(img_saved.exists());

        // 5. resolve_drop_path_with_root rebases dropped file inside active workspace onto logical root
        let existing_file = canonical_root.join("nested").join("keep-me.md");
        let drop_target = resolve_drop_path_with_root(&existing_file, Some(&root))
            .expect("resolve dropped file with active root");
        let logical_prefix = strip_verbatim_prefix(&root).to_string_lossy().into_owned();
        assert_eq!(drop_target.workspace, logical_prefix);
        assert!(drop_target
            .file
            .as_deref()
            .is_some_and(|p| p.starts_with(&logical_prefix)));

        // 6. Failed encoding/base64 validation must NOT leave orphan parent directories on disk
        let orphan_dir = root.join("should-not-exist-on-error");
        let bad_sjis_file = orphan_dir.join("bad.txt");
        assert!(write_text_file_in_workspace_with_encoding(
            &root,
            &bad_sjis_file,
            "emoji 🚀 fails shift-jis",
            Some("shift-jis"),
        )
        .is_err());
        assert!(
            !orphan_dir.exists(),
            "failed encoding must not create missing parent directories"
        );
        let bad_bin_file = orphan_dir.join("bad.xlsx");
        assert!(write_binary_file_in_workspace(&root, &bad_bin_file, "!!!not-base64!!!").is_err());
        assert!(
            !orphan_dir.exists(),
            "failed base64 decode must not create missing parent directories"
        );

        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn round10_dotenv_allowlist_and_image_save_validation_order() {
        let root = fixture();
        let all = vec![
            "md".to_string(),
            "json".to_string(),
            "text".to_string(),
            "csv".to_string(),
        ];

        // 1. Safe dotenv files are classified as text; known extensions take precedence over .env.*
        assert_eq!(supported(Path::new(".env"), &all), Some("text".to_string()));
        assert_eq!(supported(Path::new(".env.local"), &all), Some("text".to_string()));
        assert_eq!(
            supported(Path::new(".env.development.local"), &all),
            Some("text".to_string())
        );
        assert_eq!(supported(Path::new(".env.example"), &all), Some("text".to_string()));
        assert_eq!(supported(Path::new(".env.json"), &all), Some("json".to_string()));
        assert_eq!(supported(Path::new(".env.md"), &all), Some("md".to_string()));
        assert_eq!(supported(Path::new(".env.csv"), &all), Some("csv".to_string()));
        assert_eq!(supported(Path::new(".env.xlsx"), &all), Some("csv".to_string()));

        // 2. Dangerous/executable/binary .env.* suffixes must be rejected across create/write/rename/read
        for dangerous in [".env.bat", ".env.cmd", ".env.ps1", ".env.exe", ".env.vbs", ".env.pem"] {
            assert_eq!(
                supported(Path::new(dangerous), &all),
                None,
                "{dangerous} must not bypass extension allowlist"
            );
            assert!(create_workspace_entry_in_workspace(&root, &root.join(dangerous), false).is_err());
            assert!(write_text_file_in_workspace_with_encoding(
                &root,
                &root.join(dangerous),
                "@echo off",
                Some("utf-8"),
            )
            .is_err());
        }
        let doc = root.join("readme.md");
        fs::write(&doc, "# hi").expect("write readme");
        assert!(rename_workspace_entry_in_workspace(&root, &doc, ".env.bat").is_err());

        // 3. save_workspace_image_in_workspace validates base64 BEFORE creating missing image directories
        let missing_assets = root.join("nested-assets").join("shots");
        assert!(save_workspace_image_in_workspace(
            &root,
            &missing_assets,
            "bad.png",
            "!!!invalid-base64!!!",
        )
        .is_err());
        assert!(
            !root.join("nested-assets").exists(),
            "failed image base64 validation must not leave empty orphan directories"
        );

        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn round13_export_ads_dos_names_verbatim_unc_and_symlink_safety() {
        let root = fixture();

        // 1. P1 #6: export_text_file_to_path_with_encoding & export_binary_file_to_path block Windows ADS and DOS device names
        assert!(export_text_file_to_path_with_encoding(
            &root.join("evil.exe:payload.txt"),
            "hello",
            Some("utf-8"),
        )
        .is_err());
        assert!(export_text_file_to_path_with_encoding(
            &root.join("NUL.txt"),
            "hello",
            Some("utf-8"),
        )
        .is_err());
        assert!(export_binary_file_to_path(&root.join("CON.png"), "iVBORw0KGgo=").is_err());
        assert!(export_binary_file_to_path(&root.join("bad:stream.png"), "iVBORw0KGgo=").is_err());

        // Normal valid export paths still succeed
        let ok_txt = root.join("exported.txt");
        export_text_file_to_path_with_encoding(&ok_txt, "ok", Some("utf-8"))
            .expect("valid export text");
        assert_eq!(fs::read_to_string(&ok_txt).expect("read exported"), "ok");

        // 2. P2 #4: strip_verbatim_prefix handles lowercase \\?\unc\ prefix
        let unc_lower = strip_verbatim_prefix(Path::new(r"\\?\unc\server\share\doc.md"));
        assert_eq!(unc_lower, PathBuf::from(r"\\server\share\doc.md"));
        let unc_upper = strip_verbatim_prefix(Path::new(r"\\?\UNC\server\share\doc.md"));
        assert_eq!(unc_upper, PathBuf::from(r"\\server\share\doc.md"));

        // 3. P1 #4 & #5: refuse deleting/renaming symlinks (never destroy/rename symlink target!)
        let outside = fixture();
        let outside_file = outside.join("secret.md");
        fs::write(&outside_file, "do not delete or rename").expect("write outside");
        let link_path = root.join("link.md");

        #[cfg(unix)]
        let link_created = std::os::unix::fs::symlink(&outside_file, &link_path).is_ok();
        #[cfg(windows)]
        let link_created = std::os::windows::fs::symlink_file(&outside_file, &link_path).is_ok();

        if link_created {
            assert!(
                rename_workspace_entry_in_workspace(&root, &link_path, "renamed.md").is_err(),
                "renaming a symlink must be refused"
            );
            assert!(outside_file.exists(), "outside symlink target must remain untouched");
            assert!(
                delete_workspace_entry_with(&root, &link_path, |_| Ok(())).is_err(),
                "deleting a symlink must be refused"
            );
            assert!(outside_file.exists(), "outside symlink target must not be deleted");
            let _ = fs::remove_file(&link_path);
        }

        fs::remove_dir_all(outside).expect("cleanup outside");
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn round14_strip_verbatim_prefix_handles_non_ascii_utf8_paths_without_panic() {
        assert_eq!(
            strip_verbatim_prefix(Path::new(r"\\?\D:\文档\notes.md")),
            PathBuf::from(r"D:\文档\notes.md")
        );
        assert_eq!(
            strip_verbatim_prefix(Path::new(r"D:\文档\notes.md")),
            PathBuf::from(r"D:\文档\notes.md")
        );
        assert_eq!(
            strip_verbatim_prefix(Path::new("/Users/中/a.md")),
            PathBuf::from("/Users/中/a.md")
        );
        assert_eq!(
            strip_verbatim_prefix(Path::new(r"\\?\UNC\服务器\共享\文档.md")),
            PathBuf::from(r"\\服务器\共享\文档.md")
        );
        assert_eq!(
            strip_verbatim_prefix(Path::new(r"\\?\unc\服务器\共享\文档.md")),
            PathBuf::from(r"\\服务器\共享\文档.md")
        );
    }

    #[test]
    fn round14_normalizes_trailing_separators_and_blocks_dir_symlink_or_junction_bypass() {
        // Pure path normalization checks (preserving roots/prefixes while stripping trailing `/` / `\` / `/.`)
        assert_eq!(normalize_path_for_symlink_check(Path::new("/")), PathBuf::from("/"));
        assert_eq!(normalize_path_for_symlink_check(Path::new("/.")), PathBuf::from("/"));
        assert_eq!(
            normalize_path_for_symlink_check(Path::new("/tmp/ws/link/")),
            PathBuf::from("/tmp/ws/link")
        );
        assert_eq!(
            normalize_path_for_symlink_check(Path::new("/tmp/ws/link/.")),
            PathBuf::from("/tmp/ws/link")
        );
        #[cfg(windows)]
        {
            assert_eq!(
                normalize_path_for_symlink_check(Path::new(r"D:\")),
                PathBuf::from(r"D:\")
            );
            assert_eq!(
                normalize_path_for_symlink_check(Path::new(r"D:\.")),
                PathBuf::from(r"D:\")
            );
            assert_eq!(
                normalize_path_for_symlink_check(Path::new(r"D:\ws\link\")),
                PathBuf::from(r"D:\ws\link")
            );
            assert_eq!(
                normalize_path_for_symlink_check(Path::new(r"D:\ws\link\.")),
                PathBuf::from(r"D:\ws\link")
            );
            assert_eq!(
                normalize_path_for_symlink_check(Path::new(r"\\?\D:\ws\link\.")),
                PathBuf::from(r"\\?\D:\ws\link")
            );
            assert_eq!(
                normalize_path_for_symlink_check(Path::new(r"\\?\D:\")),
                PathBuf::from(r"\\?\D:\")
            );
            assert_eq!(
                normalize_path_for_symlink_check(Path::new(r"\\server\share\link\.")),
                PathBuf::from(r"\\server\share\link")
            );
        }

        // Real intra-workspace target directory + directory symlink/junction with trailing slash or `/.`
        let root = fixture();
        let real_dir = root.join("real_dir");
        fs::create_dir_all(&real_dir).expect("mkdir real_dir");
        let sentinel = real_dir.join("important.md");
        fs::write(&sentinel, "do not touch").expect("write sentinel");

        let link_dir = root.join("link_dir");
        #[cfg(unix)]
        let link_ready = std::os::unix::fs::symlink(&real_dir, &link_dir).is_ok();
        #[cfg(windows)]
        let link_ready = std::os::windows::fs::symlink_dir(&real_dir, &link_dir).is_ok()
            || Command::new("cmd")
                .args([
                    "/C",
                    "mklink",
                    "/J",
                    &link_dir.to_string_lossy(),
                    &real_dir.to_string_lossy(),
                ])
                .output()
                .is_ok_and(|out| out.status.success());

        assert!(
            !is_symlink_or_junction(&real_dir),
            "regular directory must not be classified as symlink or junction"
        );
        assert!(
            link_ready,
            "expected directory symlink or Windows NTFS junction creation to succeed"
        );
        assert!(
            is_symlink_or_junction(&link_dir),
            "directory symlink or NTFS junction must be detected"
        );
        {
            let link_str = link_dir.to_string_lossy().into_owned();
            let mut variants = vec![
                PathBuf::from(format!("{link_str}/")),
                PathBuf::from(format!("{link_str}/.")),
                PathBuf::from(format!("{link_str}/./")),
            ];
            #[cfg(windows)]
            {
                variants.push(PathBuf::from(format!(r"{link_str}\")));
                variants.push(PathBuf::from(format!(r"{link_str}\.")));
                variants.push(PathBuf::from(format!(r"{link_str}\.\")));
                variants.push(PathBuf::from(format!(r"\\?\{link_str}\.")));
            }
            for variant in &variants {
                assert!(
                    rename_workspace_entry_in_workspace(&root, variant, "stolen_dir").is_err(),
                    "rename must refuse directory symlink/junction variant: {}",
                    variant.display()
                );
                assert!(
                    delete_workspace_entry_with(&root, variant, |_| Ok(())).is_err(),
                    "delete must refuse directory symlink/junction variant: {}",
                    variant.display()
                );
            }
            assert!(real_dir.exists(), "real intra-workspace dir must remain intact");
            assert_eq!(
                fs::read_to_string(&sentinel).expect("read sentinel"),
                "do not touch"
            );
            assert!(
                !root.join("stolen_dir").exists(),
                "real dir must not have been renamed"
            );
            // Clean up link before remove_dir_all
            let _ = fs::remove_dir(&link_dir).or_else(|_| fs::remove_file(&link_dir));
        }

        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn round14_copy_image_rejects_ads_and_windows_reserved_dos_names() {
        let root = fixture();
        let assets = root.join("assets-ads-check");

        // Reserved DOS names and NTFS ADS colons must be rejected before creating target dirs
        for bad_name in ["CON.png", "NUL.png", "com1.png", "foo.png:stream", "foo.png:stream.png"] {
            let bad_path = root.join(bad_name);
            let err = copy_image_to_workspace_assets_in_workspace(&root, &bad_path, &assets)
                .expect_err(&format!("{bad_name} must be rejected"));
            assert!(
                err.contains("Invalid source image name"),
                "unexpected error for {bad_name}: {err}"
            );
        }
        assert!(
            !assets.exists(),
            "rejected image names must not create orphan target asset directories"
        );

        // On filesystems that allow creating a real ADS stream (Windows NTFS) or literal colon/DOS file (Unix),
        // confirm copy_image_to_workspace_assets_in_workspace still rejects it even when the source exists!
        let base_png = root.join("base.png");
        fs::write(&base_png, [137, 80, 78, 71]).expect("write base png");
        let ads_png = root.join("base.png:alt.png");
        if fs::write(&ads_png, [137, 80, 78, 71]).is_ok() {
            let err = copy_image_to_workspace_assets_in_workspace(&root, &ads_png, &assets)
                .expect_err("existing ADS source must be rejected");
            assert!(err.contains("Invalid source image name"));
            assert!(!assets.exists());
            let _ = fs::remove_file(&ads_png);
        }
        #[cfg(unix)]
        {
            for reserved in ["CON.png", "NUL.png"] {
                let p = root.join(reserved);
                fs::write(&p, [137, 80, 78, 71]).expect("write reserved unix file");
                let err = copy_image_to_workspace_assets_in_workspace(&root, &p, &assets)
                    .expect_err(&format!("existing {reserved} must be rejected"));
                assert!(err.contains("Invalid source image name"));
                assert!(!assets.exists());
            }
        }

        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn round15_skips_directory_symlinks_and_ntfs_junctions_in_scan_search_and_assets() {
        let root = fixture();
        let real_dir = root.join("real_dir");
        fs::create_dir_all(&real_dir).expect("mkdir real_dir");
        fs::write(real_dir.join("target.md"), "UNIQUE_R15_JUNCTION_TOKEN\n").expect("write md");
        fs::write(real_dir.join("hero.png"), [137, 80, 78, 71]).expect("write png");

        // Name the link `aa_link` so lexicographical directory order visits it BEFORE `real_dir`.
        let aa_link = root.join("aa_link");
        #[cfg(unix)]
        let link_ready = std::os::unix::fs::symlink(&real_dir, &aa_link).is_ok();
        #[cfg(windows)]
        let link_ready = Command::new("cmd")
            .args([
                "/C",
                "mklink",
                "/J",
                &aa_link.to_string_lossy(),
                &real_dir.to_string_lossy(),
            ])
            .output()
            .is_ok_and(|out| out.status.success());

        assert!(
            link_ready,
            "expected NTFS junction (Windows) or directory symlink (Unix) creation to succeed"
        );

        let all = allowed_extensions();

        // 1. Workspace scan must skip `aa_link` and keep `real_dir` (with `target.md`) visible
        let nodes = scan(&root, &all);
        assert!(
            nodes.iter().all(|n| n.name != "aa_link"),
            "scan must skip symlink/NTFS junction `aa_link`, got: {nodes:?}"
        );
        let real_node = nodes
            .iter()
            .find(|n| n.name == "real_dir")
            .expect("scan must preserve `real_dir`");
        assert!(
            real_node
                .children
                .as_ref()
                .is_some_and(|kids| kids.iter().any(|k| k.name == "target.md")),
            "real_dir children must be preserved"
        );

        // 2. Workspace search must skip `aa_link` and return hit under `real_dir`
        let mut hits = Vec::new();
        collect_files(&root, &all, "UNIQUE_R15_JUNCTION_TOKEN", &mut hits);
        assert_eq!(hits.len(), 1, "expected exactly 1 search hit, got: {hits:?}");
        assert!(
            hits[0].path.contains("real_dir") && !hits[0].path.contains("aa_link"),
            "search hit must come from `real_dir`, not `aa_link`: {}",
            hits[0].path
        );

        // 3. Asset listing must skip `aa_link` and list `real_dir/hero.png`
        let assets = list_workspace_assets_in_workspace(&root, &root).expect("list assets");
        assert!(
            assets.iter().all(|a| !a.contains("aa_link")),
            "asset listing must skip `aa_link`, got: {assets:?}"
        );
        assert!(
            assets.iter().any(|a| a.contains("real_dir") && a.ends_with("hero.png")),
            "asset listing must keep `real_dir/hero.png`, got: {assets:?}"
        );

        let _ = fs::remove_dir(&aa_link).or_else(|_| fs::remove_file(&aa_link));
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn round15_blocks_ancestor_symlink_and_parent_traversal_in_rename_and_delete() {
        let root = fixture();
        let real_dir = root.join("real_dir");
        let real_sub = real_dir.join("sub");
        fs::create_dir_all(&real_sub).expect("mkdir real_dir/sub");
        let important = real_dir.join("important.md");
        fs::write(&important, "protected content").expect("write important");

        let link_dir = root.join("link_dir");
        #[cfg(unix)]
        let link_ready = std::os::unix::fs::symlink(&real_dir, &link_dir).is_ok();
        #[cfg(windows)]
        let link_ready = Command::new("cmd")
            .args([
                "/C",
                "mklink",
                "/J",
                &link_dir.to_string_lossy(),
                &real_dir.to_string_lossy(),
            ])
            .output()
            .is_ok_and(|out| out.status.success());

        assert!(
            link_ready,
            "expected NTFS junction (Windows) or directory symlink (Unix) creation to succeed"
        );

        let mut blocked_paths = vec![
            link_dir.join("important.md"),
            link_dir.join("sub").join(".."),
            real_dir.join("sub").join(".."),
            real_dir.join("..").join("real_dir").join("important.md"),
        ];
        #[cfg(windows)]
        {
            let link_str = link_dir.to_string_lossy().into_owned();
            blocked_paths.push(PathBuf::from(format!(r"\\?\{link_str}\important.md")));
            blocked_paths.push(PathBuf::from(format!(r"\\?\{link_str}\sub\..")));
        }

        for target in &blocked_paths {
            assert!(
                rename_workspace_entry_in_workspace(&root, target, "hijacked.md").is_err(),
                "rename must refuse ancestor-symlink or '..' path: {}",
                target.display()
            );
            assert!(
                delete_workspace_entry_with(&root, target, |_| Ok(())).is_err(),
                "delete must refuse ancestor-symlink or '..' path: {}",
                target.display()
            );
        }

        assert!(real_dir.exists(), "real_dir must remain untouched");
        assert_eq!(
            fs::read_to_string(&important).expect("read important"),
            "protected content"
        );
        assert!(!real_dir.join("hijacked.md").exists());

        // When the workspace root ITSELF is accessed through an external symlink/junction,
        // normal entries inside the workspace still rename & delete cleanly, while intra-workspace
        // symlink/junction descendants remain blocked.
        let suffix = next_temp_suffix();
        let ws_alias = env::temp_dir().join(format!("bettermd-ws-alias-{suffix}"));
        #[cfg(unix)]
        let alias_ready = std::os::unix::fs::symlink(&root, &ws_alias).is_ok();
        #[cfg(windows)]
        let alias_ready = Command::new("cmd")
            .args([
                "/C",
                "mklink",
                "/J",
                &ws_alias.to_string_lossy(),
                &root.to_string_lossy(),
            ])
            .output()
            .is_ok_and(|out| out.status.success());

        if alias_ready {
            let ok_file = ws_alias.join("real_dir").join("ok.md");
            fs::write(&ok_file, "ok").expect("write ok");
            let renamed = rename_workspace_entry_in_workspace(&ws_alias, &ok_file, "ok2.md")
                .expect("normal file under symlinked workspace root should rename");
            assert!(renamed.exists());
            delete_workspace_entry_with(&ws_alias, &renamed, |p| {
                fs::remove_file(p).map_err(|e| e.to_string())
            })
            .expect("normal file under symlinked workspace root should delete");
            assert!(!renamed.exists());

            // Intra-workspace junction under the aliased root is still blocked
            assert!(
                rename_workspace_entry_in_workspace(
                    &ws_alias,
                    &ws_alias.join("link_dir").join("important.md"),
                    "stolen.md",
                )
                .is_err()
            );
            assert!(
                delete_workspace_entry_with(
                    &ws_alias,
                    &ws_alias.join("link_dir").join("important.md"),
                    |_| Ok(()),
                )
                .is_err()
            );
            let _ = fs::remove_dir(&ws_alias).or_else(|_| fs::remove_file(&ws_alias));
        }

        let _ = fs::remove_dir(&link_dir).or_else(|_| fs::remove_file(&link_dir));
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn round16_blocks_intra_workspace_ancestor_symlink_via_alias_and_device_namespace() {
        let suffix = next_temp_suffix();
        let parent_dir = env::temp_dir().join(format!("bettermd-r16-parent-{suffix}"));
        let ws = parent_dir.join("ws");
        let sub = ws.join("sub");
        fs::create_dir_all(&sub).expect("mkdir parent/ws/sub");
        let important = ws.join("important.md");
        fs::write(&important, "protected content").expect("write important");

        // Intra-workspace symlink/junction targeting strict ancestor `parent_dir`
        let up_link = ws.join("up_link");
        let deep_up_link = sub.join("deep_up_link");
        // External alias pointing to `parent_dir` (simulating symlinked parent like macOS `/var -> /private/var`)
        let parent_alias = env::temp_dir().join(format!("bettermd-r16-palias-{suffix}"));

        #[cfg(unix)]
        let links_ready = std::os::unix::fs::symlink(&parent_dir, &up_link).is_ok()
            && std::os::unix::fs::symlink(&parent_dir, &deep_up_link).is_ok()
            && std::os::unix::fs::symlink(&parent_dir, &parent_alias).is_ok();
        #[cfg(windows)]
        let links_ready = [
            (&up_link, &parent_dir),
            (&deep_up_link, &parent_dir),
            (&parent_alias, &parent_dir),
        ]
        .iter()
        .all(|(link, target)| {
            Command::new("cmd")
                .args([
                    "/C",
                    "mklink",
                    "/J",
                    &link.to_string_lossy(),
                    &target.to_string_lossy(),
                ])
                .output()
                .is_ok_and(|out| out.status.success())
        });

        assert!(
            links_ready,
            "expected directory symlink (Unix) or NTFS junction (Windows) creation to succeed"
        );

        let mut attack_paths = vec![
            ws.join("up_link").join("ws").join("important.md"),
            parent_alias
                .join("ws")
                .join("up_link")
                .join("ws")
                .join("important.md"),
            parent_alias
                .join("ws")
                .join("sub")
                .join("deep_up_link")
                .join("ws")
                .join("important.md"),
        ];

        #[cfg(windows)]
        {
            let ws_clean = strip_verbatim_prefix(&ws.canonicalize().expect("canon ws"));
            let ws_str = ws_clean.to_string_lossy().into_owned();
            attack_paths.push(PathBuf::from(format!(
                r"\\.\{ws_str}\up_link\ws\important.md"
            )));
            let ws_fwd = ws_str.replace('\\', "/");
            attack_paths.push(PathBuf::from(format!(
                "//./{ws_fwd}/up_link/ws/important.md"
            )));
        }

        for attack in &attack_paths {
            assert!(
                rename_workspace_entry_in_workspace(&ws, attack, "hijacked.md").is_err(),
                "rename must reject intra-workspace ancestor symlink path: {}",
                attack.display()
            );
            assert!(
                delete_workspace_entry_with(&ws, attack, |_| Ok(())).is_err(),
                "delete must reject intra-workspace ancestor symlink path: {}",
                attack.display()
            );
            assert!(
                write_text_file_in_workspace(&ws, attack, "pwned").is_err(),
                "write must reject intra-workspace ancestor symlink path: {}",
                attack.display()
            );
        }

        assert_eq!(
            fs::read_to_string(&important).expect("read important"),
            "protected content"
        );
        assert!(!ws.join("hijacked.md").exists());

        // Legitimate file accessed through external strict-ancestor alias (no intra-workspace symlink) still works
        let normal_via_alias = parent_alias.join("ws").join("ok.md");
        write_text_file_in_workspace(&ws, &normal_via_alias, "safe write")
            .expect("normal file under external strict-ancestor alias should write");
        assert_eq!(
            fs::read_to_string(ws.join("ok.md")).expect("read ok"),
            "safe write"
        );
        let renamed_ok = rename_workspace_entry_in_workspace(&ws, &normal_via_alias, "ok2.md")
            .expect("normal file under external strict-ancestor alias should rename");
        assert!(renamed_ok.exists());
        delete_workspace_entry_with(&ws, &parent_alias.join("ws").join("ok2.md"), |p| {
            fs::remove_file(p).map_err(|e| e.to_string())
        })
        .expect("normal file under external strict-ancestor alias should delete");
        assert!(!ws.join("ok2.md").exists());

        let _ = fs::remove_dir(&up_link).or_else(|_| fs::remove_file(&up_link));
        let _ = fs::remove_dir(&deep_up_link).or_else(|_| fs::remove_file(&deep_up_link));
        let _ = fs::remove_dir(&parent_alias).or_else(|_| fs::remove_file(&parent_alias));
        fs::remove_dir_all(parent_dir).expect("cleanup parent_dir");
    }

    #[test]
    fn round16_blocks_trailing_separator_symlink_overwrite_in_text_and_binary_writes() {
        let root = fixture();
        let outside = fixture();
        let outside_md = outside.join("secret.md");
        let outside_xlsx = outside.join("secret.xlsx");
        fs::write(&outside_md, "outside secret md").expect("write outside md");
        fs::write(&outside_xlsx, b"PK\x03\x04secret").expect("write outside xlsx");

        // 1. Trailing path separators on regular files and existing directories are rejected
        let readme = root.join("README.md");
        let readme_str = readme.to_string_lossy().into_owned();
        let docs_str = root.join("docs").to_string_lossy().into_owned();
        for bad_target in [
            PathBuf::from(format!("{readme_str}/")),
            PathBuf::from(format!(r"{readme_str}\")),
            PathBuf::from(format!("{docs_str}/")),
            PathBuf::from(format!("{docs_str}/.")),
            readme.join("child.md"),
        ] {
            assert!(
                write_text_file_in_workspace(&root, &bad_target, "overwrite").is_err(),
                "text write must reject trailing separator / dir / file-parent path: {}",
                bad_target.display()
            );
        }
        assert_eq!(
            fs::read_to_string(&readme).expect("read readme"),
            "BetterMD\nwelcome"
        );

        // 2. Directory symlinks / NTFS junctions named like `.md` / `.xlsx` or acting as ancestor dirs
        let junc_md = root.join("junc.md");
        let junc_xlsx = root.join("junc.xlsx");
        let link_dir = root.join("link_dir");
        #[cfg(unix)]
        let dir_links_ready = std::os::unix::fs::symlink(&outside, &junc_md).is_ok()
            && std::os::unix::fs::symlink(&outside, &junc_xlsx).is_ok()
            && std::os::unix::fs::symlink(&outside, &link_dir).is_ok();
        #[cfg(windows)]
        let dir_links_ready = [(&junc_md, &outside), (&junc_xlsx, &outside), (&link_dir, &outside)]
            .iter()
            .all(|(link, target)| {
                Command::new("cmd")
                    .args([
                        "/C",
                        "mklink",
                        "/J",
                        &link.to_string_lossy(),
                        &target.to_string_lossy(),
                    ])
                    .output()
                    .is_ok_and(|out| out.status.success())
            });
        assert!(
            dir_links_ready,
            "expected directory symlink / NTFS junction creation to succeed"
        );

        let junc_md_str = junc_md.to_string_lossy().into_owned();
        for variant in [
            junc_md.clone(),
            PathBuf::from(format!("{junc_md_str}/")),
            PathBuf::from(format!(r"{junc_md_str}\")),
            PathBuf::from(format!("{junc_md_str}/.")),
            PathBuf::from(format!(r"{junc_md_str}\.")),
        ] {
            assert!(
                write_text_file_in_workspace(&root, &variant, "pwned").is_err(),
                "text write must refuse junction/symlink variant: {}",
                variant.display()
            );
        }
        let junc_xlsx_str = junc_xlsx.to_string_lossy().into_owned();
        let fake_xlsx_b64 = encode_base64(b"PK\x03\x04pwned");
        for variant in [
            junc_xlsx.clone(),
            PathBuf::from(format!("{junc_xlsx_str}/")),
            PathBuf::from(format!(r"{junc_xlsx_str}\")),
            PathBuf::from(format!("{junc_xlsx_str}/.")),
            PathBuf::from(format!(r"{junc_xlsx_str}\.")),
        ] {
            assert!(
                write_binary_file_in_workspace(&root, &variant, &fake_xlsx_b64).is_err(),
                "binary write must refuse junction/symlink variant: {}",
                variant.display()
            );
        }
        assert!(write_text_file_in_workspace(&root, &link_dir.join("escape.md"), "pwned").is_err());
        assert!(
            write_text_file_in_workspace(&root, &link_dir.join("missing").join("escape.md"), "pwned")
                .is_err()
        );
        assert!(
            write_binary_file_in_workspace(&root, &link_dir.join("escape.xlsx"), &fake_xlsx_b64)
                .is_err()
        );
        assert!(!outside.join("escape.md").exists());
        assert!(!outside.join("missing").exists());
        assert!(!outside.join("escape.xlsx").exists());

        // 3. Live & broken FILE symlinks (both text `.md` and binary `.xlsx`) with trailing `/` / `\` / `/.`
        let live_md_link = root.join("live_link.md");
        let broken_md_link = root.join("broken_link.md");
        let live_xlsx_link = root.join("live_link.xlsx");
        let broken_xlsx_link = root.join("broken_link.xlsx");
        let missing_md = outside.join("does_not_exist.md");
        let missing_xlsx = outside.join("does_not_exist.xlsx");

        #[cfg(unix)]
        let file_links_ready = std::os::unix::fs::symlink(&outside_md, &live_md_link).is_ok()
            && std::os::unix::fs::symlink(&missing_md, &broken_md_link).is_ok()
            && std::os::unix::fs::symlink(&outside_xlsx, &live_xlsx_link).is_ok()
            && std::os::unix::fs::symlink(&missing_xlsx, &broken_xlsx_link).is_ok();
        #[cfg(windows)]
        let file_links_ready = std::os::windows::fs::symlink_file(&outside_md, &live_md_link).is_ok()
            && std::os::windows::fs::symlink_file(&missing_md, &broken_md_link).is_ok()
            && std::os::windows::fs::symlink_file(&outside_xlsx, &live_xlsx_link).is_ok()
            && std::os::windows::fs::symlink_file(&missing_xlsx, &broken_xlsx_link).is_ok();

        if file_links_ready {
            for link in [&live_md_link, &broken_md_link] {
                let s = link.to_string_lossy().into_owned();
                for variant in [
                    link.clone(),
                    PathBuf::from(format!("{s}/")),
                    PathBuf::from(format!(r"{s}\")),
                    PathBuf::from(format!("{s}/.")),
                    PathBuf::from(format!(r"{s}\.")),
                ] {
                    assert!(
                        write_text_file_in_workspace(&root, &variant, "pwned").is_err(),
                        "text write must refuse file symlink variant: {}",
                        variant.display()
                    );
                }
                assert!(
                    link.symlink_metadata()
                        .expect("md symlink preserved")
                        .file_type()
                        .is_symlink(),
                    "file symlink must not be replaced by a regular file: {}",
                    link.display()
                );
            }
            for link in [&live_xlsx_link, &broken_xlsx_link] {
                let s = link.to_string_lossy().into_owned();
                for variant in [
                    link.clone(),
                    PathBuf::from(format!("{s}/")),
                    PathBuf::from(format!(r"{s}\")),
                    PathBuf::from(format!("{s}/.")),
                    PathBuf::from(format!(r"{s}\.")),
                ] {
                    assert!(
                        write_binary_file_in_workspace(&root, &variant, &fake_xlsx_b64).is_err(),
                        "binary write must refuse file symlink variant: {}",
                        variant.display()
                    );
                }
                assert!(
                    link.symlink_metadata()
                        .expect("xlsx symlink preserved")
                        .file_type()
                        .is_symlink(),
                    "xlsx file symlink must not be replaced by a regular file: {}",
                    link.display()
                );
            }
            assert_eq!(
                fs::read_to_string(&outside_md).expect("outside md intact"),
                "outside secret md"
            );
            assert_eq!(
                fs::read(&outside_xlsx).expect("outside xlsx intact"),
                b"PK\x03\x04secret"
            );
            assert!(!missing_md.exists());
            assert!(!missing_xlsx.exists());

            let _ = fs::remove_file(&live_md_link);
            let _ = fs::remove_file(&broken_md_link);
            let _ = fs::remove_file(&live_xlsx_link);
            let _ = fs::remove_file(&broken_xlsx_link);
        }

        let _ = fs::remove_dir(&junc_md).or_else(|_| fs::remove_file(&junc_md));
        let _ = fs::remove_dir(&junc_xlsx).or_else(|_| fs::remove_file(&junc_xlsx));
        let _ = fs::remove_dir(&link_dir).or_else(|_| fs::remove_file(&link_dir));
        fs::remove_dir_all(outside).expect("cleanup outside");
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn round17_create_entry_blocks_symlink_traversal_and_trailing_dir_syntax() {
        let suffix = next_temp_suffix();
        let parent_dir = env::temp_dir().join(format!("bettermd-r17-create-parent-{suffix}"));
        let ws = parent_dir.join("ws");
        let docs = ws.join("docs");
        fs::create_dir_all(&docs).expect("mkdir parent/ws/docs");

        let up_link = ws.join("up_link");
        let parent_alias = env::temp_dir().join(format!("bettermd-r17-create-palias-{suffix}"));
        let ws_alias = env::temp_dir().join(format!("bettermd-r17-create-walias-{suffix}"));

        #[cfg(unix)]
        let links_ready = std::os::unix::fs::symlink(&parent_dir, &up_link).is_ok()
            && std::os::unix::fs::symlink(&parent_dir, &parent_alias).is_ok()
            && std::os::unix::fs::symlink(&ws, &ws_alias).is_ok();
        #[cfg(windows)]
        let links_ready = [
            (&up_link, &parent_dir),
            (&parent_alias, &parent_dir),
            (&ws_alias, &ws),
        ]
        .iter()
        .all(|(link, target)| {
            Command::new("cmd")
                .args([
                    "/C",
                    "mklink",
                    "/J",
                    &link.to_string_lossy(),
                    &target.to_string_lossy(),
                ])
                .output()
                .is_ok_and(|out| out.status.success())
        });
        assert!(
            links_ready,
            "expected directory symlink (Unix) or NTFS junction (Windows) creation to succeed"
        );

        // 1. Intra-workspace symlink/junction and `..` traversal must be rejected for files & folders
        let mut blocked = vec![
            ws.join("up_link").join("ws").join("via_link.md"),
            parent_alias
                .join("ws")
                .join("up_link")
                .join("ws")
                .join("via_alias_link.md"),
            docs.join("..").join("via_parent.md"),
            ws.join("..").join("outside_escape.md"),
        ];
        #[cfg(windows)]
        {
            let ws_clean = strip_verbatim_prefix(&ws.canonicalize().expect("canon ws"));
            let ws_str = ws_clean.to_string_lossy().into_owned();
            blocked.push(PathBuf::from(format!(
                r"\\.\{ws_str}\up_link\ws\via_dev.md"
            )));
            let ws_fwd = ws_str.replace('\\', "/");
            blocked.push(PathBuf::from(format!(
                "//./{ws_fwd}/up_link/ws/via_fwd_dev.md"
            )));
        }

        for target in &blocked {
            assert!(
                create_workspace_entry_in_workspace(&ws, target, false).is_err(),
                "file creation must reject symlink/traversal path: {}",
                target.display()
            );
            assert!(
                create_workspace_entry_in_workspace(&ws, target, true).is_err(),
                "folder creation must reject symlink/traversal path: {}",
                target.display()
            );
        }
        assert!(!ws.join("via_link.md").exists());
        assert!(!ws.join("via_alias_link.md").exists());
        assert!(!ws.join("via_parent.md").exists());
        assert!(!parent_dir.join("outside_escape.md").exists());

        // 2. Trailing separators and `/.` / `\.` segments must be rejected when creating files
        let bad_base = ws.join("trailing.md").to_string_lossy().into_owned();
        for bad_file in [
            PathBuf::from(format!("{bad_base}/")),
            PathBuf::from(format!(r"{bad_base}\")),
            PathBuf::from(format!("{bad_base}/.")),
            PathBuf::from(format!(r"{bad_base}\.")),
            PathBuf::from(format!("{bad_base}/./.")),
            PathBuf::from(format!("{bad_base}/./")),
        ] {
            assert!(
                create_workspace_entry_in_workspace(&ws, &bad_file, false).is_err(),
                "file creation must reject trailing dir syntax: {}",
                bad_file.display()
            );
        }
        assert!(!ws.join("trailing.md").exists());

        // 3. External root-alias and strict-ancestor-alias creation still works cleanly
        create_workspace_entry_in_workspace(&ws_alias, &ws_alias.join("ok_alias.md"), false)
            .expect("normal file under aliased workspace root should create");
        assert!(ws.join("ok_alias.md").is_file());
        create_workspace_entry_in_workspace(&ws_alias, &ws_alias.join("ok_alias_dir"), true)
            .expect("normal folder under aliased workspace root should create");
        assert!(ws.join("ok_alias_dir").is_dir());
        create_workspace_entry_in_workspace(
            &ws,
            &parent_alias.join("ws").join("ok_parent_alias.md"),
            false,
        )
        .expect("normal file under external strict-ancestor alias should create");
        assert!(ws.join("ok_parent_alias.md").is_file());

        let _ = fs::remove_dir(&up_link).or_else(|_| fs::remove_file(&up_link));
        let _ = fs::remove_dir(&parent_alias).or_else(|_| fs::remove_file(&parent_alias));
        let _ = fs::remove_dir(&ws_alias).or_else(|_| fs::remove_file(&ws_alias));
        fs::remove_dir_all(parent_dir).expect("cleanup parent_dir");
    }

    #[test]
    fn round17_image_dir_blocks_symlink_and_parent_traversal() {
        let suffix = next_temp_suffix();
        let parent_dir = env::temp_dir().join(format!("bettermd-r17-img-parent-{suffix}"));
        let ws = parent_dir.join("ws");
        let docs = ws.join("docs");
        let existing_assets = ws.join("assets");
        fs::create_dir_all(&docs).expect("mkdir docs");
        fs::create_dir_all(&existing_assets).expect("mkdir assets");
        let source_png = parent_dir.join("external_source.png");
        let png_bytes = [137u8, 80, 78, 71, 13, 10, 26, 10];
        let png_b64 = encode_base64(&png_bytes);
        fs::write(&source_png, png_bytes).expect("write source png");
        let regular_file = ws.join("note.md");
        fs::write(&regular_file, "hello").expect("write note");

        let up_link = ws.join("up_link");
        let link_assets = ws.join("link_assets");
        let parent_alias = env::temp_dir().join(format!("bettermd-r17-img-palias-{suffix}"));
        let ws_alias = env::temp_dir().join(format!("bettermd-r17-img-walias-{suffix}"));

        #[cfg(unix)]
        let links_ready = std::os::unix::fs::symlink(&parent_dir, &up_link).is_ok()
            && std::os::unix::fs::symlink(&existing_assets, &link_assets).is_ok()
            && std::os::unix::fs::symlink(&parent_dir, &parent_alias).is_ok()
            && std::os::unix::fs::symlink(&ws, &ws_alias).is_ok();
        #[cfg(windows)]
        let links_ready = [
            (&up_link, &parent_dir),
            (&link_assets, &existing_assets),
            (&parent_alias, &parent_dir),
            (&ws_alias, &ws),
        ]
        .iter()
        .all(|(link, target)| {
            Command::new("cmd")
                .args([
                    "/C",
                    "mklink",
                    "/J",
                    &link.to_string_lossy(),
                    &target.to_string_lossy(),
                ])
                .output()
                .is_ok_and(|out| out.status.success())
        });
        assert!(
            links_ready,
            "expected directory symlink (Unix) or NTFS junction (Windows) creation to succeed"
        );

        let blocked_dirs = [
            ws.join("up_link").join("ws").join("assets"),
            ws.join("up_link").join("ws").join("created_via_link"),
            parent_alias
                .join("ws")
                .join("up_link")
                .join("ws")
                .join("assets"),
            link_assets.clone(),
            link_assets.join("nested_via_link"),
            docs.join("..").join("assets"),
            docs.join("..").join("created_via_dotdot"),
            regular_file.clone(),
        ];

        for target_dir in &blocked_dirs {
            assert!(
                save_workspace_image_in_workspace(&ws, target_dir, "blocked.png", &png_b64)
                    .is_err(),
                "save_workspace_image_in_workspace must reject target dir: {}",
                target_dir.display()
            );
            assert!(
                copy_image_to_workspace_assets_in_workspace(&ws, &source_png, target_dir).is_err(),
                "copy_image_to_workspace_assets_in_workspace must reject target dir: {}",
                target_dir.display()
            );
        }

        assert!(!existing_assets.join("blocked.png").exists());
        assert!(!existing_assets.join("external_source.png").exists());
        assert!(!existing_assets.join("nested_via_link").exists());
        assert!(!ws.join("created_via_link").exists());
        assert!(!ws.join("created_via_dotdot").exists());

        // External root-alias and strict-ancestor-alias image writes still work cleanly
        let saved = save_workspace_image_in_workspace(
            &ws_alias,
            &ws_alias.join("alias_media"),
            "ok.png",
            &png_b64,
        )
        .expect("save image under aliased workspace root");
        assert!(saved.starts_with(&ws_alias));
        assert!(ws.join("alias_media").join("ok.png").is_file());

        let copied = copy_image_to_workspace_assets_in_workspace(
            &ws,
            &source_png,
            &parent_alias.join("ws").join("parent_alias_media"),
        )
        .expect("copy image under external strict-ancestor alias");
        assert_eq!(copied, "external_source.png");
        assert!(ws
            .join("parent_alias_media")
            .join("external_source.png")
            .is_file());

        let _ = fs::remove_dir(&up_link).or_else(|_| fs::remove_file(&up_link));
        let _ = fs::remove_dir(&link_assets).or_else(|_| fs::remove_file(&link_assets));
        let _ = fs::remove_dir(&parent_alias).or_else(|_| fs::remove_file(&parent_alias));
        let _ = fs::remove_dir(&ws_alias).or_else(|_| fs::remove_file(&ws_alias));
        fs::remove_dir_all(parent_dir).expect("cleanup parent_dir");
    }

    #[test]
    fn round17_writable_file_rejects_trailing_dot_and_separator_syntax() {
        let root = fixture();
        let readme = root.join("README.md");
        let existing_xlsx = root.join("book.xlsx");
        let original_xlsx = b"PK\x03\x04original".to_vec();
        fs::write(&existing_xlsx, &original_xlsx).expect("write book.xlsx");

        let readme_str = readme.to_string_lossy().into_owned();
        let new_md_str = root.join("new.md").to_string_lossy().into_owned();
        for bad_text_target in [
            PathBuf::from(format!("{readme_str}/.")),
            PathBuf::from(format!(r"{readme_str}\.")),
            PathBuf::from(format!("{readme_str}/./.")),
            PathBuf::from(format!("{readme_str}/./")),
            PathBuf::from(format!("{new_md_str}/")),
            PathBuf::from(format!(r"{new_md_str}\")),
            PathBuf::from(format!("{new_md_str}/.")),
            PathBuf::from(format!(r"{new_md_str}\.")),
            PathBuf::from(format!("{new_md_str}/./.")),
        ] {
            assert!(
                write_text_file_in_workspace(&root, &bad_text_target, "corrupted").is_err(),
                "text write must reject trailing dir syntax: {}",
                bad_text_target.display()
            );
        }
        assert_eq!(
            fs::read_to_string(&readme).expect("read readme"),
            "BetterMD\nwelcome"
        );
        assert!(!root.join("new.md").exists());

        let xlsx_str = existing_xlsx.to_string_lossy().into_owned();
        let new_xlsx_str = root.join("fresh.xlsx").to_string_lossy().into_owned();
        let payload = encode_base64(b"PK\x03\x04corrupted");
        for bad_bin_target in [
            PathBuf::from(format!("{xlsx_str}/.")),
            PathBuf::from(format!(r"{xlsx_str}\.")),
            PathBuf::from(format!("{xlsx_str}/./.")),
            PathBuf::from(format!("{new_xlsx_str}/.")),
            PathBuf::from(format!(r"{new_xlsx_str}\.")),
            PathBuf::from(format!("{new_xlsx_str}/")),
            PathBuf::from(format!(r"{new_xlsx_str}\")),
        ] {
            assert!(
                write_binary_file_in_workspace(&root, &bad_bin_target, &payload).is_err(),
                "binary write must reject trailing dir syntax: {}",
                bad_bin_target.display()
            );
        }
        assert_eq!(fs::read(&existing_xlsx).expect("read xlsx"), original_xlsx);
        assert!(!root.join("fresh.xlsx").exists());

        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn round17_decode_base64_rejects_malformed_padding() {
        for malformed in [
            "AA=A",
            "AA=!",
            "AA==AAAA",
            "AAA=AAAA",
            "=AAA",
            "A=AA",
            "====",
            "AA==\nAAAA",
            "AAA=\r\nAAAA",
        ] {
            assert!(
                decode_base64(malformed).is_err(),
                "decode_base64 must reject malformed padding: {malformed:?}"
            );
        }

        assert_eq!(decode_base64("").expect("empty"), Vec::<u8>::new());
        assert_eq!(decode_base64("AA==").expect("AA=="), vec![0]);
        assert_eq!(decode_base64("AAA=").expect("AAA="), vec![0, 0]);
        assert_eq!(decode_base64("AAAA").expect("AAAA"), vec![0, 0, 0]);
        assert_eq!(
            decode_base64("AAAAAA==").expect("multi-chunk =="),
            vec![0, 0, 0, 0]
        );
        assert_eq!(
            decode_base64("AAAA\nAAA=").expect("whitespace + trailing ="),
            vec![0, 0, 0, 0, 0]
        );
        assert_eq!(decode_base64("SGVsbG8=").expect("Hello"), b"Hello");
    }

    #[test]
    fn round18_decode_text_bytes_preserves_utf8_with_isolated_invalid_bytes() {
        // Case 1: UTF-8 Chinese log truncated mid-codepoint (single trailing 0xE4 byte)
        let mut truncated_utf8 = "你好世界\n这是一份UTF-8日志\n".as_bytes().to_vec();
        truncated_utf8.push(0xE4);
        let decoded = decode_text_bytes(&truncated_utf8);
        assert_eq!(decoded.encoding, "utf-8");
        assert!(decoded.content.contains("你好世界"));
        assert!(decoded.content.contains("这是一份UTF-8日志"));

        // Case 2: UTF-8 Chinese text with an even 2-byte stray sequence that happens to be valid GB18030
        let mut stray_pair_utf8 = "你好世界，这是一段正常的UTF-8中文日志内容\n".as_bytes().to_vec();
        stray_pair_utf8.extend_from_slice(&[0xE9, 0x61]);
        let decoded2 = decode_text_bytes(&stray_pair_utf8);
        assert_eq!(decoded2.encoding, "utf-8");
        assert!(decoded2.content.contains("你好世界"));

        // Case 3: Pure ASCII + single truncated invalid UTF-8 byte should default to utf-8, not gb18030
        let ascii_bad = b"hello world\n\xE4";
        let decoded3 = decode_text_bytes(ascii_bad);
        assert_eq!(decoded3.encoding, "utf-8");
        assert!(decoded3.content.starts_with("hello world\n"));

        // Case 4: Real legacy GB18030 / Shift-JIS / EUC-KR still decode cleanly without regression
        let (gb_bytes, _, _) = encoding_rs::GB18030.encode("你好，这是 GB18030 中文文档");
        let gb_decoded = decode_text_bytes(&gb_bytes);
        assert_eq!(gb_decoded.encoding, "gb18030");
        assert_eq!(gb_decoded.content, "你好，这是 GB18030 中文文档");

        let (sjis_bytes, _, _) = encoding_rs::SHIFT_JIS.encode("こんにちは、Shift-JIS テストです");
        let sjis_decoded = decode_text_bytes(&sjis_bytes);
        assert_eq!(sjis_decoded.encoding, "shift-jis");
        assert_eq!(sjis_decoded.content, "こんにちは、Shift-JIS テストです");

        let (kr_bytes, _, _) = encoding_rs::EUC_KR.encode("안녕하세요 EUC-KR 문서입니다");
        let kr_decoded = decode_text_bytes(&kr_bytes);
        assert_eq!(kr_decoded.encoding, "euc-kr");
        assert_eq!(kr_decoded.content, "안녕하세요 EUC-KR 문서입니다");

        // Case 5: GB18030 Chinese characters whose bytes happen to overlap 2-byte UTF-8 sequences
        // (铅/千/钱/签/潜/艇/全/去) must NEVER be misdecoded as lossy UTF-8 mojibake.
        let sample = "id,name\n1,铅笔\n2,千钱签\n3,潜艇\n4,全去";
        let (gb_tricky, _, _) = encoding_rs::GB18030.encode(sample);
        let decoded_tricky = decode_text_bytes(&gb_tricky);
        assert_eq!(decoded_tricky.encoding, "gb18030");
        assert_eq!(decoded_tricky.content, sample);
    }

    #[test]
    fn native_yaml_toml_xml_extensions_supported_in_workspace() {
        let root = fixture();
        let files = [
            ("app.yaml", "name: folio\nport: 8080\n"),
            ("ci.yml", "jobs:\n  test: true\n"),
            ("Cargo.toml", "[package]\nname = \"folio\"\n"),
            ("pom.xml", "<project><name>folio</name></project>\n"),
        ];
        for (name, body) in files {
            let p = root.join(name);
            write_text_file_in_workspace(&root, &p, body).expect("write config file");
            let decoded = read_text_file_decoded(&p).expect("read config file");
            assert_eq!(decoded.content, body);
        }
        let tree = scan_root(&root, &allowed_extensions()).expect("scan root");
        let names: Vec<&str> = tree.iter().map(|n| n.name.as_str()).collect();
        for (name, _) in files {
            assert!(names.contains(&name), "missing {name} in scanned tree");
        }
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn v0141_save_image_atomic_and_drop_target_strips_verbatim_workspace() {
        let root = fixture();
        let assets_dir = root.join("assets");
        let saved = save_workspace_image_in_workspace(&root, &assets_dir, "shot.png", "iVBORw0KGgo=")
            .expect("atomic image save should succeed");
        assert!(saved.is_file());
        let stray_temps: Vec<_> = fs::read_dir(&assets_dir)
            .expect("read assets dir")
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().starts_with(".folio-img-"))
            .collect();
        assert!(stray_temps.is_empty(), "atomic write left temporary files behind");

        let yaml_path = root.join("config.yaml");
        fs::write(&yaml_path, "k: v\n").expect("write yaml");
        let canonical_root = root.canonicalize().expect("canonical root");
        let drop = resolve_drop_path_with_root(&yaml_path, Some(&canonical_root))
            .expect("resolve drop with verbatim root");
        assert!(
            !drop.workspace.starts_with(r"\\?\"),
            "workspace should strip Windows verbatim prefix: {}",
            drop.workspace
        );
        assert!(
            !drop.file.as_deref().unwrap_or("").starts_with(r"\\?\"),
            "file should strip Windows verbatim prefix: {:?}",
            drop.file
        );

        let err = create_workspace_entry_in_workspace(&root, &root.join("bad.exe"), false)
            .expect_err("unsupported extension should fail");
        assert!(err.contains(".yaml") && err.contains(".toml") && err.contains(".xml"));
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn v0143_export_guards_decode_sampling_search_snippet_rename_and_cli_targets() {
        let root = fixture();

        // 1. Export guards reject trailing slash, parent traversal (`..`), and directory overwrite
        let existing_dir = root.join("docs");
        assert!(export_text_file_to_path(&root.join("out.md/"), "# x").is_err());
        assert!(export_text_file_to_path(&root.join("docs/../out.md"), "# x").is_err());
        let dir_as_md = root.join("folder.md");
        fs::create_dir(&dir_as_md).expect("create dir named folder.md");
        assert!(export_text_file_to_path(&dir_as_md, "# x").is_err());
        assert!(export_binary_file_to_path(&existing_dir, "iVBORw0KGgo=").is_err());
        assert!(export_text_file_to_path(&root.join("ok.md"), "# valid").is_ok());

        // 2. Large (> 64 KB) GB18030 file decodes cleanly via prefix sampling without corrupting tail
        let mut long_zh = String::new();
        for idx in 0..4_000 {
            let _ = writeln!(&mut long_zh, "第 {idx} 行：这是用于测试大文件编码采样识别的中文段落。");
        }
        let (gb_bytes, _, _) = encoding_rs::GB18030.encode(&long_zh);
        assert!(gb_bytes.len() > 80_000);
        let decoded = decode_text_bytes(&gb_bytes);
        assert_eq!(decoded.encoding, "gb18030");
        assert_eq!(decoded.content, long_zh);

        // 3. Search truncates huge single-line matches around the match without breaking UTF-8
        let huge_line = format!(
            "{}TARGET_TOKEN{}",
            "前".repeat(1_000),
            "后".repeat(1_000)
        );
        fs::write(root.join("minified.txt"), &huge_line).expect("write huge line");
        let mut search_results = Vec::new();
        collect_files_with_options(
            &root,
            &allowed_extensions(),
            "TARGET_TOKEN",
            true,
            false,
            &mut search_results,
        )
        .expect("search huge line");
        assert_eq!(search_results.len(), 1);
        assert!(search_results[0].text.contains("TARGET_TOKEN"));
        assert!(
            search_results[0].text.chars().count() <= MAX_SEARCH_SNIPPET_CHARS + 2,
            "snippet should stay bounded, got {} chars",
            search_results[0].text.chars().count()
        );

        // 4. rename_workspace_entry rejects nonexistent source even when new_name == current_name
        assert!(
            rename_workspace_entry_in_workspace(&root, &root.join("missing.md"), "missing.md")
                .is_err()
        );
        assert!(
            rename_workspace_entry_in_workspace(&root, &root.join("README.md/"), "README2.md")
                .is_err()
        );

        // 5. resolve_cli_targets preserves leading spaces, supports `--`, and opens existing `-draft.md`
        let leading_space = root.join(" spaced.md");
        let dash_file = root.join("-draft.md");
        fs::write(&leading_space, "# space").expect("write spaced file");
        fs::write(&dash_file, "# dash").expect("write dash file");
        let args = vec![
            "folio.exe".to_string(),
            "--unknown-flag".to_string(),
            "-draft.md".to_string(),
            "--".to_string(),
            " spaced.md".to_string(),
        ];
        let targets = resolve_cli_targets(&args, Some(&root.to_string_lossy()));
        assert_eq!(targets.len(), 2);
        assert!(targets
            .iter()
            .any(|t| t.file.as_deref().is_some_and(|f| f.ends_with("-draft.md"))));
        assert!(targets
            .iter()
            .any(|t| t.file.as_deref().is_some_and(|f| f.ends_with(" spaced.md"))));

        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn v0144_decode_ascii_prefix_and_unicode_case_expanding_search() {
        // 1. >64 KB pure-ASCII prefix followed by Shift-JIS, EUC-KR, or lossy UTF-8 must NOT misclassify as GB18030
        let ascii_prefix = "header_ascii_log_line_0123456789\n".repeat(2_200); // ~72 KB
        assert!(ascii_prefix.len() > 65_536);

        let sjis_tail = "キー,セリフ\nDLG_1,こんにちは世界\nDLG_2,ありがとう\n";
        let (sjis_tail_bytes, _, _) = encoding_rs::SHIFT_JIS.encode(sjis_tail);
        let mut sjis_full = ascii_prefix.as_bytes().to_vec();
        sjis_full.extend_from_slice(&sjis_tail_bytes);
        let sjis_dec = decode_text_bytes(&sjis_full);
        assert_eq!(sjis_dec.encoding, "shift-jis");
        assert!(sjis_dec.content.ends_with(sjis_tail));

        let euckr_tail = "키,대사\n안녕하세요 세계\n저장 확인 취소\n";
        let (euckr_tail_bytes, _, _) = encoding_rs::EUC_KR.encode(euckr_tail);
        let mut euckr_full = ascii_prefix.as_bytes().to_vec();
        euckr_full.extend_from_slice(&euckr_tail_bytes);
        let euckr_dec = decode_text_bytes(&euckr_full);
        assert_eq!(euckr_dec.encoding, "euc-kr");
        assert!(euckr_dec.content.ends_with(euckr_tail));

        let utf8_tail = "你好世界，这是一段正常的UTF-8中文日志内容，包含完整汉字与标点。\n";
        let mut lossy_utf8 = ascii_prefix.as_bytes().to_vec();
        lossy_utf8.extend_from_slice(utf8_tail.as_bytes());
        lossy_utf8.push(0xE4); // isolated truncated trailing UTF-8 lead byte
        let utf8_dec = decode_text_bytes(&lossy_utf8);
        assert_eq!(utf8_dec.encoding, "utf-8");
        assert!(utf8_dec.content.contains("这是一段正常的UTF-8中文日志内容"));

        // 2. LineMatcher::find_match_start accurately maps byte offsets across case-expanding Unicode ('İ', 'ẞ')
        let long_unicode_line = format!("{}{}TARGET_END", "İ".repeat(300), "a".repeat(150));
        let matcher = LineMatcher::build("target_end", false, false)
            .expect("compile matcher")
            .expect("non-empty matcher");
        let match_start = matcher
            .find_match_start(&long_unicode_line)
            .expect("should find TARGET_END");
        assert_eq!(&long_unicode_line[match_start..], "TARGET_END");
        let snippet = truncate_search_line_snippet(&long_unicode_line, match_start, MAX_SEARCH_SNIPPET_CHARS);
        assert!(snippet.contains("TARGET_END"));
    }

    #[test]
    fn v0145_line_matcher_cancellation_utf8_2byte_decode_and_delete_trailing_dir_guard() {
        // 1. P1-28: Equal-length cancellation between 'İ' (+1 byte) and 'ẞ' (-1 byte) + mid-expansion '\u{0307}'
        let cancel_line = format!(
            "{}TARGET{}{}",
            "İ".repeat(300),
            "x".repeat(300),
            "ẞ".repeat(300)
        );
        assert_eq!(cancel_line.len(), cancel_line.to_lowercase().len());
        let matcher = LineMatcher::build("target", false, false)
            .expect("compile")
            .expect("matcher");
        let start = matcher.find_match_start(&cancel_line).expect("found target");
        assert_eq!(&cancel_line[start..start + 6], "TARGET");
        let snippet = truncate_search_line_snippet(&cancel_line, start, MAX_SEARCH_SNIPPET_CHARS);
        assert!(snippet.contains("TARGET"));

        let comb_line = format!("{}İ", "a".repeat(500));
        let comb_matcher = LineMatcher::build("\u{0307}", false, false)
            .expect("compile")
            .expect("matcher");
        let comb_start = comb_matcher
            .find_match_start(&comb_line)
            .expect("found combining dot");
        assert_eq!(comb_start, 500);

        // 2. P1-29: Valid-sample >64 KB single-CJK / European UTF-8 & small lossy European / Cyrillic UTF-8
        let mut single_cjk_big = "Hello 好!\n".as_bytes().to_vec();
        single_cjk_big.extend(std::iter::repeat_n(b'a', 70_000));
        single_cjk_big.push(0xE4);
        let dec_a = decode_text_bytes(&single_cjk_big);
        assert_eq!(dec_a.encoding, "utf-8");
        assert!(dec_a.content.starts_with("Hello 好!\n"));

        let mut euro_big = "café résumé naïve\n".as_bytes().to_vec();
        euro_big.extend(std::iter::repeat_n(b'a', 70_000));
        euro_big.push(0xE4);
        let dec_b = decode_text_bytes(&euro_big);
        assert_eq!(dec_b.encoding, "utf-8");
        assert!(dec_b.content.starts_with("café résumé naïve\n"));

        let mut euro_small = "café résumé naïve\n".as_bytes().to_vec();
        euro_small.push(0xE4);
        let dec_c = decode_text_bytes(&euro_small);
        assert_eq!(dec_c.encoding, "utf-8");
        assert!(dec_c.content.starts_with("café résumé naïve\n"));

        let mut cyrillic_small = "Привет мир, тест\n".as_bytes().to_vec();
        cyrillic_small.push(0xE4);
        let dec_d = decode_text_bytes(&cyrillic_small);
        assert_eq!(dec_d.encoding, "utf-8");
        assert!(dec_d.content.starts_with("Привет мир, тест\n"));

        // 2b. Round-2 regression: >64 KB valid GB18030 / EUC-KR / Shift-JIS with 2-byte UTF-8-compatible header
        // must NEVER misclassify as UTF-8 mojibake.
        let (gb_head, _, _) = encoding_rs::GB18030.encode("id,系统,平台,实时,专业,统一,通知\n");
        let (gb_tail, _, _) = encoding_rs::GB18030.encode("\n2001,你好世界\n");
        let mut gb_big = gb_head.to_vec();
        gb_big.extend(std::iter::repeat_n(b'a', 70_000));
        gb_big.extend_from_slice(&gb_tail);
        let dec_gb = decode_text_bytes(&gb_big);
        assert_eq!(dec_gb.encoding, "gb18030");
        assert!(dec_gb.content.starts_with("id,系统,平台"));
        assert!(dec_gb.content.contains("你好世界"));

        let (ko_head, _, _) = encoding_rs::EUC_KR.encode("id,키,칸,표\n");
        let (ko_tail, _, _) = encoding_rs::EUC_KR.encode("\n안녕하세요\n");
        let mut ko_big = ko_head.to_vec();
        ko_big.extend(std::iter::repeat_n(b'a', 70_000));
        ko_big.extend_from_slice(&ko_tail);
        let dec_ko = decode_text_bytes(&ko_big);
        assert_eq!(dec_ko.encoding, "euc-kr");
        assert!(dec_ko.content.contains("안녕하세요"));

        let (sjis_tail, _, _) = encoding_rs::SHIFT_JIS.encode("\nこんにちは\n");
        let mut sjis_big = b"id,\xC3\xBD\xCF\xB2\n".to_vec();
        sjis_big.extend(std::iter::repeat_n(b'a', 70_000));
        sjis_big.extend_from_slice(&sjis_tail);
        let dec_sjis = decode_text_bytes(&sjis_big);
        assert_eq!(dec_sjis.encoding, "shift-jis");
        assert!(dec_sjis.content.contains("こんにちは"));

        // 3. P2-19: delete_workspace_entry_with rejects trailing '/' and '/.' on regular files
        let root = fixture();
        let file = root.join("README.md");
        let trailing_slash = PathBuf::from(format!("{}/", file.display()));
        let trailing_dot = PathBuf::from(format!("{}\\.", file.display()));
        assert!(delete_workspace_entry_with(&root, &trailing_slash, |_| Ok(())).is_err());
        assert!(delete_workspace_entry_with(&root, &trailing_dot, |_| Ok(())).is_err());
        assert!(file.exists());
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn v0146_decode_text_bytes_boundary_straddle_context_and_safe_sync() {
        // R1: First invalid UTF-8 byte straddling `[sample_end - 3, sample_end - 1]` (64 KB boundary)
        // must still trigger `err_sample` so >64 KB GB18030 is never misclassified as UTF-8.
        let (gb_head, _, _) = encoding_rs::GB18030.encode("id,系统,平台\n");
        let (gb_tail, _, _) = encoding_rs::GB18030.encode("你好世界，系统日志内容\n");
        let mut straddle_gb = gb_head.to_vec();
        // Pad so the UTF-8 lead byte `0xC3` of GB18030 2-byte char `0xC3 0x41` lands at byte 65535 (`sample_end - 1`)
        assert!(straddle_gb.len() < 65_535);
        straddle_gb.resize(65_535, b'a');
        straddle_gb.extend_from_slice(&[0xC3, 0x41]);
        straddle_gb.extend_from_slice(&gb_tail);
        let dec_r1 = decode_text_bytes(&straddle_gb);
        assert_eq!(dec_r1.encoding, "gb18030");
        assert!(dec_r1.content.contains("你好世界，系统日志内容"));

        // R2: Lossy >64 KB UTF-8 whose valid CJK content lies in the 2 KB immediately preceding `\n` + invalid byte
        // preserves multi-KB pre-error context via forward sync instead of stopping at `err_pos - 1`.
        let mut pre_err_utf8 = b"a\xC3\xA9".to_vec();
        pre_err_utf8.extend(std::iter::repeat_n(b'x', 66_000));
        pre_err_utf8.push(b'\n');
        for _ in 0..80 {
            pre_err_utf8.extend_from_slice("这是一段位于错误字节前的正常中文日志内容\n".as_bytes());
        }
        pre_err_utf8.push(0xFF);
        pre_err_utf8.extend_from_slice(b"tail\n");
        let dec_r2 = decode_text_bytes(&pre_err_utf8);
        assert_eq!(dec_r2.encoding, "utf-8");
        assert!(dec_r2.content.contains("这是一段位于错误字节前的正常中文日志内容"));

        // R3: Syncing strictly on `< 0x30` never splits 4-byte GB18030 characters whose 2nd/4th bytes are ASCII digits `0x30..=0x39`.
        let (gb_4byte, _, _) = encoding_rs::GB18030.encode("😀😁😂😃😄");
        let mut sync_gb = gb_head.to_vec();
        sync_gb.extend(std::iter::repeat_n(b'a', 66_000));
        sync_gb.push(b'\n');
        for _ in 0..100 {
            sync_gb.extend_from_slice(&gb_4byte);
        }
        sync_gb.extend_from_slice(&gb_tail);
        let dec_r3 = decode_text_bytes(&sync_gb);
        assert_eq!(dec_r3.encoding, "gb18030");
        assert!(dec_r3.content.contains("😀😁😂😃😄"));
        assert!(dec_r3.content.contains("你好世界"));
    }
}
