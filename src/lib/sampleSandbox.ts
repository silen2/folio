import type {
  FileKind,
  FileNode,
  Locale,
  SearchMatch,
  SearchOptions,
} from "../types/workspace";
import {
  isPathInsideWorkspace,
  isSameOrDescendantPath,
  isXlsxPath,
  normalizePathKey,
  parentDir,
  relativePath,
  rewriteMovedPath,
  samePath,
  supportedFileKind,
} from "./paths";
import { compileSearchRegex } from "./search";

export const SANDBOX_WORKSPACE_ROOT = "Folio-Playground";

export const SANDBOX_SAMPLE_PATHS: Record<FileKind, string> = {
  md: `${SANDBOX_WORKSPACE_ROOT}/welcome.md`,
  json: `${SANDBOX_WORKSPACE_ROOT}/dialogue.json`,
  csv: `${SANDBOX_WORKSPACE_ROOT}/showcase.csv`,
  text: `${SANDBOX_WORKSPACE_ROOT}/server.log`,
};

export const SANDBOX_PROPERTIES_PATH = `${SANDBOX_WORKSPACE_ROOT}/app.properties`;

export function getSandboxSamplePath(kind: FileKind): string {
  return SANDBOX_SAMPLE_PATHS[kind];
}

export function isVirtualSandboxPath(path?: string): boolean {
  if (!path) return false;
  return samePath(path, SANDBOX_WORKSPACE_ROOT) || isPathInsideWorkspace(SANDBOX_WORKSPACE_ROOT, path);
}

function toJavaUnicodeEscapes(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code > 0x7f) {
      out += `\\u${code.toString(16).padStart(4, "0")}`;
    } else {
      out += text[i];
    }
  }
  return out;
}

