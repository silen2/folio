<script setup lang="ts">
import { computed } from "vue";
import { useData, withBase } from "vitepress";
import { resolveDocLang, routePrefixFor, type DocLang } from "../i18n";
import { FOLIO_VERSION_TAG } from "../version";
import ThemeWidthPreview from "./ThemeWidthPreview.vue";

interface FormatCard {
  id: "md" | "json" | "csv" | "txt";
  ext: string;
  name: string;
  desc: string;
  chips: string[];
  href: string;
}

interface BentoItem {
  span: "is-span-7" | "is-span-6" | "is-span-5";
  icon: "pen" | "search" | "split" | "code" | "export" | "shield";
  tone: "is-blue" | "is-indigo" | "is-teal" | "is-amber" | "is-violet" | "is-emerald";
  title: string;
  desc: string;
  href: string;
  linkLabel: string;
  kbds?: string[];
  codeChip?: string;
  chips: string[];
}

interface HomeCopy {
  releaseNotice: string;
  titleLine1: string;
  titleLine2: string;
  subtitleBefore: string;
  subtitleStrong: string;
  subtitleAfter: string;
  ctaRead: string;
  ctaDownload: string;
  ctaShortcuts: string;
  formatsEyebrow: string;
  formatsTitle: string;
  formatsDesc: string;
  formats: FormatCard[];
  bentoEyebrow: string;
  bentoTitle: string;
  bentoDesc: string;
  bento: BentoItem[];
  ctaBottomTitle: string;
  ctaBottomDesc: string;
  ctaBottomDownload: string;
  ctaBottomFaq: string;
}

