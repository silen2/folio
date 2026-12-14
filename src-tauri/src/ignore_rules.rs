use regex::Regex;
use std::{
    fs,
    path::{Path, PathBuf},
    sync::Arc,
};

/// Directories universally ignored regardless of workspace type (VCS, IDE, caches, dependencies).
const ALWAYS_IGNORED_DIRS: &[&str] = &[
    ".git",
    ".hg",
    ".svn",
    ".idea",
    ".vscode",
    ".next",
    ".nuxt",
    ".venv",
    "venv",
    "__pycache__",
    "node_modules",
    ".turbo",
    ".cache",
    ".parcel-cache",
    ".pytest_cache",
];

/// Software project manifests that indicate sibling `dist`/`build`/`out` are generated artifacts.
const GENERAL_PROJECT_MANIFESTS: &[&str] = &[
    "package.json",
    "Cargo.toml",
    "pyproject.toml",
    "setup.py",
    "go.mod",
    "pom.xml",
    "build.gradle",
    "build.gradle.kts",
    "settings.gradle",
    "CMakeLists.txt",
    "Makefile",
    "tsconfig.json",
    "vite.config.ts",
    "vite.config.js",
    "webpack.config.js",
    "composer.json",
    "Gemfile",
];

/// Manifests that specifically generate a `target/` build directory (Rust / Maven / Gradle / CMake).
const TARGET_PROJECT_MANIFESTS: &[&str] = &[
    "Cargo.toml",
    "pom.xml",
    "build.gradle",
    "build.gradle.kts",
    "settings.gradle",
    "CMakeLists.txt",
    "Makefile",
];

pub fn is_always_ignored_dir(name: &str) -> bool {
    ALWAYS_IGNORED_DIRS
        .iter()
        .any(|ignored| ignored.eq_ignore_ascii_case(name))
}

fn has_any_manifest(parent_dir: &Path, manifests: &[&str]) -> bool {
    manifests
        .iter()
        .any(|manifest| parent_dir.join(manifest).is_file())
}

/// Context-aware directory ignore check:
/// - Always ignores VCS / dependency / cache directories (`.git`, `node_modules`, etc.).
/// - Only ignores `target`, `dist`, `build`, `out` when `parent_dir` holds a matching code project
///   manifest, so ordinary notes/documentation folders named `build` or `target` stay visible.
pub fn is_context_ignored_dir(parent_dir: &Path, name: &str) -> bool {
    if is_always_ignored_dir(name) {
        return true;
    }
    if name.eq_ignore_ascii_case("target") {
        return has_any_manifest(parent_dir, TARGET_PROJECT_MANIFESTS);
    }
    if name.eq_ignore_ascii_case("dist")
        || name.eq_ignore_ascii_case("build")
        || name.eq_ignore_ascii_case("out")
    {
        return has_any_manifest(parent_dir, GENERAL_PROJECT_MANIFESTS);
    }
    false
}

#[derive(Debug)]
struct CompiledRule {
    negated: bool,
    dir_only: bool,
    anchored: bool,
    regex: Regex,
}

#[derive(Debug)]
struct DirIgnoreRules {
    base_dir: PathBuf,
    rules: Vec<CompiledRule>,
}

/// Hierarchical `.gitignore` matcher stack evaluated from workspace root down into nested folders.
#[derive(Debug, Clone, Default)]
pub struct IgnoreStack {
    layers: Vec<Arc<DirIgnoreRules>>,
}

impl IgnoreStack {
    pub fn for_root(root: &Path) -> Self {
        let mut stack = Self::default();
        stack.push_dir_gitignore(root);
        stack
    }

    pub fn enter_dir(&self, dir: &Path) -> Self {
        let mut next = self.clone();
        next.push_dir_gitignore(dir);
        next
    }

    fn push_dir_gitignore(&mut self, dir: &Path) {
        let ignore_file = dir.join(".gitignore");
        let Ok(content) = fs::read_to_string(&ignore_file) else {
            return;
        };
        let rules = parse_gitignore(&content);
        if !rules.is_empty() {
            self.layers.push(Arc::new(DirIgnoreRules {
                base_dir: dir.to_path_buf(),
                rules,
            }));
        }
    }