function buildMarkdownSample(locale: Locale): string {
  if (locale === "en-US") {
    return `---
title: Folio Interactive Showcase
tags: [Markdown, Mermaid, KaTeX]
status: Sandbox
---

# Welcome to Folio Showcase

> [!TIP]
> You are inside an **in-memory sandbox** — edit freely without touching local files. Try switching **Read / Split / Source** above, or type \`/\` in Source mode for Slash Commands.

## Quick Tour (Click to Open)

- [x] **Markdown**: Frontmatter card, Callouts, clickable tasks, Mermaid & KaTeX
- [ ] **JSON**: Open [dialogue.json](./dialogue.json) to try Tree / Table views & JSONPath
- [ ] **CSV**: Open [showcase.csv](./showcase.csv) to inspect Snowflake IDs, Group By & Rainbow text
- [ ] **Text & Logs**: Open [server.log](./server.log) or [app.properties](./app.properties) and switch to **Analyze / Read**

## Live Diagram & Math

\`\`\`mermaid
flowchart LR
  A[Local Files] --> B{Folio Workbench}
  B --> C[Markdown & KaTeX]
  B --> D[JSON · CSV · Log]
\`\`\`

Inline math $E = mc^2$ and display equations render natively:

$$
\\mathrm{Score} = \\sum_{i=1}^{n} w_i \\cdot x_i
$$
`;
  }

  if (locale === "ja-JP") {
    return `---
title: Folio インタラクティブ体験ガイド
tags: [Markdown, Mermaid, KaTeX]
status: サンドボックス
---

# Folio 機能体験へようこそ

> [!TIP]
> ここは**メモリ上のサンドボックス**です。ローカルファイルは一切変更されません。右上の **閲覧 / 分割 / ソース** を切り替えたり、ソースで \`/\` を入力してスラッシュコマンドをお試しください。

## 4 フォーマット体験ツアー（クリックで開く）

- [x] **Markdown**: Frontmatter カード、Callout、チェックリスト、Mermaid、数式
- [ ] **JSON**: [dialogue.json](./dialogue.json) でツリー / テーブル表示と JSONPath を体験
- [ ] **CSV**: [showcase.csv](./showcase.csv) で長整数 ID 保護・グループ集計・レインボー列を確認
- [ ] **テキスト / ログ**: [server.log](./server.log) や [app.properties](./app.properties) を開き、右上の **分析・閲覧** へ切替

## 図表と数式プレビュー

\`\`\`mermaid
flowchart LR
  A[ローカル文書] --> B{Folio ワークベンチ}
  B --> C[Markdown / 数式]
  B --> D[JSON · CSV · ログ]
\`\`\`

インライン数式 $E = mc^2$ やブロック数式もそのまま綺麗に描画されます：

$$
\\mathrm{Score} = \\sum_{i=1}^{n} w_i \\cdot x_i
$$
`;
  }

  if (locale === "ko-KR") {
    return `---
title: Folio 인터랙티브 체험 가이드
tags: [Markdown, Mermaid, KaTeX]
status: 샌드박스
---

# Folio 기능 체험에 오신 것을 환영합니다

> [!TIP]
> 이곳은 **메모리 전용 샌드박스**입니다. 로컬 파일은 변경되지 않습니다. 상단에서 **읽기 / 분할 / 소스** 모드를 전환하거나, 소스 모드에서 \`/\` 를 입력해 슬래시 명령을 체험해 보세요.

## 4가지 포맷 둘러보기 (클릭하여 열기)

- [x] **Markdown**: Frontmatter 카드, Callout, 클릭 가능한 체크리스트, Mermaid 및 수식
- [ ] **JSON**: [dialogue.json](./dialogue.json) 에서 트리 / 테이블 보기와 JSONPath 체험
- [ ] **CSV**: [showcase.csv](./showcase.csv) 에서 19자리 ID 보호, 그룹 집계, 레인보우 텍스트 확인
- [ ] **텍스트 / 로그**: [server.log](./server.log) 또는 [app.properties](./app.properties) 를 열고 **분석 / 읽기** 로 전환

## 다이어그램 및 수식 렌더링

\`\`\`mermaid
flowchart LR
  A[로컬 문서] --> B{Folio 워크벤치}
  B --> C[Markdown · KaTeX]
  B --> D[JSON · CSV · 로그]
\`\`\`

인라인 수식 $E = mc^2$ 와 블록 수식을 즉시 미리 볼 수 있습니다:

$$
\\mathrm{Score} = \\sum_{i=1}^{n} w_i \\cdot x_i
$$
`;
  }

  return `---
title: Folio 交互功能体验指南
tags: [Markdown, Mermaid, KaTeX]
status: 内存沙盒
---

# 欢迎体验 Folio 功能沙盒

> [!TIP]
> 当前处于**纯内存示例沙盒**，你可以放心编辑、尝试各种工具，绝不会改动本地磁盘文件。点击右上角可切换 **阅读 / 分栏 / 源码**，在源码模式输入 \`/\` 可唤起斜杠命令。

## 四大格式速览（点击链接直达）

- [x] **Markdown**：Frontmatter 属性卡片、Callout、可勾选任务清单、Mermaid 与公式
- [ ] **JSON**：打开 [dialogue.json](./dialogue.json)，体验树/表双视图、JSONPath 筛选与 YAML 互转
- [ ] **CSV**：打开 [showcase.csv](./showcase.csv)，查看 19 位雪花 ID 保护、分组聚合、BBCode 与彩虹文本列
- [ ] **文本与日志**：打开 [server.log](./server.log) 或 [app.properties](./app.properties)，切换顶部「分析阅读」视图

## 图表与公式渲染

\`\`\`mermaid
flowchart LR
  A[本地文档] --> B{Folio 工作台}
  B --> C[Markdown 与公式]
  B --> D[JSON · CSV · 日志]
\`\`\`

支持行内公式 $E = mc^2$ 以及块级公式：

$$
\\mathrm{Score} = \\sum_{i=1}^{n} w_i \\cdot x_i
$$
`;
}

function buildJsonSample(locale: Locale): string {
  const copy =
    locale === "en-US"
      ? {
          tip: "Switch between Code / Tree / Table above, or query $.items[?(@.enabled==true)]",
          npc: "Archivist",
          hero: "Explorer",
          item1: "Markdown Studio",
          item2: "JSON Workbench",
          item3: "Log Analyzer",
        }
      : locale === "ja-JP"
        ? {
            tip: "上部で コード / ツリー / テーブル を切替、または $.items[?(@.enabled==true)] で検索できます",
            npc: "記録官",
            hero: "探索者",
            item1: "Markdown スタジオ",
            item2: "JSON ワークベンチ",
            item3: "ログアナライザー",
          }
        : locale === "ko-KR"
          ? {
              tip: "상단에서 코드 / 트리 / 테이블 전환 또는 $.items[?(@.enabled==true)] 필터를 사용해 보세요",
              npc: "기록관",
              hero: "탐험가",
              item1: "Markdown 스튜디오",
              item2: "JSON 워크벤치",
              item3: "로그 분석기",
            }
          : {
              tip: "可在顶部切换 代码 / 树视图 / 表格视图，或用 JSONPath 查询 $.items[?(@.enabled==true)]",
              npc: "守卷人",
              hero: "旅人",
              item1: "Markdown 排版引擎",
              item2: "JSON 结构工作台",
              item3: "日志与配置分析器",
            };

  return JSON.stringify(
    {
      workspace: "Folio Showcase",
      hint: copy.tip,
      items: [
        { id: 101, name: copy.item1, category: "editor", score: 98, enabled: true },
        { id: 102, name: copy.item2, category: "data", score: 96, enabled: true },
        { id: 103, name: copy.item3, category: "ops", score: 95, enabled: false },
      ],
      dialogue: {
        scene: "opening_hall",
        csvSource: "./showcase.csv",
        nodes: [
          { id: "node_1", speaker: copy.npc, text_key: "DLG_WELCOME", next: "node_2" },
          { id: "node_2", speaker: copy.hero, text_key: "DLG_QUEST_01", next: "node_3" },
          { id: "node_3", speaker: copy.npc, text_key: "DLG_REWARD_01", next: null },
        ],
      },
    },
    null,
    2,
  );
}

