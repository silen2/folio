<script setup lang="ts">
import { computed } from "vue";
import { useData, withBase } from "vitepress";
import { resolveDocLang, routePrefixFor, type DocLang } from "../i18n";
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
    releaseNotice: "中/英/日/韩四语本地化、状态栏磁吸缩放滑块与 Ctrl+滚轮现已上线",
    titleLine1: "本地文档阅读与编辑，",
    titleLine2: "本该如此轻盈而趁手",
    subtitleBefore: "Folio 是基于 Tauri v2 与 React 打造的原生桌面工具，专注本地 ",
    subtitleStrong: "Markdown、JSON、CSV 与纯文本",
    subtitleAfter: "——极速打开、精致排版、零云端上传。",
    ctaRead: "阅读操作手册",
    ctaDownload: "下载 Windows v0.7.1",
    ctaShortcuts: "快捷键大全",
    formatsEyebrow: "FORMATS",
    formatsTitle: "四大本地格式，一套流畅体验",
    formatsDesc: "无需在多个臃肿软件之间来回切换，点击卡片直达对应格式的深度使用指南。",
    formats: [
      {
        id: "md",
        ext: ".md",
        name: "Markdown",
        desc: "阅读 / 分栏 / 源码三模式与双向同步滚动，支持 Mermaid、KaTeX、任务复选框与截图存图。",
        chips: ["Mermaid & KaTeX", "截图自动存图", "全屏灯箱"],
        href: "/formats/markdown",
      },
      {
        id: "json",
        ext: ".json",
        name: "JSON",
        desc: "CodeMirror 6 彩虹括号源码与交互式树形双视图，实时 JSONPath 查询并一键导出 CSV。",
        chips: ["彩虹括号", "JSONPath 实时查", "导出 CSV"],
        href: "/formats/json",
      },
      {
        id: "csv",
        ext: ".csv",
        name: "CSV",
        desc: "AG Grid 高性能电子表格与行内编辑，内置底部列统计条，支持仅导出当前筛选结果。",
        chips: ["AG Grid 筛选", "列统计求和均值", "筛选导出"],
        href: "/formats/csv",
      },
      {
        id: "txt",
        ext: ".txt",
        name: "纯文本",
        desc: "零干扰等宽排版与三档页宽控制，支持独立正文缩放、盘古之白排版与正则查找替换。",
        chips: ["等宽精排", "盘古之白", "正文独立缩放"],
        href: "/formats/plaintext",
      },
    ],
    bentoEyebrow: "CAPABILITIES",
    bentoTitle: "把高频细节打磨到顺手无感",
    bentoDesc: "从键盘流检索到离线导出与后台静默更新，每一项能力都在操作手册中有清晰示例。",
    bento: [
      {
        span: "is-span-7",
        icon: "pen",
        tone: "is-blue",
        title: "Markdown 深度阅读与流畅写作",
        desc: "内置 Mermaid 图表、KaTeX 公式、YAML Frontmatter 折叠卡片、目录大纲 Scroll Spy 与顶部 2px 阅读进度条；阅读模式下直接勾选任务框，写作时按 Ctrl+V 粘贴截图自动存图。",
        href: "/formats/markdown",
        linkLabel: "查看指南 →",
        kbds: ["Ctrl+V"],
        chips: ["自动存图 ./assets/", "盘古之白", "全屏缩放灯箱"],
      },
      {
        span: "is-span-5",
        icon: "search",
        tone: "is-indigo",
        title: "三层键盘流极速检索",
        desc: "中文拼音模糊直达文件、阅读模式正文高亮替换、双栏上下文预览全项目搜索，手不离键盘秒定目标行。",
        href: "/guide/search-navigation",
        linkLabel: "检索技巧 →",
        kbds: ["Ctrl+P", "Ctrl+F", "Ctrl+Shift+F"],
        chips: [],
      },
      {
        span: "is-span-5",
        icon: "split",
        tone: "is-teal",
        title: "工作区热重载与分页对比",
        desc: "外部修改自动无感热刷新并保护未保存草稿；支持双栏同步滚动对比、收藏文档、系统回收站删除与智能 .gitignore 过滤。",
        href: "/guide/workspace-tabs",
        linkLabel: "工作区指南 →",
        kbds: ["Ctrl+Shift+T"],
        chips: ["分页对比"],
      },
      {
        span: "is-span-7",
        icon: "code",
        tone: "is-amber",
        title: "JSONPath 实时提取与 CSV 列统计",
        desc: "在 JSON 树形视图直接运行 JSONPath 表达式实时抽取节点并一键导出 CSV；在 CSV 表格按列即时查看非空、唯一值、求和与均值，并仅导出筛选结果。",
        href: "/formats/json",
        linkLabel: "体验 JSONPath →",
        codeChip: "$.items[*].title",
        chips: ["内置在线演练场", "CSV 实时统计"],
      },
      {
        span: "is-span-6",
        icon: "export",
        tone: "is-violet",
        title: "优雅分享导出与个性化外观",
        desc: "支持打印/导出 PDF、生成离线独立 HTML 与一键复制富文本；提供纯净白 / 暖纸白 / 深邃暗三套主题、三档页宽、正文独立缩放与窗口置顶。",
        href: "/guide/export-appearance",
        linkLabel: "外观与导出 →",
        chips: ["导出 PDF / HTML", "复制富文本"],
      },
      {
        span: "is-span-6",
        icon: "shield",
        tone: "is-emerald",
        title: "静默自动更新与 100% 本地隐私",
        desc: "所有文件读写均严格限制在本地工作区沙箱内，零上传零遥测；支持后台静默检查、无弹窗静默升级、自定义更新代理与更新后新特性提示。",
        href: "/guide/updates-proxy",
        linkLabel: "更新与代理 →",
        chips: ["签名校验", "代理支持", "文件关联"],
      },
    ],
    ctaBottomTitle: "准备好开启轻盈的本地阅读体验了吗？",
    ctaBottomDesc: "开源免费、自动关联四大格式，或直接查阅 32 项交互式快捷键开始上手。",
    ctaBottomDownload: "下载最新版 v0.7.1",
    ctaBottomFaq: "查看常见问题 FAQ",
  },

  en: {
    releaseNotice: "4-language UI & docs, magnetic zoom slider popover & Ctrl+Wheel are live",
    titleLine1: "Local reading & editing,",
    titleLine2: "effortlessly light and refined",
    subtitleBefore: "Built with Tauri v2 and React, Folio is a native desktop sanctuary for local ",
    subtitleStrong: "Markdown, JSON, CSV, and plain text",
    subtitleAfter: " — instant launch, crisp typography, 100% private.",
    ctaRead: "Read the Manual",
    ctaDownload: "Download Windows v0.7.1",
    ctaShortcuts: "Shortcuts",
    formatsEyebrow: "FORMATS",
    formatsTitle: "Four local formats, one cohesive flow",
    formatsDesc: "Skip juggling heavy apps. Open any card below to master its complete toolkit.",
    formats: [
      {
        id: "md",
        ext: ".md",
        name: "Markdown",
        desc: "Preview, split & source views with synced scroll, Mermaid, KaTeX, clickable tasks, and screenshot auto-save.",
        chips: ["Mermaid & KaTeX", "Paste Screenshot", "Image Lightbox"],
        href: "/formats/markdown",
      },
      {
        id: "json",
        ext: ".json",
        name: "JSON",
        desc: "CodeMirror 6 rainbow brackets plus interactive tree view, live JSONPath queries, and 1-click CSV export.",
        chips: ["Rainbow Brackets", "Live JSONPath", "Export CSV"],
        href: "/formats/json",
      },
      {
        id: "csv",
        ext: ".csv",
        name: "CSV",
        desc: "High-speed AG Grid spreadsheet editing with real-time bottom column statistics and filtered CSV export.",
        chips: ["AG Grid Filters", "Sum / Avg Stats", "Filtered Export"],
        href: "/formats/csv",
      },
      {
        id: "txt",
        ext: ".txt",
        name: "Plain Text",
        desc: "Distraction-free monospace typography with three page widths, body-only zoom, and regex search/replace.",
        chips: ["Clean Mono", "CJK Auto-Space", "Body Zoom"],
        href: "/formats/plaintext",
      },
    ],
    bentoEyebrow: "CAPABILITIES",
    bentoTitle: "Every daily detail, crafted to stay out of your way",
    bentoDesc: "From keyboard-first search to standalone HTML exports and silent updates — all documented with live demos.",
    bento: [
      {
        span: "is-span-7",
        icon: "pen",
        tone: "is-blue",
        title: "Deep Markdown Reading & Fluid Writing",
        desc: "Mermaid diagrams, KaTeX math, collapsible YAML Frontmatter cards, Scroll Spy outline, and a 2px reading progress bar. Toggle task checkboxes in Preview mode or press Ctrl+V to auto-save clipboard screenshots.",
        href: "/formats/markdown",
        linkLabel: "Explore Markdown →",
        kbds: ["Ctrl+V"],
        chips: ["Auto-save ./assets/", "CJK Spacing", "Zoom Lightbox"],
      },
      {
        span: "is-span-5",
        icon: "search",
        tone: "is-indigo",
        title: "Three-Tier Keyboard Search",
        desc: "Fuzzy file switcher with Pinyin support, reading-mode in-file highlights & regex replace, plus dual-pane workspace search with live context preview.",
        href: "/guide/search-navigation",
        linkLabel: "Search Guide →",
        kbds: ["Ctrl+P", "Ctrl+F", "Ctrl+Shift+F"],
        chips: [],
      },
      {
        span: "is-span-5",
        icon: "split",
        tone: "is-teal",
        title: "Live Hot Reload & Split Compare",
        desc: "Automatic reload on external edits with unsaved-draft protection, side-by-side synced reading compare, starred files, Recycle Bin delete, and smart .gitignore filtering.",
        href: "/guide/workspace-tabs",
        linkLabel: "Workspace Guide →",
        kbds: ["Ctrl+Shift+T"],
        chips: ["Split Compare"],
      },
      {
        span: "is-span-7",
        icon: "code",
        tone: "is-amber",
        title: "Live JSONPath Extraction & CSV Analytics",
        desc: "Evaluate JSONPath expressions directly in JSON Tree View and export object arrays to CSV. Inspect filtered row counts, unique values, sum, average, min & max in CSV tables.",
        href: "/formats/json",
        linkLabel: "Try JSONPath →",
        codeChip: "$.items[*].title",
        chips: ["Interactive Playground", "CSV Column Stats"],
      },
      {
        span: "is-span-6",
        icon: "export",
        tone: "is-violet",
        title: "Polished Exports & Three Signature Themes",
        desc: "Print/export clean PDFs, save offline standalone HTML files, or copy rich text. Switch smoothly between Pure White, Warm Paper, and Deep Dark with three page widths and window pinning.",
        href: "/guide/export-appearance",
        linkLabel: "Export & Themes →",
        chips: ["PDF / HTML Export", "Copy Rich Text"],
      },
      {
        span: "is-span-6",
        icon: "shield",
        tone: "is-emerald",
        title: "Silent Auto-Updates & 100% Local Privacy",
        desc: "All reads and writes stay jailed inside your local workspace with zero telemetry. Includes background update checks, quiet installs, proxy support, and What's New release cards.",
        href: "/guide/updates-proxy",
        linkLabel: "Updates & Proxy →",
        chips: ["Signed Releases", "Proxy Support", "File Associations"],
      },
    ],
    ctaBottomTitle: "Ready for a calmer local document workflow?",
    ctaBottomDesc: "Free, open-source, auto-associated with all 4 formats — or browse all 32 interactive shortcuts.",
    ctaBottomDownload: "Download Latest v0.7.1",
    ctaBottomFaq: "Read FAQ",
  },

  ja: {
    releaseNotice: "4 言語対応・ステータスバー拡大スライダー・Ctrl+ホイールに対応",
    titleLine1: "ローカル文書の閲覧と編集を、",
    titleLine2: "もっと軽やかに、心地よく",
    subtitleBefore: "Tauri v2 + React 製ネイティブデスクトップアプリ。ローカルの ",
    subtitleStrong: "Markdown・JSON・CSV・プレーンテキスト",
    subtitleAfter: " に特化——高速起動、洗練された組版、完全ローカル動作。",
    ctaRead: "操作マニュアルを読む",
    ctaDownload: "Windows v0.7.1 を入手",
    ctaShortcuts: "ショートカット",
    formatsEyebrow: "FORMATS",
    formatsTitle: "4 つのローカル形式を、ひとつの体験で",
    formatsDesc: "重いアプリを行き来する必要はありません。各カードから詳しい操作ガイドをご覧いただけます。",
    formats: [
      {
        id: "md",
        ext: ".md",
        name: "Markdown",
        desc: "閲覧・分割・ソースの 3 モードと双方向同期スクロール。Mermaid・KaTeX・チェックボックス・貼付画像保存に対応。",
        chips: ["Mermaid & KaTeX", "スクショ自動保存", "画像ライトボックス"],
        href: "/formats/markdown",
      },
      {
        id: "json",
        ext: ".json",
        name: "JSON",
        desc: "CodeMirror 6 レインボー括弧とツリー表示の 2 ビュー。リアルタイム JSONPath 抽出と CSV 書き出しを搭載。",
        chips: ["レインボー括弧", "JSONPath 即時抽出", "CSV 書き出し"],
        href: "/formats/json",
      },
      {
        id: "csv",
        ext: ".csv",
        name: "CSV",
        desc: "AG Grid 高速テーブルとインライン編集。下部の列統計バーと絞り込み結果のみの CSV 書き出しに対応。",
        chips: ["AG Grid フィルタ", "合計・平均統計", "絞り込み書き出し"],
        href: "/formats/csv",
      },
      {
        id: "txt",
        ext: ".txt",
        name: "プレーンテキスト",
        desc: "集中できる等幅組版と 3 段階の本文幅。本文のみのズーム、自動スペース整形、正規表現置換に対応。",
        chips: ["等幅組版", "スペース整形", "本文ズーム"],
        href: "/formats/plaintext",
      },
    ],
    bentoEyebrow: "CAPABILITIES",
    bentoTitle: "毎日の細部まで、迷わず使える設計に",
    bentoDesc: "キーボード中心の検索からオフライン書き出し・自動更新まで、すべての機能を実例付きで解説。",
    bento: [
      {
        span: "is-span-7",
        icon: "pen",
        tone: "is-blue",
        title: "Markdown の深い閲覧体験と快適な執筆",
        desc: "Mermaid 図、KaTeX 数式、YAML Frontmatter カード、Scroll Spy 目次、上部 2px 読書プログレスバーを搭載。閲覧中にチェックボックスを直接切り替え、Ctrl+V でスクショを ./assets/ へ自動保存します。",
        href: "/formats/markdown",
        linkLabel: "Markdown ガイド →",
        kbds: ["Ctrl+V"],
        chips: ["./assets/ 自動保存", "自動スペース整形", "拡大ライトボックス"],
      },
      {
        span: "is-span-5",
        icon: "search",
        tone: "is-indigo",
        title: "3 段階の高速キーボード検索",
        desc: "あいまいファイル切替、閲覧モード本文ハイライトと正規表現置換、2 ペイン前後文プレビュー付きワークスペース横断検索を搭載。",
        href: "/guide/search-navigation",
        linkLabel: "検索ガイド →",
        kbds: ["Ctrl+P", "Ctrl+F", "Ctrl+Shift+F"],
        chips: [],
      },
      {
        span: "is-span-5",
        icon: "split",
        tone: "is-teal",
        title: "自動リロードと並べて比較",
        desc: "外部変更の自動リロードと未保存下書き保護、同期スクロール付き 2 画面比較、お気に入り、ごみ箱削除、.gitignore 解析に対応。",
        href: "/guide/workspace-tabs",
        linkLabel: "ワークスペース →",
        kbds: ["Ctrl+Shift+T"],
        chips: ["並べて比較"],
      },
      {
        span: "is-span-7",
        icon: "code",
        tone: "is-amber",
        title: "JSONPath リアルタイム抽出と CSV 列統計",
        desc: "JSON ツリー上で JSONPath を即座に評価し配列を CSV 書き出し。CSV ではフィルタ連動の行数・非空数・一意数・合計・平均・最小/最大を自動集計します。",
        href: "/formats/json",
        linkLabel: "JSONPath を試す →",
        codeChip: "$.items[*].title",
        chips: ["オンライン試算", "CSV 列統計"],
      },
      {
        span: "is-span-6",
        icon: "export",
        tone: "is-violet",
        title: "多彩な書き出しと 3 つの洗練テーマ",
        desc: "PDF 印刷・単体オフライン HTML 書き出し・リッチテキストコピーに対応。ピュアホワイト / ウォームペーパー / ディープダーク、3 段階ページ幅、最前面固定を備えます。",
        href: "/guide/export-appearance",
        linkLabel: "書き出し・外観 →",
        chips: ["PDF / HTML 書き出し", "リッチコピー"],
      },
      {
        span: "is-span-6",
        icon: "shield",
        tone: "is-emerald",
        title: "サイレント自動更新と完全ローカル設計",
        desc: "すべての読み書きはローカルワークスペース内に限定され、クラウド送信やテレメトリは一切なし。署名検証付きサイレント更新・プロキシ設定・ファイル関連付けに対応。",
        href: "/guide/updates-proxy",
        linkLabel: "更新・プロキシ →",
        chips: ["署名検証", "プロキシ対応", "ファイル関連付け"],
      },
    ],
    ctaBottomTitle: "軽快なローカル読書ワークフローを始めましょう",
    ctaBottomDesc: "オープンソース・4 形式自動関連付け対応。まずは 32 個のインタラクティブショートカットも確認できます。",
    ctaBottomDownload: "最新版 v0.7.1 をダウンロード",
    ctaBottomFaq: "よくある質問 (FAQ)",
  },

  ko: {
    releaseNotice: "4개 국어 현지화, 상태 표시줄 줌 슬라이더 및 Ctrl+휠 지원 출시",
    titleLine1: "로컬 문서 읽기와 편집,",
    titleLine2: "본래 이토록 가볍고 쾌적하게",
    subtitleBefore: "Tauri v2와 React로 제작된 네이티브 데스크톱 도구. 로컬 ",
    subtitleStrong: "Markdown, JSON, CSV, 일반 텍스트",
    subtitleAfter: "에 집중 — 즉각 실행, 정교한 타이포그래피, 100% 로컬 프라이버시.",
    ctaRead: "사용 설명서 보기",
    ctaDownload: "Windows v0.7.1 다운로드",
    ctaShortcuts: "단축키 사전",
    formatsEyebrow: "FORMATS",
    formatsTitle: "4가지 로컬 문서 형식, 하나의 매끄러운 흐름",
    formatsDesc: "무거운 앱을 여러 개 오갈 필요 없습니다. 카드를 눌러 각 형식의 전체 기능을 확인하세요.",
    formats: [
      {
        id: "md",
        ext: ".md",
        name: "Markdown",
        desc: "읽기·분할·소스 3모드와 양방향 동기화 스크롤. Mermaid, KaTeX, 작업 체크박스, 스크린샷 자동 저장 지원.",
        chips: ["Mermaid & KaTeX", "스크린샷 자동 저장", "이미지 라이트박스"],
        href: "/formats/markdown",
      },
      {
        id: "json",
        ext: ".json",
        name: "JSON",
        desc: "CodeMirror 6 레인보우 괄호 소스와 인터랙티브 트리 뷰. 실시간 JSONPath 쿼리와 원클릭 CSV 내보내기.",
        chips: ["레인보우 괄호", "실시간 JSONPath", "CSV 내보내기"],
        href: "/formats/json",
      },
      {
        id: "csv",
        ext: ".csv",
        name: "CSV",
        desc: "고성능 AG Grid 테이블과 인라인 편집. 하단 실시간 열 통계 바와 필터링 결과 CSV 내보내기를 제공합니다.",
        chips: ["AG Grid 필터", "합계·평균 통계", "필터 결과 내보내기"],
        href: "/formats/csv",
      },
      {
        id: "txt",
        ext: ".txt",
        name: "일반 텍스트",
        desc: "방해 없는 고정폭 조판과 3단계 페이지 너비, 본문 단독 확대/축소, 자동 띄어쓰기 및 정규식 바꾸기.",
        chips: ["고정폭 조판", "자동 띄어쓰기", "본문 단독 줌"],
        href: "/formats/plaintext",
      },
    ],
    bentoEyebrow: "CAPABILITIES",
    bentoTitle: "매일 쓰는 디테일까지 자연스럽게 다듬었습니다",
    bentoDesc: "키보드 중심 검색부터 오프라인 내보내기, 자동 업데이트까지 모든 기능을 예제와 함께 정리했습니다.",
    bento: [
      {
        span: "is-span-7",
        icon: "pen",
        tone: "is-blue",
        title: "Markdown 몰입형 읽기와 매끄러운 작성",
        desc: "Mermaid 다이어그램, KaTeX 수식, 접이식 YAML Frontmatter 카드, Scroll Spy 목차, 상단 2px 읽기 진행 바를 내장했습니다. 읽기 모드에서 체크박스를 직접 토글하고 Ctrl+V로 스크린샷을 ./assets/에 자동 저장하세요.",
        href: "/formats/markdown",
        linkLabel: "Markdown 가이드 →",
        kbds: ["Ctrl+V"],
        chips: ["./assets/ 자동 저장", "자동 띄어쓰기", "확대 라이트박스"],
      },
      {
        span: "is-span-5",
        icon: "search",
        tone: "is-indigo",
        title: "3단계 키보드 초고속 검색",
        desc: "퍼지 파일 빠른 전환, 읽기 모드 본문 하이라이트 및 정규식 바꾸기, 좌우 문맥 미리보기 프로젝트 전체 검색을 제공합니다.",
        href: "/guide/search-navigation",
        linkLabel: "검색 가이드 →",
        kbds: ["Ctrl+P", "Ctrl+F", "Ctrl+Shift+F"],
        chips: [],
      },
      {
        span: "is-span-5",
        icon: "split",
        tone: "is-teal",
        title: "워크스페이스 핫 리로드 & 나란히 비교",
        desc: "외부 변경 자동 새로고침과 미저장 초안 보호, 동기화 스크롤 좌우 비교, 즐겨찾기, 휴지통 안전 삭제, .gitignore 규칙을 지원합니다.",
        href: "/guide/workspace-tabs",
        linkLabel: "워크스페이스 →",
        kbds: ["Ctrl+Shift+T"],
        chips: ["나란히 비교"],
      },
      {
        span: "is-span-7",
        icon: "code",
        tone: "is-amber",
        title: "실시간 JSONPath 추출 & CSV 열 통계",
        desc: "JSON 트리 뷰에서 JSONPath를 즉시 실행해 노드를 추출하고 CSV로 변환하세요. CSV에서는 필터와 연동되는 행 수·고유값·합계·평균·최솟값/최댓값을 즉시 확인합니다.",
        href: "/formats/json",
        linkLabel: "JSONPath 체험 →",
        codeChip: "$.items[*].title",
        chips: ["온라인 플레이그라운드", "CSV 열 통계"],
      },
      {
        span: "is-span-6",
        icon: "export",
        tone: "is-violet",
        title: "깔끔한 내보내기 & 3가지 시그니처 테마",
        desc: "PDF 인쇄, 오프라인 단독 HTML 저장, 서식 있는 텍스트 복사를 지원합니다. 퓨어 화이트 / 웜 페이퍼 / 딥 다크 테마와 3단계 페이지 너비, 항상 위에 고정을 제공합니다.",
        href: "/guide/export-appearance",
        linkLabel: "내보내기·테마 →",
        chips: ["PDF / HTML 내보내기", "리치 텍스트 복사"],
      },
      {
        span: "is-span-6",
        icon: "shield",
        tone: "is-emerald",
        title: "자동 무음 업데이트 & 100% 로컬 프라이버시",
        desc: "모든 파일 읽기와 쓰기는 로컬 워크스페이스 샌드박스 안에서만 처리되며 클라우드 전송이나 텔레메트리가 전혀 없습니다. 서명 검증 무음 업데이트와 프록시를 지원합니다.",
        href: "/guide/updates-proxy",
        linkLabel: "업데이트·프록시 →",
        chips: ["서명 검증", "프록시 지원", "파일 연결"],
      },
    ],
    ctaBottomTitle: "가볍고 쾌적한 로컬 문서 환경을 시작해 보세요",
    ctaBottomDesc: "무료 오픈소스, 4가지 형식 자동 연결 — 32개 인터랙티브 단축키도 바로 확인할 수 있습니다.",
    ctaBottomDownload: "최신 v0.7.1 다운로드",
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
          <span class="hl-pill-tag">v0.7.1</span>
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