const COPY: Record<DocLang, HomeCopy> = {
  zh: {
    releaseNotice: "统一命令面板 (Ctrl+Shift+P)、原生 YAML/TOML/XML、KV 原地编辑与配置 Diff、轻量合并、CSV SVG 图表与文档模板现已上线",
    titleLine1: "本地文档阅读与编辑，",
    titleLine2: "本该如此轻盈而趁手",
    subtitleBefore: "Folio 是基于 Tauri v2 与 React 打造的原生桌面工具，专注本地 ",
    subtitleStrong: "Markdown、JSON、CSV / Excel 与纯文本",
    subtitleAfter: "——极速打开、精致排版、零云端上传。",
    ctaRead: "阅读操作手册",
    ctaDownload: `下载 Windows ${FOLIO_VERSION_TAG}`,
    ctaShortcuts: "快捷键大全",
    formatsEyebrow: "FORMATS",
    formatsTitle: "四大本地格式，一套流畅体验",
    formatsDesc: "无需在多个臃肿软件之间来回切换，点击卡片直达对应格式的深度使用指南。",
    formats: [
      {
        id: "md",
        ext: ".md",
        name: "Markdown",
        desc: "CodeMirror 6 源码与三模式视图，支持块级精准同步、/ 斜杠命令、选区浮窗、打字机模式、Mermaid/KaTeX 与 Wiki 双链体检。",
        chips: ["/ 斜杠 & 浮窗", "Wiki 双链 & 体检", "微信/飞书富文本"],
        href: "/formats/markdown",
      },
      {
        id: "json",
        ext: ".json / .jsonc / .jsonl",
        name: "JSON",
        desc: "源码 / 树形 / 表格三视图与实时 Schema 补全校验，内置 JSON ⇄ YAML / Query 互转、大文件 Worker、代码生成与 Godot 联动。",
        chips: ["YAML & Query 互转", "三视图 & JSONPath", "Java & Godot 工具"],
        href: "/formats/json",
      },
      {
        id: "csv",
        ext: ".csv / .tsv / .xlsx",
        name: "CSV & Excel",
        desc: "AG Grid 高速表格与原生多 Sheet .xlsx 增删改查、原始公式查看与跨表 Diff，内置 8 色彩虹文本视图、分组聚合 SVG 图表、SQL 导出与 Godot QA。",
        chips: ["SVG 图表 & 分组", "Excel 公式 & 跨表 Diff", "SQL & Godot QA"],
        href: "/formats/csv",
      },
      {
        id: "txt",
        ext: ".txt / .log / .yaml / .toml / .xml / .ini / .env / .sql",
        name: "文本与配置",
        desc: "CodeMirror 6 原生高亮与 YAML/TOML/XML 校验格式化、Notepad++ 行工具/书签、日志分析（堆栈折叠 + Tail -f）及 KV 原地编辑与配置 Diff。",
        chips: ["YAML/TOML/XML", "KV 编辑 & 配置 Diff", "日志 & Tail -f"],
        href: "/formats/plaintext",
      },
    ],
    bentoEyebrow: "CAPABILITIES",
    bentoTitle: "把高频细节打磨到顺手无感",
    bentoDesc: "从知识双链、多格式 Diff 到本地历史快照与后台静默更新，每一项能力都在操作手册中有清晰示例。",
    bento: [
      {
        span: "is-span-7",
        icon: "pen",
        tone: "is-blue",
        title: "Markdown 深度写作、双链知识与文档体检",
        desc: "内置 CodeMirror 6 源码编辑、Mermaid / KaTeX、Wiki 双链补全与反链面板、一键生成/更新 TOC、死链与孤立图片体检，以及公众号/飞书/技术文档三档富文本一键复制。",
        href: "/formats/markdown",
        linkLabel: "查看指南 →",
        kbds: ["Ctrl+V"],
        chips: ["Wiki 双链 & 反链", "文档健康体检", "可视化表格编辑"],
      },
      {
        span: "is-span-5",
        icon: "search",
        tone: "is-indigo",
        title: "三层键盘流极速检索与本地历史",
        desc: "中文拼音模糊直达文件、阅读模式正文高亮替换、双栏上下文全项目搜索，配合自动本地历史快照与一键回滚，随时安心编辑。",
        href: "/guide/search-navigation",
        linkLabel: "检索技巧 →",
        kbds: ["Ctrl+P", "Ctrl+F", "Ctrl+Shift+F"],
        chips: ["本地历史快照"],
      },
      {
        span: "is-span-5",
        icon: "split",
        tone: "is-teal",
        title: "热重载、分页对比与结构化 Diff",
        desc: "外部修改自动无感刷新并保护未保存草稿；支持行级文本 Diff 与块级合并、JSON 结构化语义 Diff 与字段合并、CSV 单元格级 Diff、配置键 Diff、标签页拖拽合并/拆分与 Zen 专注模式。",
        href: "/guide/workspace-tabs",
        linkLabel: "工作区指南 →",
        kbds: ["Ctrl+\\", "F11"],
        chips: ["四格式语义 Diff", "轻量化合并"],
      },
      {
        span: "is-span-7",
        icon: "code",
        tone: "is-amber",
        title: "开发者级 JSON / CSV / Excel 双栖工作台",
        desc: "JSON 支持 JSONC/JSONL、Schema 校验补全、Java/TS/GDScript 逆向代码生成与 Godot 对话翻译联动；CSV 原生支持多 Sheet .xlsx、SQL 导出、向下填充与翻译 QA。",
        href: "/formats/json",
        linkLabel: "体验 JSONPath →",
        codeChip: "$.items[*].title",
        chips: ["原生 .xlsx 读写", "Java & Godot 增强"],
      },
      {
        span: "is-span-6",
        icon: "export",
        tone: "is-violet",
        title: "优雅分享导出与个性化外观",
        desc: "支持打印/导出 PDF、离线独立 HTML 与多平台富文本复制；提供纯净白 / 暖纸白 / 深邃暗三套主题、多编码切换、正文独立缩放（Ctrl+滚轮）与窗口置顶。",
        href: "/guide/export-appearance",
        linkLabel: "外观与导出 →",
        chips: ["多平台富文本", "7 种文件编码"],
      },
      {
        span: "is-span-6",
        icon: "shield",
        tone: "is-emerald",
        title: "静默自动更新与 100% 本地隐私",
        desc: "所有文件读写均严格限制在本地工作区沙箱内，零上传零遥测；支持单实例防多开、后台静默升级、自定义更新代理与更新后新特性提示。",
        href: "/guide/updates-proxy",
        linkLabel: "更新与代理 →",
        chips: ["签名校验", "代理支持", "文件关联"],
      },
    ],
    ctaBottomTitle: "准备好开启轻盈的本地阅读与编辑体验了吗？",
    ctaBottomDesc: "开源免费、自动关联常用文档格式，或直接查阅交互式快捷键大全快速上手。",
    ctaBottomDownload: `下载最新版 ${FOLIO_VERSION_TAG}`,
    ctaBottomFaq: "查看常见问题 FAQ",
  },

  en: {
    releaseNotice: "Unified Command Palette (Ctrl+Shift+P), native YAML/TOML/XML, KV inline edit & Config Diff, Diff Merge, CSV SVG Charts & Templates are live",
    titleLine1: "Local reading & editing,",
    titleLine2: "effortlessly light and refined",
    subtitleBefore: "Built with Tauri v2 and React, Folio is a native desktop sanctuary for local ",
    subtitleStrong: "Markdown, JSON, CSV / Excel, and plain text",
    subtitleAfter: " — instant launch, crisp typography, 100% private.",
    ctaRead: "Read the Manual",
    ctaDownload: `Download Windows ${FOLIO_VERSION_TAG}`,
    ctaShortcuts: "Shortcuts",
    formatsEyebrow: "FORMATS",
    formatsTitle: "Four local formats, one cohesive flow",
    formatsDesc: "Skip juggling heavy apps. Open any card below to master its complete toolkit.",
    formats: [
      {
        id: "md",
        ext: ".md",
        name: "Markdown",
        desc: "CodeMirror 6 source plus Preview & Split views with block-level scroll sync, / Slash Commands, Bubble Menu, Typewriter mode, Mermaid/KaTeX & WikiLinks.",
        chips: ["/ Slash & Bubble", "WikiLinks & Audit", "Rich-Text Presets"],
        href: "/formats/markdown",
      },
      {
        id: "json",
        ext: ".json / .jsonc / .jsonl",
        name: "JSON",
        desc: "Code, Tree & Table views with JSON Schema completion, JSON ⇄ YAML / Query converters, large-file Worker parsing, codegen & Godot mapping.",
        chips: ["YAML & Query Convert", "3 Views & JSONPath", "Java & Godot"],
        href: "/formats/json",
      },
      {
        id: "csv",
        ext: ".csv / .tsv / .xlsx",
        name: "CSV & Excel",
        desc: "AG Grid speed with multi-sheet .xlsx CRUD, formula inspection & cross-sheet Diff, 8-color Rainbow CSV, Group By SVG charts, SQL export & Godot QA.",
        chips: ["SVG Charts & Group By", "Formula & Sheet Diff", "SQL & Godot QA"],
        href: "/formats/csv",
      },
      {
        id: "txt",
        ext: ".txt / .log / .yaml / .toml / .xml / .ini / .env / .sql",
        name: "Text & Configs",
        desc: "CodeMirror 6 highlighting with YAML/TOML/XML validation & formatting, Notepad++ line tools, Log Filter (Tail -f), plus KV inline edit & Config Diff.",
        chips: ["YAML/TOML/XML", "KV Edit & Config Diff", "Log & Tail -f"],
        href: "/formats/plaintext",
      },
    ],
    bentoEyebrow: "CAPABILITIES",
    bentoTitle: "Every daily detail, crafted to stay out of your way",
    bentoDesc: "From WikiLinks and semantic diffs to local history snapshots and silent updates — all documented with live demos.",
    bento: [
      {
        span: "is-span-7",
        icon: "pen",
        tone: "is-blue",
        title: "Deep Markdown Writing, WikiLinks & Health Audit",
        desc: "CodeMirror 6 editing, Mermaid & KaTeX, [[WikiLink]] autocomplete & Backlinks, 1-click TOC generation, broken-link & orphan-image audit, plus Tech / WeChat / Feishu rich-text copy presets.",
        href: "/formats/markdown",
        linkLabel: "Explore Markdown →",
        kbds: ["Ctrl+V"],
        chips: ["WikiLinks & Backlinks", "Health Audit", "Table Toolbar"],
      },
      {
        span: "is-span-5",
        icon: "search",
        tone: "is-indigo",
        title: "Three-Tier Keyboard Search & Local History",
        desc: "Fuzzy & Pinyin file switcher, reading-mode highlights & regex replace, dual-pane workspace search, plus automatic Local History snapshots with 1-click restore.",
        href: "/guide/search-navigation",
        linkLabel: "Search Guide →",
        kbds: ["Ctrl+P", "Ctrl+F", "Ctrl+Shift+F"],
        chips: ["Local History"],
      },
      {
        span: "is-span-5",
        icon: "split",
        tone: "is-teal",
        title: "Hot Reload, Split Compare & 4-Format Semantic Diff",
        desc: "Automatic external-edit reload with unsaved-draft protection, line diff, semantic JSON diff, cell-level CSV diff, Config Key-Value diff with 1-click Diff Merge, pinned drag-to-reorder tabs, and F11 Zen Mode.",
        href: "/guide/workspace-tabs",
        linkLabel: "Workspace Guide →",
        kbds: ["Ctrl+\\", "F11"],
        chips: ["4-Format Semantic Diff", "Diff Merge"],
      },
      {
        span: "is-span-7",
        icon: "code",
        tone: "is-amber",
        title: "Developer-Grade JSON, CSV & Excel Workbench",
        desc: "JSONC/JSONL, JSON Schema completion & diagnostics, Java/TS/GDScript codegen, and Godot localization mapping — paired with native multi-sheet .xlsx, SQL export, and L10n QA.",
        href: "/formats/json",
        linkLabel: "Try JSONPath →",
        codeChip: "$.items[*].title",
        chips: ["Native .xlsx", "Java & Godot Toolkit"],
      },
      {
        span: "is-span-6",
        icon: "export",
        tone: "is-violet",
        title: "Polished Exports, Multi-Encoding & Themes",
        desc: "Export clean PDFs, offline standalone HTML, or rich text. Switch seamlessly between 7 text encodings, 3 curated themes, body-only zoom (Ctrl+Wheel), and window pinning.",
        href: "/guide/export-appearance",
        linkLabel: "Export & Themes →",
        chips: ["Rich-Text Presets", "7 File Encodings"],
      },
      {
        span: "is-span-6",
        icon: "shield",
        tone: "is-emerald",
        title: "Silent Auto-Updates & 100% Local Privacy",
        desc: "All reads and writes stay jailed inside your local workspace with zero telemetry. Includes single-instance launch, quiet updates, proxy support, and What's New release cards.",
        href: "/guide/updates-proxy",
        linkLabel: "Updates & Proxy →",
        chips: ["Signed Releases", "Proxy Support", "File Associations"],
      },
    ],
    ctaBottomTitle: "Ready for a calmer local document workflow?",
    ctaBottomDesc: "Free, open-source, auto-associated with your local formats — or browse the interactive shortcut explorer.",
    ctaBottomDownload: `Download Latest ${FOLIO_VERSION_TAG}`,
    ctaBottomFaq: "Read FAQ",
  },

  ja: {
    releaseNotice: "統合コマンドパレット (Ctrl+Shift+P)・YAML/TOML/XML ネイティブ対応・KV 直接編集＆設定 Diff・軽量マージ・SVG チャート・テンプレート搭載",
    titleLine1: "ローカル文書の閲覧と編集を、",
    titleLine2: "もっと軽やかに、心地よく",
    subtitleBefore: "Tauri v2 + React 製ネイティブデスクトップアプリ。ローカルの ",
    subtitleStrong: "Markdown・JSON・CSV / Excel・プレーンテキスト",
    subtitleAfter: " に特化——高速起動、洗練された組版、完全ローカル動作。",
    ctaRead: "操作マニュアルを読む",
    ctaDownload: `Windows ${FOLIO_VERSION_TAG} を入手`,
    ctaShortcuts: "ショートカット",
    formatsEyebrow: "FORMATS",
    formatsTitle: "4 つのローカル形式を、ひとつの体験で",
    formatsDesc: "重いアプリを行き来する必要はありません。各カードから詳しい操作ガイドをご覧いただけます。",
    formats: [
      {
        id: "md",
        ext: ".md",
        name: "Markdown",
        desc: "CodeMirror 6 ソース＋3 モード表示。ブロック同期スクロール・/ スラッシュコマンド・選択書式バー・タイプライター・Wiki リンク対応。",
        chips: ["/ スラッシュ & 書式バー", "Wiki リンク & 監査", "リッチテキスト出力"],
        href: "/formats/markdown",
      },
      {
        id: "json",
        ext: ".json / .jsonc / .jsonl",
        name: "JSON",
        desc: "コード・ツリー・テーブルの 3 ビュー＋Schema 補完。JSON ⇄ YAML / Query 変換・大型ファイル Worker・コード生成・Godot 連携を搭載。",
        chips: ["YAML & Query 変換", "3 ビュー & JSONPath", "Java & Godot"],
        href: "/formats/json",
      },
      {
        id: "csv",
        ext: ".csv / .tsv / .xlsx",
        name: "CSV & Excel",
        desc: "AG Grid 高速編集と複数シート .xlsx 数式表示＆シート間 Diff、グループ集計 SVG チャート、8 色レインボー列、SQL 書き出し・Godot QA 内蔵。",
        chips: ["SVG チャート & 集計", "数式表示 & シート Diff", "SQL & Godot QA"],
        href: "/formats/csv",
      },
      {
        id: "txt",
        ext: ".txt / .log / .yaml / .toml / .xml / .ini / .env / .sql",
        name: "テキスト＆設定",
        desc: "CodeMirror 6 構文ハイライトと YAML/TOML/XML 検証整形、Notepad++ 行処理＆ブックマーク、ログ分析（Tail -f）、KV インライン編集＆設定 Diff。",
        chips: ["YAML/TOML/XML", "KV 編集 & 設定 Diff", "ログ & Tail -f"],
        href: "/formats/plaintext",
      },
    ],
    bentoEyebrow: "CAPABILITIES",
    bentoTitle: "毎日の細部まで、迷わず使える設計に",
    bentoDesc: "双方向リンク・構造化 Diff からローカル履歴スナップショット・自動更新まで、全機能を実例付きで解説。",
    bento: [
      {
        span: "is-span-7",
        icon: "pen",
        tone: "is-blue",
        title: "Markdown 執筆・Wiki リンク・ドキュメント監査",
        desc: "CodeMirror 6 編集、Mermaid / KaTeX、[[Wiki リンク]] 補完＆バックリンク、ワンクリック TOC 生成、リンク切れ・孤立画像チェック、用途別リッチテキストコピーを搭載。",
        href: "/formats/markdown",
        linkLabel: "Markdown ガイド →",
        kbds: ["Ctrl+V"],
        chips: ["Wiki リンク", "健全性チェック", "表フローティング操作"],
      },
      {
        span: "is-span-5",
        icon: "search",
        tone: "is-indigo",
        title: "3 段階キーボード検索とローカル履歴",
        desc: "あいまいファイル切替、閲覧モード本文ハイライト＆正規表現置換、ワークスペース横断検索に加え、自動ローカル履歴スナップショットからワンクリック復元できます。",
        href: "/guide/search-navigation",
        linkLabel: "検索ガイド →",
        kbds: ["Ctrl+P", "Ctrl+F", "Ctrl+Shift+F"],
        chips: ["ローカル履歴"],
      },
      {
        span: "is-span-5",
        icon: "split",
        tone: "is-teal",
        title: "自動リロード・並べて比較・構造化 Diff",
        desc: "外部変更の自動リロードと未保存保護、行 Diff＆ブロックマージ・JSON 意味 Diff＆フィールドマージ・CSV セル Diff・設定キー Diff、タブドラッグ分割＆ピン留め、F11 集中モードに対応。",
        href: "/guide/workspace-tabs",
        linkLabel: "ワークスペース →",
        kbds: ["Ctrl+\\", "F11"],
        chips: ["4 形式 Diff", "軽量マージ"],
      },
      {
        span: "is-span-7",
        icon: "code",
        tone: "is-amber",
        title: "開発者向け JSON / CSV / Excel 統合ワークベンチ",
        desc: "JSONC/JSONL・Schema 補完・Java/TS/GDScript 逆生成・Godot 会話 CSV 連動と、複数シート .xlsx・SQL 生成・Ctrl+D 一括入力・5 万行超 Worker 処理を統合。",
        href: "/formats/json",
        linkLabel: "JSONPath を試す →",
        codeChip: "$.items[*].title",
        chips: ["ネイティブ .xlsx", "Java & Godot 強化"],
      },
      {
        span: "is-span-6",
        icon: "export",
        tone: "is-violet",
        title: "多彩な書き出し・文字コード・洗練テーマ",
        desc: "PDF 印刷・単体 HTML・リッチテキストコピーに対応。UTF-8 / Shift-JIS / GB18030 など 7 種の文字コード切替、3 テーマ、Ctrl+ホイール拡大縮小を備えます。",
        href: "/guide/export-appearance",
        linkLabel: "書き出し・外観 →",
        chips: ["リッチテキスト出力", "7 種文字コード"],
      },
      {
        span: "is-span-6",
        icon: "shield",
        tone: "is-emerald",
        title: "サイレント自動更新と完全ローカル設計",
        desc: "すべての読み書きはローカルワークスペース内に限定され、クラウド送信やテレメトリは一切なし。単一インスタンス起動・署名検証更新・プロキシ設定に対応。",
        href: "/guide/updates-proxy",
        linkLabel: "更新・プロキシ →",
        chips: ["署名検証", "プロキシ対応", "ファイル関連付け"],
      },
    ],
    ctaBottomTitle: "軽快なローカル読書・編集ワークフローを始めましょう",
    ctaBottomDesc: "オープンソース・主要形式の自動関連付け対応。インタラクティブショートカット一覧もすぐ確認できます。",
    ctaBottomDownload: `最新版 ${FOLIO_VERSION_TAG} をダウンロード`,
    ctaBottomFaq: "よくある質問 (FAQ)",
  },

  ko: {
    releaseNotice: "통합 명령 팔레트(Ctrl+Shift+P), 네이티브 YAML/TOML/XML, KV 인라인 편집 & 설정 Diff, Diff 병합, CSV SVG 차트 및 문서 템플릿 출시",
    titleLine1: "로컬 문서 읽기와 편집,",
    titleLine2: "본래 이토록 가볍고 쾌적하게",
    subtitleBefore: "Tauri v2와 React로 제작된 네이티브 데스크톱 도구. 로컬 ",
    subtitleStrong: "Markdown, JSON, CSV / Excel, 일반 텍스트",
    subtitleAfter: "에 집중 — 즉각 실행, 정교한 타이포그래피, 100% 로컬 프라이버시.",
    ctaRead: "사용 설명서 보기",
    ctaDownload: `Windows ${FOLIO_VERSION_TAG} 다운로드`,
    ctaShortcuts: "단축키 사전",
    formatsEyebrow: "FORMATS",
    formatsTitle: "4가지 로컬 문서 형식, 하나의 매끄러운 흐름",
    formatsDesc: "무거운 앱을 여러 개 오갈 필요 없습니다. 카드를 눌러 각 형식의 전체 기능을 확인하세요.",
    formats: [
      {
        id: "md",
        ext: ".md",
        name: "Markdown",
        desc: "CodeMirror 6 소스 및 3가지 보기. 블록 동기 스크롤, / 슬래시 명령, 선택 플로팅 바, 타자기 모드, Mermaid/KaTeX 및 위키링크 지원.",
        chips: ["/ 슬래시 & 버블 메뉴", "위키링크 & 점검", "리치 텍스트 프리셋"],
        href: "/formats/markdown",
      },
      {
        id: "json",
        ext: ".json / .jsonc / .jsonl",
        name: "JSON",
        desc: "코드·트리·테이블 3뷰와 Schema 완성. JSON ⇄ YAML / Query 변환, 대용량 Worker 파싱, 코드 생성 및 Godot 대사 연동을 제공합니다.",
        chips: ["YAML & Query 변환", "3뷰 & JSONPath", "Java & Godot"],
        href: "/formats/json",
      },
      {
        id: "csv",
        ext: ".csv / .tsv / .xlsx",
        name: "CSV & Excel",
        desc: "고속 AG Grid와 다중 시트 .xlsx 수식 보기 및 시트 간 Diff, 그룹 집계 SVG 차트, 8색 레인보우 텍스트, SQL 내보내기 및 Godot QA.",
        chips: ["SVG 차트 & 그룹 집계", "수식 & 시트 Diff", "SQL & Godot QA"],
        href: "/formats/csv",
      },
      {
        id: "txt",
        ext: ".txt / .log / .yaml / .toml / .xml / .ini / .env / .sql",
        name: "텍스트 & 설정",
        desc: "CodeMirror 6 구문 강조와 YAML/TOML/XML 검증·포맷, Notepad++ 줄 도구·북마크, 로그 분석(Tail -f), KV 인라인 편집 및 설정 Diff.",
        chips: ["YAML/TOML/XML", "KV 편집 & 설정 Diff", "로그 & Tail -f"],
        href: "/formats/plaintext",
      },
    ],
    bentoEyebrow: "CAPABILITIES",
    bentoTitle: "매일 쓰는 디테일까지 자연스럽게 다듬었습니다",
    bentoDesc: "위키링크와 구조화 Diff부터 로컬 히스토리 스냅샷, 자동 업데이트까지 모든 기능을 예제와 함께 정리했습니다.",
    bento: [
      {
        span: "is-span-7",
        icon: "pen",
        tone: "is-blue",
        title: "Markdown 작성, 위키링크 & 문서 상태 점검",
        desc: "CodeMirror 6 편집, Mermaid·KaTeX, [[위키링크]] 자동 완성 및 백링크, 원클릭 TOC 생성, 깨진 링크·고아 이미지 점검, 플랫폼별 리치 텍스트 복사를 지원합니다.",
        href: "/formats/markdown",
        linkLabel: "Markdown 가이드 →",
        kbds: ["Ctrl+V"],
        chips: ["위키링크 & 백링크", "문서 점검", "시각적 표 편집"],
      },
      {
        span: "is-span-5",
        icon: "search",
        tone: "is-indigo",
        title: "3단계 초고속 검색 & 로컬 히스토리",
        desc: "퍼지 파일 빠른 전환, 읽기 모드 본문 하이라이트 및 정규식 바꾸기, 전체 프로젝트 문맥 검색과 자동 로컬 히스토리 스냅샷 복원을 제공합니다.",
        href: "/guide/search-navigation",
        linkLabel: "검색 가이드 →",
        kbds: ["Ctrl+P", "Ctrl+F", "Ctrl+Shift+F"],
        chips: ["로컬 히스토리"],
      },
      {
        span: "is-span-5",
        icon: "split",
        tone: "is-teal",
        title: "핫 리로드, 나란히 비교 & 구조화 Diff",
        desc: "외부 변경 자동 새로고침과 초안 보호, 줄 Diff·블록 병합, JSON 의미 Diff·필드 병합, CSV 셀 Diff, 설정 키 Diff, 드래그 탭 분할·고정 및 F11 집중 모드를 지원합니다.",
        href: "/guide/workspace-tabs",
        linkLabel: "워크스페이스 →",
        kbds: ["Ctrl+\\", "F11"],
        chips: ["4형식 Diff", "경량 병합"],
      },
      {
        span: "is-span-7",
        icon: "code",
        tone: "is-amber",
        title: "개발자용 JSON / CSV / Excel 통합 워크벤치",
        desc: "JSONC/JSONL, Schema 자동 완성, Java/TS/GDScript 코드 생성, Godot 번역 연동과 다중 시트 .xlsx, SQL 내보내기, Ctrl+D 채우기, 대용량 Worker 모드를 갖췄습니다.",
        href: "/formats/json",
        linkLabel: "JSONPath 체험 →",
        codeChip: "$.items[*].title",
        chips: ["네이티브 .xlsx", "Java & Godot 특화"],
      },
      {
        span: "is-span-6",
        icon: "export",
        tone: "is-violet",
        title: "깔끔한 내보내기, 다중 인코딩 & 3가지 테마",
        desc: "PDF 인쇄, 오프라인 단독 HTML 저장, 서식 있는 텍스트 복사를 지원합니다. UTF-8·EUC-KR 등 7종 인코딩 전환, 3가지 테마, Ctrl+휠 확대를 제공합니다.",
        href: "/guide/export-appearance",
        linkLabel: "내보내기·테마 →",
        chips: ["서식 프리셋 복사", "7종 파일 인코딩"],
      },
      {
        span: "is-span-6",
        icon: "shield",
        tone: "is-emerald",
        title: "자동 무음 업데이트 & 100% 로컬 프라이버시",
        desc: "모든 파일 읽기와 쓰기는 로컬 워크스페이스 샌드박스 안에서만 처리되며 클라우드 전송이나 텔레메트리가 전혀 없습니다. 단일 인스턴스 실행과 서명 검증 업데이트를 지원합니다.",
        href: "/guide/updates-proxy",
        linkLabel: "업데이트·프록시 →",
        chips: ["서명 검증", "프록시 지원", "파일 연결"],
      },
    ],
    ctaBottomTitle: "가볍고 쾌적한 로컬 문서 환경을 시작해 보세요",
    ctaBottomDesc: "무료 오픈소스, 주요 형식 자동 연결 — 인터랙티브 단축키 사전도 바로 확인할 수 있습니다.",
    ctaBottomDownload: `최신 ${FOLIO_VERSION_TAG} 다운로드`,
    ctaBottomFaq: "자주 묻는 질문 (FAQ)",
  },
};