    /// Evaluates whether `path` is ignored by any `.gitignore` layer currently in scope.
    /// Later rules (and deeper `.gitignore` files) take precedence, supporting `!negation`.
    pub fn is_gitignored(&self, path: &Path, is_dir: bool) -> bool {
        let mut ignored = false;
        for layer in &self.layers {
            let Ok(rel) = path.strip_prefix(&layer.base_dir) else {
                continue;
            };
            let rel_str = normalize_rel_path(rel);
            if rel_str.is_empty() {
                continue;
            }
            let file_name = path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();

            for rule in &layer.rules {
                if rule.dir_only && !is_dir {
                    continue;
                }
                let matched = if rule.anchored {
                    rule.regex.is_match(&rel_str)
                } else {
                    rule.regex.is_match(&file_name) || rule.regex.is_match(&rel_str)
                };
                if matched {
                    ignored = !rule.negated;
                }
            }
        }
        ignored
    }

    /// Combined check used by workspace scanning and searching.
    pub fn should_ignore(&self, parent_dir: &Path, path: &Path, name: &str, is_dir: bool) -> bool {
        if is_dir && is_context_ignored_dir(parent_dir, name) {
            return true;
        }
        self.is_gitignored(path, is_dir)
    }
}

fn normalize_rel_path(rel: &Path) -> String {
    rel.to_string_lossy().replace('\\', "/")
}

fn parse_gitignore(content: &str) -> Vec<CompiledRule> {
    let content = content.strip_prefix('\u{FEFF}').unwrap_or(content);
    let mut rules = Vec::new();
    for raw_line in content.lines() {
        let line = raw_line.trim_end_matches('\r');
        // Trim unescaped trailing spaces
        let trimmed = trim_unescaped_trailing_spaces(line);
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }

        let (negated, rest) = if let Some(after) = trimmed.strip_prefix('!') {
            (true, after)
        } else if trimmed.starts_with(r"\#") || trimmed.starts_with(r"\!") {
            (false, &trimmed[1..])
        } else {
            (false, trimmed)
        };

        if rest.is_empty() {
            continue;
        }

        let (dir_only, rest) = if let Some(without_slash) = rest.strip_suffix('/') {
            (true, without_slash)
        } else {
            (false, rest)
        };

        if rest.is_empty() {
            continue;
        }

        let (leading_slash, pattern) = if let Some(without_lead) = rest.strip_prefix('/') {
            (true, without_lead)
        } else {
            (false, rest)
        };

        if pattern.is_empty() {
            continue;
        }

        let anchored = leading_slash || pattern.contains('/');
        if let Some(regex) = glob_to_regex(pattern, anchored) {
            rules.push(CompiledRule {
                negated,
                dir_only,
                anchored,
                regex,
            });
        }
    }
    rules
}

fn trim_unescaped_trailing_spaces(line: &str) -> &str {
    let bytes = line.as_bytes();
    let mut end = bytes.len();
    while end > 0 && bytes[end - 1] == b' ' {
        let mut backslashes = 0usize;
        let mut j = end - 1;
        while j > 0 && bytes[j - 1] == b'\\' {
            backslashes += 1;
            j -= 1;
        }
        if backslashes % 2 == 1 {
            break;
        }
        end -= 1;
    }
    &line[..end]
}