function buildCsvSample(locale: Locale): string {
  const rows = [
    {
      key: "DLG_WELCOME",
      orderId: "1829304819203847169",
      category: "Dialogue",
      amount: "120",
      zh_CN: "欢迎来到 [b]Folio[/b]，[color=#60a5fa]{player}[/color]！",
      en: "Welcome to [b]Folio[/b], [color=#60a5fa]{player}[/color]!",
      ja: "[b]Folio[/b] へようこそ、[color=#60a5fa]{player}[/color] さん！",
      ko: "[b]Folio[/b]에 오신 것을 환영합니다, [color=#60a5fa]{player}[/color] 님!",
    },
    {
      key: "DLG_QUEST_01",
      orderId: "1829304819203847170",
      category: "Quest",
      amount: "250",
      zh_CN: "试着点击工具栏的「分组聚合」或切换到「文本模式」查看彩虹列。",
      en: "Try Group By in the toolbar or switch to Text mode for Rainbow CSV.",
      ja: "ツールバーの「グループ集計」やテキスト表示のレインボー列を試してみてください。",
      ko: "도구 모음의 '그룹 집계'나 텍스트 모드의 레인보우 CSV를 확인해 보세요.",
    },
    {
      key: "DLG_REWARD_01",
      orderId: "1829304819203847171",
      category: "Quest",
      amount: "180",
      zh_CN: "任务完成！获得 [wave]+{xp} XP[/wave]。",
      en: "Quest complete! Earned [wave]+{xp} XP[/wave].",
      ja: "クエスト完了！[wave]+{xp} XP[/wave] を獲得しました。",
      ko: "퀘스트 완료! [wave]+{xp} XP[/wave] 를 획득했습니다.",
    },
    {
      key: "UI_SNOWFLAKE_NOTE",
      orderId: "1829304819203847172",
      category: "SQL",
      amount: "90",
      zh_CN: "左侧 19 位雪花 ID 会完整保留精度，不会被变成科学计数法。",
      en: "The 19-digit Snowflake ID stays intact without scientific notation loss.",
      ja: "19 桁の Snowflake ID は指数表記に丸められず精度を保持します。",
      ko: "19자리 Snowflake ID가 과학적 표기법으로 손실되지 않고 보존됩니다.",
    },
    {
      key: "UI_NULL_DEMO",
      orderId: "1829304819203847173",
      category: "NULL",
      amount: "60",
      zh_CN: "NULL 单元格会自动高亮徽章，方便核对 SQL 导出表。",
      en: "SQL NULL cells show a distinct badge for quick database inspection.",
      ja: "NULL セルはバッジ表示され、SQL エクスポートの確認が容易です。",
      ko: "NULL 셀은 배지로 강조되어 SQL 내보내기 데이터를 빠르게 검토할 수 있습니다.",
    },
  ];

  const langOrder: Array<"zh_CN" | "en" | "ja" | "ko"> =
    locale === "en-US"
      ? ["en", "zh_CN", "ja", "ko"]
      : locale === "ja-JP"
        ? ["ja", "en", "zh_CN", "ko"]
        : locale === "ko-KR"
          ? ["ko", "en", "zh_CN", "ja"]
          : ["zh_CN", "en", "ja", "ko"];

  const escapeCsv = (val: string) =>
    /[",\r\n]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val;

  const header = ["keys", "order_id", "category", "amount", ...langOrder].join(",");
  const body = rows.map((row) =>
    [
      row.key,
      row.orderId,
      row.category,
      row.amount,
      ...langOrder.map((lang) => escapeCsv(row[lang])),
    ].join(","),
  );
  return `${header}\n${body.join("\n")}\n`;
}

function buildLogSample(locale: Locale): string {
  const m =
    locale === "en-US"
      ? {
          boot: "Folio Sandbox service started on port 8080 (profile=showcase)",
          tip: "Tip: switch to [Analyze / Read] in the top bar to filter levels & collapse Java stack traces",
          cache: "Loaded 128 localization entries from showcase.csv in 4ms",
          warn: "Slow query detected on table orders_2026 (elapsed=412ms, threshold=200ms)",
          err: "Failed to dispatch webhook for orderId=1829304819203847169",
          recovered: "Circuit breaker recovered; retrying queued job #42 succeeded",
        }
      : locale === "ja-JP"
        ? {
            boot: "Folio サンドボックスサービスを起動しました (port=8080, profile=showcase)",
            tip: "ヒント: 上部の「分析・閲覧」へ切り替えるとログレベル絞り込みと Java スタック折りたたみが使えます",
            cache: "showcase.csv から 128 件のローカライズ項目を 4ms で読み込みました",
            warn: "テーブル orders_2026 でスロークエリを検出 (elapsed=412ms, threshold=200ms)",
            err: "orderId=1829304819203847169 の Webhook 送信に失敗しました",
            recovered: "サーキットブレーカーが復旧し、リトライジョブ #42 が成功しました",
          }
        : locale === "ko-KR"
          ? {
              boot: "Folio 샌드박스 서비스가 포트 8080에서 시작되었습니다 (profile=showcase)",
              tip: "팁: 상단에서 [분석 / 읽기]로 전환하면 로그 레벨 필터와 Java 스택 접기를 체험할 수 있습니다",
              cache: "showcase.csv에서 128개 로컬라이제이션 항목을 4ms 만에 불러왔습니다",
              warn: "orders_2026 테이블에서 느린 쿼리 감지 (elapsed=412ms, threshold=200ms)",
              err: "orderId=1829304819203847169 웹훅 전송에 실패했습니다",
              recovered: "서킷 브레이커 복구 완료; 재시도 작업 #42 성공",
            }
          : {
              boot: "Folio 示例服务已在 8080 端口启动 (profile=showcase)",
              tip: "提示：点击右上角切换到「分析阅读」视图，可体验日志级别筛选、正则过滤与 Java 堆栈折叠",
              cache: "已从 showcase.csv 加载 128 条本地化配置，耗时 4ms",
              warn: "检测到 orders_2026 表慢查询 (elapsed=412ms, threshold=200ms)",
              err: "订单 orderId=1829304819203847169 的回调通知发送失败",
              recovered: "熔断器已恢复，重试队列任务 #42 执行成功",
            };

  return `2026-12-11 09:14:01.102 INFO  [main] com.folio.Bootstrap - ${m.boot}
2026-12-11 09:14:01.148 INFO  [main] com.folio.Guide - ${m.tip}
2026-12-11 09:14:01.215 DEBUG [worker-1] com.folio.i18n.Loader - ${m.cache}
2026-12-11 09:14:02.412 WARN  [db-pool-2] com.folio.sql.Monitor - ${m.warn}
2026-12-11 09:14:03.008 ERROR [worker-3] com.folio.notify.WebhookClient - ${m.err}
java.lang.NullPointerException: Cannot invoke "Endpoint.getUrl()" because "target" is null
\tat com.folio.notify.WebhookClient.send(WebhookClient.java:84)
\tat com.folio.order.OrderEventListener.onCompleted(OrderEventListener.java:51)
\tat java.base/java.util.concurrent.ThreadPoolExecutor.runWorker(ThreadPoolExecutor.java:1144)
Caused by: java.lang.IllegalStateException: Missing webhook.endpoint in app.properties
\tat com.folio.config.ConfigResolver.require(ConfigResolver.java:37)
2026-12-11 09:14:04.530 INFO  [worker-3] com.folio.notify.WebhookClient - ${m.recovered}
`;
}

function buildPropertiesSample(locale: Locale): string {
  const comment =
    locale === "en-US"
      ? "# Switch to [Analyze / Read] to inspect key-value pairs and auto-decode Java \\uXXXX escapes"
      : locale === "ja-JP"
        ? "# 上部の「分析・閲覧」に切り替えると KV インスペクタと Java \\uXXXX の自動デコードを確認できます"
        : locale === "ko-KR"
          ? "# 상단 [분석 / 읽기]로 전환하면 KV 검사기와 Java \\uXXXX 자동 디코딩을 확인할 수 있습니다"
          : "# 切换到顶部「分析阅读」视图，可体验 KV 配置检查器与 Java \\uXXXX 自动解码";

  const greetingRaw =
    locale === "en-US"
      ? "✨ Folio — Fast & Calm Workspace"
      : locale === "ja-JP"
        ? "ようこそ Folio 設定インスペクタへ"
        : locale === "ko-KR"
          ? "Folio 설정 검사기에 오신 것을 환영합니다"
          : "欢迎体验 Folio 配置检查与 Unicode 解码";

  const statusRaw =
    locale === "en-US"
      ? "Ready ✓ (UTF-8)"
      : locale === "ja-JP"
        ? "準備完了（自動デコード有効）"
        : locale === "ko-KR"
          ? "준비 완료 (자동 디코딩 활성)"
          : "运行正常（已开启自动解码）";

  return `${comment}
app.name=Folio
app.mode=sandbox
app.greeting=${toJavaUnicodeEscapes(greetingRaw)}
app.status=${toJavaUnicodeEscapes(statusRaw)}
server.port=8080
logging.level.root=INFO
feature.bookmarks=true
feature.rainbowCsv=true
`;
}

function buildBlueprintMap(locale: Locale): Map<string, string> {
  return new Map<string, string>([
    [SANDBOX_SAMPLE_PATHS.md, buildMarkdownSample(locale)],
    [SANDBOX_SAMPLE_PATHS.json, buildJsonSample(locale)],
    [SANDBOX_SAMPLE_PATHS.csv, buildCsvSample(locale)],
    [SANDBOX_SAMPLE_PATHS.text, buildLogSample(locale)],
    [SANDBOX_PROPERTIES_PATH, buildPropertiesSample(locale)],
  ]);
}

let activeSandboxLocale: Locale = "zh-CN";
const sandboxFiles = new Map<string, string>(buildBlueprintMap(activeSandboxLocale));
const sandboxDirs = new Set<string>();
const modifiedSandboxKeys = new Set<string>();

/**
 * Seeds or refreshes the virtual in-memory sandbox workspace for the given locale.
 * Unmodified built-in sample files automatically adapt when the UI locale changes;
 * pass `forceReset: true` to discard all user edits and restore the pristine showcase.
 * Returns the list of paths whose contents were updated.
 */
export function initSandboxWorkspace(
  locale: Locale,
  options?: { forceReset?: boolean; skipPaths?: Iterable<string> },
): string[] {
  const forceReset = Boolean(options?.forceReset);
  const skipKeys = new Set<string>();
  if (options?.skipPaths) {
    for (const item of options.skipPaths) {
      skipKeys.add(normalizePathKey(item));
    }
  }
  const blueprint = buildBlueprintMap(locale);
  const updatedPaths: string[] = [];

  if (forceReset) {
    sandboxFiles.clear();
    sandboxDirs.clear();
    modifiedSandboxKeys.clear();
    for (const [path, content] of blueprint.entries()) {
      sandboxFiles.set(path, content);
      updatedPaths.push(path);
    }
    activeSandboxLocale = locale;
    return updatedPaths;
  }

  for (const [path, nextContent] of blueprint.entries()) {
    const key = normalizePathKey(path);
    if (modifiedSandboxKeys.has(key) || skipKeys.has(key)) continue;
    const prev = sandboxFiles.get(path);
    if (prev !== nextContent) {
      sandboxFiles.set(path, nextContent);
      updatedPaths.push(path);
    }
  }
  activeSandboxLocale = locale;
  return updatedPaths;
}

export function getActiveSandboxLocale(): Locale {
  return activeSandboxLocale;
}

export function isSandboxFileModified(path: string): boolean {
  return modifiedSandboxKeys.has(normalizePathKey(path));
}

function findSandboxKey(targetPath: string): string | undefined {
  if (sandboxFiles.has(targetPath)) return targetPath;
  const norm = normalizePathKey(targetPath);
  for (const key of sandboxFiles.keys()) {
    if (normalizePathKey(key) === norm) return key;
  }
  return undefined;
}

const MAX_SANDBOX_SEARCH_RESULTS = 500;

function hasSandboxDir(dirPath: string): boolean {
  for (const d of sandboxDirs) {
    if (isSameOrDescendantPath(dirPath, d, true)) return true;
  }
  for (const filePath of sandboxFiles.keys()) {
    if (isPathInsideWorkspace(dirPath, filePath)) return true;
  }
  return false;
}

function hasTrailingDirSyntax(rawPath: string): boolean {
  return /[\\/]+$/.test(rawPath) || /(?:^|[\\/])\.$/.test(rawPath);
}

function normalizeSandboxPath(path: string): string {
  const unified = path.replaceAll("\\", "/");
  const hasUncPrefix = unified.startsWith("//") && !unified.startsWith("///");
  const collapsed = hasUncPrefix
    ? `//${unified.slice(2).replace(/\/+/g, "/")}`
    : unified.replace(/\/+/g, "/");
  return collapsed.replace(/\/+$/, "");
}

function validateVirtualRelativeSegments(path: string, rootPrefix: string): boolean {
  const norm = normalizeSandboxPath(path);
  if (!isPathInsideWorkspace(rootPrefix, norm)) return false;
  const rel = relativePath(rootPrefix, norm);
  if (!rel) return false;
  return rel.split("/").every((seg) => isValidSandboxEntryName(seg));
}

function hasSandboxFileAncestor(normalizedPath: string): boolean {
  let cursor = parentDir(normalizedPath);
  while (
    cursor &&
    !samePath(cursor, SANDBOX_WORKSPACE_ROOT) &&
    isPathInsideWorkspace(SANDBOX_WORKSPACE_ROOT, cursor)
  ) {
    if (findSandboxKey(cursor) !== undefined) return true;
    const next = parentDir(cursor);
    if (samePath(next, cursor)) break;
    cursor = next;
  }
  return false;
}

export function sandboxScanWorkspace(extensions: FileKind[]): FileNode[] {
  const allowed = new Set(extensions);
  const buildDir = (dirPath: string): FileNode[] => {
    const normDir = normalizeSandboxPath(dirPath);
    const childDirsByKey = new Map<string, string>();
    const files: FileNode[] = [];

    for (const d of sandboxDirs) {
      const normD = normalizeSandboxPath(d);
      if (!isPathInsideWorkspace(normDir, normD)) continue;
      const rest = relativePath(normDir, normD);
      if (!rest) continue;
      const firstSeg = rest.split("/")[0];
      const candidate = `${normDir}/${firstSeg}`;
      const key = normalizePathKey(candidate);
      if (!childDirsByKey.has(key)) childDirsByKey.set(key, candidate);
    }

    for (const filePath of sandboxFiles.keys()) {
      const normF = normalizeSandboxPath(filePath);
      if (!isPathInsideWorkspace(normDir, normF)) continue;
      const rest = relativePath(normDir, normF);
      if (!rest) continue;
      if (rest.includes("/")) {
        const sub = rest.split("/")[0];
        const candidate = `${normDir}/${sub}`;
        const key = normalizePathKey(candidate);
        if (!childDirsByKey.has(key)) childDirsByKey.set(key, candidate);
        continue;
      }
      const kind = supportedFileKind(normF);
      if (kind && allowed.has(kind)) {
        files.push({
          name: rest,
          path: normF,
          is_dir: false,
          extension: kind,
        });
      }
    }

    const dirNodes: FileNode[] = [...childDirsByKey.values()]
      .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))
      .map((path) => ({
        name: path.split("/").at(-1) ?? path,
        path,
        is_dir: true,
        children: buildDir(path),
      }));

    const showcaseOrder = [
      SANDBOX_SAMPLE_PATHS.md,
      SANDBOX_SAMPLE_PATHS.json,
      SANDBOX_SAMPLE_PATHS.csv,
      SANDBOX_SAMPLE_PATHS.text,
      SANDBOX_PROPERTIES_PATH,
    ];
    files.sort((a, b) => {
      const idxA = showcaseOrder.indexOf(a.path);
      const idxB = showcaseOrder.indexOf(b.path);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    });

    return [...dirNodes, ...files];
  };

  return buildDir(SANDBOX_WORKSPACE_ROOT);
}