const { lang } = useData();
const docLang = computed(() => resolveDocLang(lang.value));
const copy = computed(() => COPY[docLang.value]);
const prefix = computed(() => routePrefixFor(docLang.value));

function linkTo(path: string): string {
  return withBase(`${prefix.value}${path}`);
}
</script>

<template>
  <div class="folio-home">
    <!-- Hero Section -->
    <section class="hl-hero">
      <div class="hl-bg-grid" aria-hidden="true" />
      <div class="hl-bg-glow" aria-hidden="true" />

      <div class="hl-container hl-hero-inner">
        <a :href="linkTo('/reference/changelog')" class="hl-release-pill">
          <span class="hl-pill-tag">{{ FOLIO_VERSION_TAG }}</span>
          <span>{{ copy.releaseNotice }}</span>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M5 12h14M13 5l7 7-7 7" />
          </svg>
        </a>

        <h1 class="hl-title">
          {{ copy.titleLine1 }}<br />
          <span class="hl-title-accent">{{ copy.titleLine2 }}</span>
        </h1>

        <p class="hl-subtitle">
          {{ copy.subtitleBefore }}<strong>{{ copy.subtitleStrong }}</strong>{{ copy.subtitleAfter }}
        </p>

        <div class="hl-actions">
          <a :href="linkTo('/guide/getting-started')" class="hl-btn is-primary">
            <span>{{ copy.ctaRead }}</span>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M5 12h14M13 5l7 7-7 7" />
            </svg>
          </a>
          <a
            href="https://github.com/silen2/folio/releases/latest"
            target="_blank"
            rel="noopener noreferrer"
            class="hl-btn is-secondary"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            <span>{{ copy.ctaDownload }}</span>
          </a>
          <a :href="linkTo('/reference/shortcuts')" class="hl-btn is-ghost">
            <span>{{ copy.ctaShortcuts }}</span>
            <kbd class="folio-kbd">Ctrl+/</kbd>
          </a>
        </div>

        <!-- Live Interactive Desktop App Preview -->
        <div class="hl-showcase-wrap">
          <ThemeWidthPreview showcase />
        </div>
      </div>
    </section>

    <!-- Four Formats Section -->
    <section class="hl-section">
      <div class="hl-container">
        <div class="hl-section-head">
          <span class="hl-eyebrow">{{ copy.formatsEyebrow }}</span>
          <h2>{{ copy.formatsTitle }}</h2>
          <p>{{ copy.formatsDesc }}</p>
        </div>

        <div class="hl-format-grid">
          <a
            v-for="fmt in copy.formats"
            :key="fmt.id"
            :href="linkTo(fmt.href)"
            :class="['hl-format-card', `is-${fmt.id}`]"
          >
            <div class="hl-format-top">
              <span :class="['hl-ext-badge', `is-${fmt.id}`]">{{ fmt.ext }}</span>
              <span class="hl-arrow" aria-hidden="true">→</span>
            </div>
            <h3>{{ fmt.name }}</h3>
            <p>{{ fmt.desc }}</p>
            <div class="hl-chip-row">
              <span v-for="chip in fmt.chips" :key="chip" class="hl-chip">{{ chip }}</span>
            </div>
          </a>
        </div>
      </div>
    </section>

    <!-- Asymmetric Bento Feature Showcase -->
    <section class="hl-section hl-section-tinted">
      <div class="hl-container">
        <div class="hl-section-head">
          <span class="hl-eyebrow">{{ copy.bentoEyebrow }}</span>
          <h2>{{ copy.bentoTitle }}</h2>
          <p>{{ copy.bentoDesc }}</p>
        </div>

        <div class="hl-bento-grid">
          <a
            v-for="card in copy.bento"
            :key="card.title"
            :href="linkTo(card.href)"
            :class="['hl-bento-card', card.span]"
          >
            <div :class="['hl-bento-icon', card.tone]">
              <svg v-if="card.icon === 'pen'" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
              <svg v-else-if="card.icon === 'search'" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <svg v-else-if="card.icon === 'split'" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <path d="M12 3v18" />
              </svg>
              <svg v-else-if="card.icon === 'code'" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="16 18 22 12 16 6" />
                <polyline points="8 6 2 12 8 18" />
              </svg>
              <svg v-else-if="card.icon === 'export'" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
              <svg v-else width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10" />
                <path d="m9 12 2 2 4-4" />
              </svg>
            </div>
            <div class="hl-bento-meta">
              <h3>{{ card.title }}</h3>
              <p>{{ card.desc }}</p>
            </div>
            <div class="hl-bento-footer">
              <div class="hl-chip-row">
                <kbd v-for="k in card.kbds" :key="k" class="folio-kbd">{{ k }}</kbd>
                <code v-if="card.codeChip" class="hl-inline-code">{{ card.codeChip }}</code>
                <span v-for="chip in card.chips" :key="chip" class="hl-chip">{{ chip }}</span>
              </div>
              <span class="hl-card-link">{{ card.linkLabel }}</span>
            </div>
          </a>
        </div>
      </div>
    </section>

    <!-- Bottom CTA Banner -->
    <section class="hl-section hl-cta-section">
      <div class="hl-container">
        <div class="hl-cta-box">
          <div class="hl-cta-left">
            <img :src="withBase('/logo.png')" alt="Folio" class="hl-cta-logo" />
            <div>
              <h2>{{ copy.ctaBottomTitle }}</h2>
              <p>{{ copy.ctaBottomDesc }}</p>
            </div>
          </div>
          <div class="hl-cta-actions">
            <a
              href="https://github.com/silen2/folio/releases/latest"
              target="_blank"
              rel="noopener noreferrer"
              class="hl-btn is-primary"
            >
              {{ copy.ctaBottomDownload }}
            </a>
            <a :href="linkTo('/reference/faq')" class="hl-btn is-secondary">
              {{ copy.ctaBottomFaq }}
            </a>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.folio-home {
  position: relative;
  overflow-x: clip;
}