fn glob_to_regex(pattern: &str, anchored: bool) -> Option<Regex> {
    let mut out = String::with_capacity(pattern.len() * 2 + 12);
    if cfg!(windows) {
        out.push_str("(?i)");
    }
    if anchored {
        out.push('^');
    } else {
        out.push_str("(?:^|/)");
    }

    let chars: Vec<char> = pattern.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        match chars[i] {
            '\\' if i + 1 < chars.len() => {
                out.push_str(&regex::escape(&chars[i + 1].to_string()));
                i += 2;
            }
            '*' => {
                if i + 1 < chars.len() && chars[i + 1] == '*' {
                    // Handle `**/` matching zero or more directories
                    if i + 2 < chars.len() && chars[i + 2] == '/' {
                        out.push_str("(?:.*/)?");
                        i += 3;
                    } else {
                        out.push_str(".*");
                        i += 2;
                    }
                } else {
                    out.push_str("[^/]*");
                    i += 1;
                }
            }
            '?' => {
                out.push_str("[^/]");
                i += 1;
            }
            '[' => {
                let mut j = i + 1;
                let negated = j < chars.len() && (chars[j] == '!' || chars[j] == '^');
                if negated {
                    j += 1;
                }
                let content_start = j;
                let mut close_idx: Option<usize> = None;
                while j < chars.len() {
                    if chars[j] == '\\' && j + 1 < chars.len() {
                        j += 2;
                        continue;
                    }
                    if chars[j] == ']' && j > content_start {
                        close_idx = Some(j);
                        break;
                    }
                    j += 1;
                }
                if let Some(end) = close_idx {
                    out.push('[');
                    if negated {
                        out.push('^');
                        out.push('/');
                    }
                    #[derive(Clone, Copy, PartialEq, Eq)]
                    enum ClassState {
                        None,
                        Literal(char),
                        InRange,
                    }
                    let mut k = content_start;
                    let mut state = ClassState::None;
                    while k < end {
                        if chars[k] == '\\' && k + 1 < end {
                            let escaped = chars[k + 1];
                            if matches!(escaped, '\\' | '[' | ']' | '-' | '^' | '&' | '~') {
                                out.push('\\');
                            }
                            out.push(escaped);
                            state = if state == ClassState::InRange || escaped == '-' {
                                ClassState::None
                            } else {
                                ClassState::Literal(escaped)
                            };
                            k += 2;
                        } else {
                            let ch = chars[k];
                            if ch == '-' {
                                let next_char = if k + 1 < end {
                                    if chars[k + 1] == '\\' && k + 2 < end {
                                        Some(chars[k + 2])
                                    } else {
                                        Some(chars[k + 1])
                                    }
                                } else {
                                    None
                                };
                                let valid_range = matches!(
                                    state,
                                    ClassState::Literal(start)
                                        if next_char.is_some_and(|next| next != '-' && start <= next)
                                );
                                if !valid_range {
                                    out.push('\\');
                                    out.push('-');
                                    state = ClassState::None;
                                } else {
                                    out.push('-');
                                    state = ClassState::InRange;
                                }
                                k += 1;
                                continue;
                            }
                            if matches!(ch, '[' | ']' | '\\' | '&' | '~')
                                || (ch == '^' && k == content_start && !negated)
                            {
                                out.push('\\');
                            }
                            out.push(ch);
                            state = if state == ClassState::InRange {
                                ClassState::None
                            } else {
                                ClassState::Literal(ch)
                            };
                            k += 1;
                        }
                    }
                    out.push(']');
                    i = end + 1;
                } else {
                    out.push_str(r"\[");
                    i += 1;
                }
            }
            ch => {
                out.push_str(&regex::escape(&ch.to_string()));
                i += 1;
            }
        }
    }

    out.push('$');
    Regex::new(&out).ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        env,
        time::{SystemTime, UNIX_EPOCH},
    };

    fn temp_workspace(prefix: &str) -> PathBuf {
        let suffix = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("time")
            .as_nanos();
        let root = env::temp_dir().join(format!("folio-ignore-{prefix}-{suffix}"));
        fs::create_dir_all(&root).expect("mkdir");
        root
    }

    #[test]
    fn context_aware_dirs_ignore_only_beside_project_manifests() {
        let notes = temp_workspace("notes");
        fs::create_dir_all(notes.join("build")).expect("notes build");
        fs::create_dir_all(notes.join("target")).expect("notes target");
        fs::create_dir_all(notes.join("dist")).expect("notes dist");

        // Plain documentation workspace: build/target/dist are NOT ignored!
        assert!(!is_context_ignored_dir(&notes, "build"));
        assert!(!is_context_ignored_dir(&notes, "target"));
        assert!(!is_context_ignored_dir(&notes, "dist"));
        // Always-ignored VCS/deps stay ignored everywhere
        assert!(is_context_ignored_dir(&notes, ".git"));
        assert!(is_context_ignored_dir(&notes, "node_modules"));

        // Add package.json -> dist & build become ignored, while target still waits for Rust/JVM manifest
        fs::write(notes.join("package.json"), "{}").expect("pkg");
        assert!(is_context_ignored_dir(&notes, "dist"));
        assert!(is_context_ignored_dir(&notes, "build"));
        assert!(!is_context_ignored_dir(&notes, "target"));

        // Add Cargo.toml -> target becomes ignored too
        fs::write(notes.join("Cargo.toml"), "[package]").expect("cargo");
        assert!(is_context_ignored_dir(&notes, "target"));

        fs::remove_dir_all(notes).expect("cleanup");
    }

    #[test]
    fn parses_gitignore_wildcards_dir_only_anchored_negation_and_nested_layers() {
        let root = temp_workspace("gitignore");
        fs::create_dir_all(root.join("docs/private")).expect("mkdir");
        fs::create_dir_all(root.join("notes")).expect("mkdir");

        fs::write(
            root.join(".gitignore"),
            "# comment\n*.draft.md\n!keep.draft.md\n/secret/\ndocs/private/*.md\ntemp_dir/\n",
        )
        .expect("root gitignore");
        fs::write(root.join("notes/.gitignore"), "local-*.txt\n").expect("nested gitignore");

        let root_stack = IgnoreStack::for_root(&root);
        assert!(root_stack.is_gitignored(&root.join("a.draft.md"), false));
        assert!(root_stack.is_gitignored(&root.join("notes/b.draft.md"), false));
        assert!(!root_stack.is_gitignored(&root.join("keep.draft.md"), false));
        assert!(root_stack.is_gitignored(&root.join("secret"), true));
        assert!(!root_stack.is_gitignored(&root.join("notes/secret"), true));
        assert!(root_stack.is_gitignored(&root.join("docs/private/plan.md"), false));
        assert!(root_stack.is_gitignored(&root.join("temp_dir"), true));
        assert!(!root_stack.is_gitignored(&root.join("temp_dir"), false));

        let notes_stack = root_stack.enter_dir(&root.join("notes"));
        assert!(notes_stack.is_gitignored(&root.join("notes/local-1.txt"), false));
        assert!(!root_stack.is_gitignored(&root.join("local-1.txt"), false));

        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn preserves_escaped_hash_and_bang_gitignore_patterns() {
        let root = temp_workspace("escaped");
        fs::write(root.join(".gitignore"), "\\#notes.md\n\\!important.md\n").expect("gi");
        let stack = IgnoreStack::for_root(&root);
        assert!(stack.is_gitignored(&root.join("#notes.md"), false));
        assert!(!stack.is_gitignored(&root.join("notes.md"), false));
        assert!(stack.is_gitignored(&root.join("!important.md"), false));
        assert!(!stack.is_gitignored(&root.join("important.md"), false));
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn strips_utf8_bom_before_parsing_first_gitignore_rule() {
        let root = temp_workspace("bom-gitignore");
        fs::write(root.join(".gitignore"), "\u{FEFF}secret.md\nother.md\n").expect("gi");
        let stack = IgnoreStack::for_root(&root);
        assert!(stack.is_gitignored(&root.join("secret.md"), false));
        assert!(stack.is_gitignored(&root.join("other.md"), false));
        assert!(!stack.is_gitignored(&root.join("public.md"), false));
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn handles_trailing_space_backslash_parity_and_bracket_classes() {
        assert_eq!(trim_unescaped_trailing_spaces("foo   "), "foo");
        assert_eq!(trim_unescaped_trailing_spaces(r"foo\ "), r"foo\ ");
        assert_eq!(trim_unescaped_trailing_spaces(r"foo\   "), r"foo\ ");
        assert_eq!(trim_unescaped_trailing_spaces(r"foo\\ "), r"foo\\");
        assert_eq!(trim_unescaped_trailing_spaces(r"foo\\\ "), r"foo\\\ ");

        let root = temp_workspace("bracket-gitignore");
        fs::write(
            root.join(".gitignore"),
            "[]a].txt\n[!]].log\n[!-a].md\n",
        )
        .expect("gi");
        let stack = IgnoreStack::for_root(&root);
        assert!(stack.is_gitignored(&root.join("].txt"), false));
        assert!(stack.is_gitignored(&root.join("a.txt"), false));
        assert!(!stack.is_gitignored(&root.join("b.txt"), false));
        assert!(stack.is_gitignored(&root.join("x.log"), false));
        assert!(!stack.is_gitignored(&root.join("].log"), false));
        assert!(stack.is_gitignored(&root.join("b.md"), false));
        assert!(!stack.is_gitignored(&root.join("-.md"), false));
        assert!(!stack.is_gitignored(&root.join("a.md"), false));
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn round13_escapes_rust_regex_set_operators_inside_gitignore_brackets() {
        let root = temp_workspace("bracket-setops");
        fs::write(
            root.join(".gitignore"),
            "[a&&b].md\n[a~~b].md\n[a--].md\n[a-c].txt\n",
        )
        .expect("gi");
        let stack = IgnoreStack::for_root(&root);
        // `&&`, `~~`, and trailing/double `--` are literal characters in glob classes, not Rust regex set ops
        assert!(stack.is_gitignored(&root.join("a.md"), false));
        assert!(stack.is_gitignored(&root.join("&.md"), false));
        assert!(stack.is_gitignored(&root.join("~.md"), false));
        assert!(stack.is_gitignored(&root.join("-.md"), false));
        assert!(!stack.is_gitignored(&root.join("z.md"), false));
        // Valid character range `[a-c]` still works
        assert!(stack.is_gitignored(&root.join("b.txt"), false));
        assert!(!stack.is_gitignored(&root.join("d.txt"), false));
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn bracket_double_dash_and_post_range_dash_do_not_form_bogus_ranges() {
        let root = temp_workspace("bracket-double-dash");
        fs::write(
            root.join(".gitignore"),
            "[a--b].md\n[--b].txt\n[a-z-0].log\n[a-c-z].ini\n[0-9-a].cfg\n",
        )
        .expect("gi");
        let stack = IgnoreStack::for_root(&root);

        // `[a--b].md` must only match `a`, `-`, `b` (never ASCII range `'-'..='b'`)
        assert!(stack.is_gitignored(&root.join("a.md"), false));
        assert!(stack.is_gitignored(&root.join("-.md"), false));
        assert!(stack.is_gitignored(&root.join("b.md"), false));
        assert!(!stack.is_gitignored(&root.join("0.md"), false));
        assert!(!stack.is_gitignored(&root.join("5.md"), false));
        assert!(!stack.is_gitignored(&root.join("M.md"), false));
        assert!(!stack.is_gitignored(&root.join("_.md"), false));

        // `[--b].txt` must only match `-` and `b`
        assert!(stack.is_gitignored(&root.join("-.txt"), false));
        assert!(stack.is_gitignored(&root.join("b.txt"), false));
        assert!(!stack.is_gitignored(&root.join("0.txt"), false));
        assert!(!stack.is_gitignored(&root.join("M.txt"), false));
        assert!(!stack.is_gitignored(&root.join("_.txt"), false));

        // `[a-z-0].log` matches `a..=z`, literal `-`, and `0` (not `5` or `_`)
        assert!(stack.is_gitignored(&root.join("a.log"), false));
        assert!(stack.is_gitignored(&root.join("m.log"), false));
        assert!(stack.is_gitignored(&root.join("z.log"), false));
        assert!(stack.is_gitignored(&root.join("-.log"), false));
        assert!(stack.is_gitignored(&root.join("0.log"), false));
        assert!(!stack.is_gitignored(&root.join("5.log"), false));
        assert!(!stack.is_gitignored(&root.join("_.log"), false));

        // `[a-c-z].ini` matches `a..=c`, literal `-`, and `z` (not `d`..`y`!)
        assert!(stack.is_gitignored(&root.join("a.ini"), false));
        assert!(stack.is_gitignored(&root.join("b.ini"), false));
        assert!(stack.is_gitignored(&root.join("c.ini"), false));
        assert!(stack.is_gitignored(&root.join("-.ini"), false));
        assert!(stack.is_gitignored(&root.join("z.ini"), false));
        assert!(!stack.is_gitignored(&root.join("d.ini"), false));
        assert!(!stack.is_gitignored(&root.join("m.ini"), false));

        // `[0-9-a].cfg` matches `0..=9`, literal `-`, and `a` (not `=` or `m`)
        assert!(stack.is_gitignored(&root.join("0.cfg"), false));
        assert!(stack.is_gitignored(&root.join("5.cfg"), false));
        assert!(stack.is_gitignored(&root.join("9.cfg"), false));
        assert!(stack.is_gitignored(&root.join("-.cfg"), false));
        assert!(stack.is_gitignored(&root.join("a.cfg"), false));
        assert!(!stack.is_gitignored(&root.join("=.cfg"), false));
        assert!(!stack.is_gitignored(&root.join("m.cfg"), false));

        fs::remove_dir_all(root).expect("cleanup");
    }
}