export function sandboxReadFile(path: string): string {
  const key = findSandboxKey(path);
  if (!key) {
    throw new Error(`Sandbox file not found: ${path}`);
  }
  return sandboxFiles.get(key) ?? "";
}

export function sandboxWriteFile(path: string, content: string): void {
  if (hasTrailingDirSyntax(path)) {
    throw new Error("Target file path must not end with a path separator or directory segment.");
  }
  const normalized = normalizeSandboxPath(path);
  if (
    samePath(normalized, SANDBOX_WORKSPACE_ROOT) ||
    !isPathInsideWorkspace(SANDBOX_WORKSPACE_ROOT, normalized)
  ) {
    throw new Error("Cannot write outside the sandbox workspace.");
  }
  if (!validateVirtualRelativeSegments(normalized, SANDBOX_WORKSPACE_ROOT)) {
    throw new Error("The path contains invalid characters or segments.");
  }
  if (hasSandboxDir(normalized)) {
    throw new Error("Cannot write to a path that is an existing folder.");
  }
  if (hasSandboxFileAncestor(normalized)) {
    throw new Error("Cannot write a file inside an existing file.");
  }
  if (isXlsxPath(normalized) || !supportedFileKind(normalized)) {
    throw new Error("Unsupported file format in sample sandbox.");
  }
  const existingKey = findSandboxKey(normalized) ?? normalized;
  sandboxFiles.set(existingKey, content);
  modifiedSandboxKeys.add(normalizePathKey(existingKey));
}