.hl-container {
  max-width: 1160px;
  margin: 0 auto;
  padding: 0 24px;
}

.hl-hero {
  position: relative;
  padding: 68px 0 72px;
}

.hl-bg-grid {
  position: absolute;
  inset: 0;
  background-image: radial-gradient(var(--folio-dot-color) 1.2px, transparent 1.2px);
  background-size: 24px 24px;
  mask-image: radial-gradient(ellipse 80% 62% at 50% 24%, #000 20%, transparent 78%);
  -webkit-mask-image: radial-gradient(ellipse 80% 62% at 50% 24%, #000 20%, transparent 78%);
  pointer-events: none;
}

.hl-bg-glow {
  position: absolute;
  top: -120px;
  left: 50%;
  transform: translateX(-50%);
  width: min(960px, 100vw);
  height: 460px;
  background:
    radial-gradient(ellipse 56% 52% at 38% 36%, rgba(37, 99, 235, 0.16), transparent 72%),
    radial-gradient(ellipse 46% 48% at 68% 30%, rgba(99, 102, 241, 0.13), transparent 72%);
  filter: blur(28px);
  pointer-events: none;
}

.dark .hl-bg-glow {
  background:
    radial-gradient(ellipse 56% 52% at 38% 36%, rgba(59, 130, 246, 0.22), transparent 72%),
    radial-gradient(ellipse 46% 48% at 68% 30%, rgba(99, 102, 241, 0.18), transparent 72%);
}

.hl-hero-inner {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}

.hl-release-pill {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  padding: 5px 14px 5px 6px;
  border-radius: 999px;
  border: 1px solid var(--folio-border);
  background: var(--folio-glass);
  backdrop-filter: blur(12px);
  font-size: 12.5px;
  font-weight: 550;
  color: var(--vp-c-text-2);
  text-decoration: none;
  box-shadow: var(--folio-shadow-sm);
  transition:
    border-color 160ms ease,
    color 160ms ease,
    transform 180ms var(--folio-ease);
}

.hl-release-pill:hover {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-text-1);
  transform: translateY(-1px);
}

.hl-pill-tag {
  padding: 2px 9px;
  border-radius: 999px;
  background: var(--vp-c-brand-1);
  color: #ffffff;
  font-family: var(--vp-font-family-mono);
  font-size: 11px;
  font-weight: 700;
}

.hl-title {
  margin: 26px 0 0;
  font-size: clamp(2.15rem, 4.8vw, 3.55rem);
  font-weight: 800;
  line-height: 1.15;
  letter-spacing: -0.04em;
  color: var(--vp-c-text-1);
}

.hl-title-accent {
  background: linear-gradient(125deg, #1d4ed8 0%, #2563eb 48%, #6366f1 100%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

.dark .hl-title-accent {
  background: linear-gradient(125deg, #93c5fd 0%, #60a5fa 48%, #a5b4fc 100%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

.hl-subtitle {
  margin: 18px 0 0;
  max-width: 650px;
  font-size: 16.5px;
  line-height: 1.72;
  color: var(--vp-c-text-2);
}

.hl-subtitle strong {
  color: var(--vp-c-text-1);
  font-weight: 650;
}

.hl-actions {
  margin-top: 28px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 11px;
}

.hl-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 44px;
  padding: 0 20px;
  border-radius: 11px;
  font-size: 14px;
  font-weight: 650;
  text-decoration: none;
  transition:
    transform 170ms var(--folio-ease),
    box-shadow 170ms ease,
    background-color 160ms ease,
    border-color 160ms ease;
}

.hl-btn:hover {
  transform: translateY(-1px);
}

.hl-btn.is-primary {
  background: linear-gradient(180deg, #2b6cf6 0%, #1d4ed8 100%);
  color: #ffffff;
  box-shadow:
    0 10px 24px -6px rgba(37, 99, 235, 0.45),
    inset 0 1px 0 rgba(255, 255, 255, 0.25);
}

.hl-btn.is-primary:hover {
  box-shadow:
    0 14px 30px -6px rgba(37, 99, 235, 0.56),
    inset 0 1px 0 rgba(255, 255, 255, 0.3);
}

.hl-btn.is-secondary {
  border: 1px solid var(--folio-border-strong);
  background: var(--folio-surface);
  color: var(--vp-c-text-1);
  box-shadow: var(--folio-shadow-sm);
}

.hl-btn.is-secondary:hover {
  border-color: var(--vp-c-brand-1);
  background: var(--folio-surface-2);
}

.hl-btn.is-ghost {
  border: 1px solid transparent;
  background: var(--folio-surface-2);
  color: var(--vp-c-text-2);
}

.hl-btn.is-ghost:hover {
  color: var(--vp-c-text-1);
  border-color: var(--folio-border);
}

.hl-showcase-wrap {
  width: 100%;
  margin-top: 44px;
  text-align: left;
}

.hl-section {
  padding: 64px 0;
}

.hl-section-tinted {
  background: var(--vp-c-bg-alt);
  border-top: 1px solid var(--folio-border);
  border-bottom: 1px solid var(--folio-border);
}

.hl-section-head {
  text-align: center;
  max-width: 650px;
  margin: 0 auto 38px;
}

.hl-eyebrow {
  display: inline-block;
  font-family: var(--vp-font-family-mono);
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: var(--vp-c-brand-1);
  margin-bottom: 8px;
}

.hl-section-head h2 {
  margin: 0;
  font-size: clamp(1.55rem, 3vw, 2.15rem);
  font-weight: 750;
  letter-spacing: -0.03em;
  color: var(--vp-c-text-1);
  line-height: 1.25;
}

.hl-section-head p {
  margin: 10px 0 0;
  font-size: 15px;
  line-height: 1.65;
  color: var(--vp-c-text-2);
}

.hl-format-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
}

.hl-format-card {
  display: flex;
  flex-direction: column;
  padding: 20px;
  border-radius: 16px;
  border: 1px solid var(--folio-border);
  background: var(--folio-surface);
  text-decoration: none;
  box-shadow: var(--folio-shadow-sm);
  transition:
    transform 200ms var(--folio-ease),
    border-color 180ms ease,
    box-shadow 200ms ease;
}

.hl-format-card:hover {
  transform: translateY(-3px);
  box-shadow: var(--folio-shadow-md);
  border-color: var(--vp-c-brand-1);
}

.hl-format-card.is-json:hover {
  border-color: #d97706;
}

.hl-format-card.is-csv:hover {
  border-color: #059669;
}

.hl-format-card.is-txt:hover {
  border-color: #64748b;
}

.hl-format-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
}

.hl-ext-badge {
  font-family: var(--vp-font-family-mono);
  font-size: 12px;
  font-weight: 700;
  padding: 4px 10px;
  border-radius: 8px;
}

.hl-ext-badge.is-md {
  color: #1d4ed8;
  background: rgba(37, 99, 235, 0.1);
}

.hl-ext-badge.is-json {
  color: #b45309;
  background: rgba(217, 119, 6, 0.12);
}

.hl-ext-badge.is-csv {
  color: #047857;
  background: rgba(5, 150, 105, 0.12);
}

.hl-ext-badge.is-txt {
  color: #475569;
  background: rgba(100, 116, 139, 0.14);
}

.dark .hl-ext-badge.is-md {
  color: #93c5fd;
  background: rgba(59, 130, 246, 0.18);
}

.dark .hl-ext-badge.is-json {
  color: #fcd34d;
  background: rgba(245, 158, 11, 0.18);
}

.dark .hl-ext-badge.is-csv {
  color: #6ee7b7;
  background: rgba(16, 185, 129, 0.18);
}

.dark .hl-ext-badge.is-txt {
  color: #cbd5e1;
  background: rgba(148, 163, 184, 0.18);
}

.hl-arrow {
  color: var(--vp-c-text-3);
  transition: transform 180ms var(--folio-ease), color 160ms ease;
}

.hl-format-card:hover .hl-arrow {
  transform: translateX(3px);
  color: var(--vp-c-text-1);
}

.hl-format-card h3 {
  margin: 0 0 8px;
  font-size: 17px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--vp-c-text-1);
}

.hl-format-card p {
  margin: 0 0 16px;
  font-size: 13.5px;
  line-height: 1.62;
  color: var(--vp-c-text-2);
  flex: 1;
}

.hl-chip-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.hl-chip {
  font-size: 11.5px;
  font-weight: 550;
  padding: 2px 8px;
  border-radius: 6px;
  background: var(--folio-surface-2);
  border: 1px solid var(--folio-border);
  color: var(--vp-c-text-2);
}

.hl-bento-grid {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: 16px;
}

.hl-bento-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 18px;
  padding: 24px;
  border-radius: 18px;
  border: 1px solid var(--folio-border);
  background: var(--folio-surface);
  text-decoration: none;
  box-shadow: var(--folio-shadow-sm);
  transition:
    transform 200ms var(--folio-ease),
    border-color 180ms ease,
    box-shadow 200ms ease;
}

.hl-bento-card:hover {
  transform: translateY(-2px);
  border-color: color-mix(in srgb, var(--vp-c-brand-1) 50%, var(--folio-border));
  box-shadow: var(--folio-shadow-md);
}

.hl-bento-card.is-span-7 {
  grid-column: span 7;
}

.hl-bento-card.is-span-6 {
  grid-column: span 6;
}

.hl-bento-card.is-span-5 {
  grid-column: span 5;
}

.hl-bento-icon {
  width: 40px;
  height: 40px;
  border-radius: 11px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.hl-bento-icon.is-blue {
  color: #2563eb;
  background: rgba(37, 99, 235, 0.11);
}

.hl-bento-icon.is-indigo {
  color: #4f46e5;
  background: rgba(79, 70, 229, 0.11);
}

.hl-bento-icon.is-teal {
  color: #0d9488;
  background: rgba(13, 148, 136, 0.11);
}

.hl-bento-icon.is-amber {
  color: #d97706;
  background: rgba(217, 119, 6, 0.12);
}

.hl-bento-icon.is-violet {
  color: #7c3aed;
  background: rgba(124, 58, 237, 0.11);
}

.hl-bento-icon.is-emerald {
  color: #059669;
  background: rgba(5, 150, 105, 0.12);
}

.dark .hl-bento-icon.is-blue {
  color: #60a5fa;
  background: rgba(59, 130, 246, 0.18);
}

.dark .hl-bento-icon.is-indigo {
  color: #a5b4fc;
  background: rgba(99, 102, 241, 0.18);
}

.dark .hl-bento-icon.is-teal {
  color: #5eead4;
  background: rgba(20, 184, 166, 0.18);
}

.dark .hl-bento-icon.is-amber {
  color: #fcd34d;
  background: rgba(245, 158, 11, 0.18);
}

.dark .hl-bento-icon.is-violet {
  color: #c4b5fd;
  background: rgba(139, 92, 246, 0.18);
}

.dark .hl-bento-icon.is-emerald {
  color: #6ee7b7;
  background: rgba(16, 185, 129, 0.18);
}

.hl-bento-meta h3 {
  margin: 0 0 8px;
  font-size: 18px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--vp-c-text-1);
}

.hl-bento-meta p {
  margin: 0;
  font-size: 14px;
  line-height: 1.68;
  color: var(--vp-c-text-2);
}

.hl-bento-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 14px;
  border-top: 1px solid var(--folio-border);
}