const WINDOWS_RESERVED_BASENAMES = new Set([
  "CON",
  "PRN",
  "AUX",
  "NUL",
  "COM1",
  "COM2",
  "COM3",
  "COM4",
  "COM5",
  "COM6",
  "COM7",
  "COM8",
  "COM9",
  "LPT1",
  "LPT2",
  "LPT3",
  "LPT4",
  "LPT5",
  "LPT6",
  "LPT7",
  "LPT8",
  "LPT9",
]);

function isValidSandboxEntryName(name: string): boolean {
  const trimmed = name.trim();
  if (
    !trimmed ||
    trimmed !== name ||
    name === "." ||
    name === ".." ||
    name.endsWith(".") ||
    name.includes("/") ||
    name.includes("\\") ||
    name.includes(":") ||
    /[<>:"|?*\x00-\x1f\x7f-\x9f]/.test(name)
  ) {
    return false;
  }
  const stem = name.split(".")[0].trimEnd().toUpperCase();
  if (WINDOWS_RESERVED_BASENAMES.has(stem)) {
    return false;
  }
  return true;
}

export function sandboxCreateEntry(path: string, isDir: boolean): void {
  if (!isDir && hasTrailingDirSyntax(path)) {
    throw new Error("Target file path must not end with a path separator or directory segment.");
  }
  const normalized = normalizeSandboxPath(path);
  if (!validateVirtualRelativeSegments(normalized, SANDBOX_WORKSPACE_ROOT)) {
    throw new Error("The name must not contain a path or invalid characters.");
  }
  if (hasSandboxFileAncestor(normalized)) {
    throw new Error("Cannot create an entry inside an existing file.");
  }
  const parent = parentDir(normalized);
  if (!samePath(parent, SANDBOX_WORKSPACE_ROOT) && !hasSandboxDir(parent)) {
    throw new Error("Parent directory does not exist.");
  }
  const normKey = normalizePathKey(normalized);
  if (findSandboxKey(normalized) || hasSandboxDir(normalized)) {
    throw new Error("A file or folder with this name already exists.");
  }
  if (isDir) {
    sandboxDirs.add(normalized);
  } else {
    if (isXlsxPath(normalized) || !supportedFileKind(normalized)) {
      throw new Error("Unsupported file format in sample sandbox.");
    }
    sandboxFiles.set(normalized, "");
    modifiedSandboxKeys.add(normKey);
  }
}

export function sandboxRenameEntry(path: string, newName: string): string {
  if (!isValidSandboxEntryName(newName)) {
    throw new Error("The new name must not contain a path or invalid characters.");
  }
  const normalized = normalizeSandboxPath(path);
  if (
    samePath(normalized, SANDBOX_WORKSPACE_ROOT) ||
    !isPathInsideWorkspace(SANDBOX_WORKSPACE_ROOT, normalized) ||
    !validateVirtualRelativeSegments(normalized, SANDBOX_WORKSPACE_ROOT)
  ) {
    throw new Error("Cannot rename the workspace root or paths outside the sandbox workspace.");
  }
  const parent = normalized.split("/").slice(0, -1).join("/");
  const nextPath = `${parent}/${newName}`;
  const existingFileKey = findSandboxKey(normalized);
  const oldNorm = normalizePathKey(normalized);
  const nextNorm = normalizePathKey(nextPath);
  const isCaseOnly = oldNorm === nextNorm;

  if (existingFileKey) {
    if (hasTrailingDirSyntax(path)) {
      throw new Error("Target file path must not end with a path separator or directory segment.");
    }
    if (isXlsxPath(nextPath) || !supportedFileKind(nextPath)) {
      throw new Error("Unsupported file format in sample sandbox.");
    }
    if (!isCaseOnly && (findSandboxKey(nextPath) || hasSandboxDir(nextPath))) {
      throw new Error("A file or folder with this name already exists.");
    }
    const val = sandboxFiles.get(existingFileKey) ?? "";
    sandboxFiles.delete(existingFileKey);
    sandboxFiles.set(nextPath, val);
    modifiedSandboxKeys.add(oldNorm);
    modifiedSandboxKeys.add(nextNorm);
    return nextPath;
  }

  // Handle both explicit and implicit directories (e.g. created via sandboxWriteFile(".../implicit/a.md"))
  const matchingDir = [...sandboxDirs].find((d) => normalizePathKey(d) === oldNorm);
  const hasNested = hasSandboxDir(normalized);
  if (!matchingDir && !hasNested) {
    throw new Error("The target file or folder does not exist.");
  }
  if (!isCaseOnly && (findSandboxKey(nextPath) || hasSandboxDir(nextPath))) {
    throw new Error("A file or folder with this name already exists.");
  }
  const oldBase = (matchingDir ?? normalized).replaceAll("\\", "/");
  const movedDirs: string[] = [];
  for (const dir of [...sandboxDirs]) {
    if (isSameOrDescendantPath(oldBase, dir, true)) {
      sandboxDirs.delete(dir);
      movedDirs.push(rewriteMovedPath(dir, oldBase, nextPath, true));
    }
  }
  if (!movedDirs.some((dir) => samePath(dir, nextPath))) {
    movedDirs.push(nextPath);
  }
  for (const dir of movedDirs) {
    sandboxDirs.add(dir);
  }
  const movedFiles: Array<[string, string, string]> = [];
  for (const [fileKey, content] of [...sandboxFiles.entries()]) {
    if (isPathInsideWorkspace(oldBase, fileKey)) {
      const moved = rewriteMovedPath(fileKey, oldBase, nextPath, true);
      sandboxFiles.delete(fileKey);
      movedFiles.push([fileKey, moved, content]);
    }
  }
  for (const [oldKey, moved, content] of movedFiles) {
    sandboxFiles.set(moved, content);
    modifiedSandboxKeys.add(normalizePathKey(oldKey));
    modifiedSandboxKeys.add(normalizePathKey(moved));
  }
  return nextPath;
}

export function sandboxDeleteEntry(path: string): void {
  const normalized = normalizeSandboxPath(path);
  if (
    samePath(normalized, SANDBOX_WORKSPACE_ROOT) ||
    !isPathInsideWorkspace(SANDBOX_WORKSPACE_ROOT, normalized) ||
    !validateVirtualRelativeSegments(normalized, SANDBOX_WORKSPACE_ROOT)
  ) {
    throw new Error("Cannot delete the workspace root or paths outside the sandbox workspace.");
  }
  const existingKey = findSandboxKey(normalized);
  if (existingKey) {
    if (hasTrailingDirSyntax(path)) {
      throw new Error("Target file path must not end with a path separator or directory segment.");
    }
    sandboxFiles.delete(existingKey);
    modifiedSandboxKeys.add(normalizePathKey(existingKey));
    return;
  }
  if (!hasSandboxDir(normalized)) {
    throw new Error("The target file or folder does not exist.");
  }
  const norm = normalizePathKey(normalized);
  for (const dir of [...sandboxDirs]) {
    if (normalizePathKey(dir) === norm || normalizePathKey(dir).startsWith(`${norm}/`)) {
      sandboxDirs.delete(dir);
    }
  }
  for (const file of [...sandboxFiles.keys()]) {
    if (normalizePathKey(file).startsWith(`${norm}/`)) {
      sandboxFiles.delete(file);
      modifiedSandboxKeys.add(normalizePathKey(file));
    }
  }
}

export function sandboxSearchWorkspace(
  extensions: FileKind[],
  query: string,
  options?: Partial<SearchOptions>,
): SearchMatch[] {
  if (!query.trim()) return [];
  const { regex, error } = compileSearchRegex(query, options);
  if (error) {
    throw new Error(`Invalid regular expression: ${error}`);
  }
  if (!regex) return [];
  const allowed = new Set(extensions);
  const matches: SearchMatch[] = [];
  const sortedEntries = [...sandboxFiles.entries()].sort((a, b) =>
    a[0].toLowerCase().localeCompare(b[0].toLowerCase()),
  );
  for (const [path, content] of sortedEntries) {
    if (matches.length >= MAX_SANDBOX_SEARCH_RESULTS) break;
    if (isXlsxPath(path)) continue;
    const kind = supportedFileKind(path);
    if (!kind || !allowed.has(kind)) continue;
    const lines = content.split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      regex.lastIndex = 0;
      if (regex.test(lines[index])) {
        matches.push({ path, line: index + 1, text: lines[index] });
        if (matches.length >= MAX_SANDBOX_SEARCH_RESULTS) break;
      }
    }
  }
  return matches;
}