.hl-inline-code {
  font-family: var(--vp-font-family-mono);
  font-size: 11.5px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 6px;
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
}

.hl-card-link {
  font-size: 12.5px;
  font-weight: 650;
  color: var(--vp-c-brand-1);
  transition: transform 160ms var(--folio-ease);
}

.hl-bento-card:hover .hl-card-link {
  transform: translateX(3px);
}

.hl-cta-section {
  padding: 56px 0 72px;
}

.hl-cta-box {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 30px 32px;
  border-radius: 20px;
  border: 1px solid color-mix(in srgb, var(--vp-c-brand-1) 24%, var(--folio-border));
  background:
    radial-gradient(ellipse 60% 100% at 0% 50%, rgba(37, 99, 235, 0.09), transparent 70%),
    var(--folio-surface);
  box-shadow: var(--folio-shadow-md);
}

.hl-cta-left {
  display: flex;
  align-items: center;
  gap: 18px;
}

.hl-cta-logo {
  width: 56px;
  height: 56px;
  border-radius: 14px;
  box-shadow: 0 10px 24px -6px rgba(37, 99, 235, 0.35);
  flex-shrink: 0;
}

.hl-cta-box h2 {
  margin: 0 0 4px;
  font-size: 20px;
  font-weight: 750;
  letter-spacing: -0.025em;
  color: var(--vp-c-text-1);
}

.hl-cta-box p {
  margin: 0;
  font-size: 14px;
  color: var(--vp-c-text-2);
}

.hl-cta-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

@media (max-width: 1024px) {
  .hl-format-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .hl-bento-card.is-span-7,
  .hl-bento-card.is-span-6,
  .hl-bento-card.is-span-5 {
    grid-column: span 6;
  }
}

@media (max-width: 720px) {
  .hl-hero {
    padding: 44px 0 48px;
  }

  .hl-format-grid {
    grid-template-columns: 1fr;
  }

  .hl-bento-card.is-span-7,
  .hl-bento-card.is-span-6,
  .hl-bento-card.is-span-5 {
    grid-column: span 12;
  }

  .hl-cta-box {
    padding: 24px 20px;
  }

  .hl-cta-left {
    flex-direction: column;
    align-items: flex-start;
  }
}
</style>
