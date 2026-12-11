<script setup lang="ts">
import { computed, ref } from "vue";
import { useData } from "vitepress";
import { resolveDocLang, type DocLang } from "../i18n";
import { FOLIO_VERSION } from "../version";

interface Token {
  kind: "key" | "str" | "num" | "bool" | "null" | "plain";
  text: string;
}

const SAMPLE_BY_LANG: Record<DocLang, Record<string, unknown>> = {
  zh: {
    app: { name: "Folio", version: FOLIO_VERSION, engine: "Tauri v2 + React" },
    formats: {
      markdown: { ext: ".md", features: ["三模式视图", "Mermaid", "KaTeX", "截图自动存图"] },
      json: { ext: ".json", features: ["格式化", "树形视图", "JSONPath", "导出 CSV"] },
      csv: { ext: ".csv", features: ["AG Grid 筛选", "列统计条", "导出筛选 CSV"] },
    },
    items: [
      { id: 1, title: "工作区热重载", category: "效率", enabled: true },
      { id: 2, title: "本地图片灯箱", category: "阅读", enabled: true },
      { id: 3, title: "盘古之白排版", category: "排版", enabled: true },
    ],
    "special-key": "带连字符的键名可用方括号引号读取",
  },
  en: {
    app: { name: "Folio", version: FOLIO_VERSION, engine: "Tauri v2 + React" },
    formats: {
      markdown: { ext: ".md", features: ["3 Views", "Mermaid", "KaTeX", "Auto-Save Screenshots"] },
      json: { ext: ".json", features: ["Format", "Tree View", "JSONPath", "Export CSV"] },
      csv: { ext: ".csv", features: ["AG Grid Filter", "Column Stats", "Filtered CSV Export"] },
    },
    items: [
      { id: 1, title: "Live Hot Reload", category: "Workflow", enabled: true },
      { id: 2, title: "Local Image Lightbox", category: "Reading", enabled: true },
      { id: 3, title: "CJK/Latin Auto-Space", category: "Typography", enabled: true },
    ],
    "special-key": "Hyphenated keys can be queried with bracket quotes",
  },
  ja: {
    app: { name: "Folio", version: FOLIO_VERSION, engine: "Tauri v2 + React" },
    formats: {
      markdown: { ext: ".md", features: ["3 ビュー", "Mermaid", "KaTeX", "スクショ自動保存"] },
      json: { ext: ".json", features: ["整形", "ツリー表示", "JSONPath", "CSV 書き出し"] },
      csv: { ext: ".csv", features: ["AG Grid 絞込", "列統計バー", "絞り込み CSV 出力"] },
    },
    items: [
      { id: 1, title: "外部変更リロード", category: "効率", enabled: true },
      { id: 2, title: "画像ライトボックス", category: "閲覧", enabled: true },
      { id: 3, title: "自動スペース調整", category: "組版", enabled: true },
    ],
    "special-key": "ハイフン付きキーは括弧と引用符で取得できます",
  },
  ko: {
    app: { name: "Folio", version: FOLIO_VERSION, engine: "Tauri v2 + React" },
    formats: {
      markdown: { ext: ".md", features: ["3가지 보기", "Mermaid", "KaTeX", "스크린샷 자동 저장"] },
      json: { ext: ".json", features: ["서식 정리", "트리 뷰", "JSONPath", "CSV 내보내기"] },
      csv: { ext: ".csv", features: ["AG Grid 필터", "열 통계 바", "필터 결과 CSV 출력"] },
    },
    items: [
      { id: 1, title: "워크스페이스 핫 리로드", category: "효율", enabled: true },
      { id: 2, title: "로컬 이미지 라이트박스", category: "읽기", enabled: true },
      { id: 3, title: "자동 띄어쓰기", category: "조판", enabled: true },
    ],
    "special-key": "하이픈이 있는 키는 대괄호 따옴표로 조회할 수 있습니다",
  },
};

const UI: Record<
  DocLang,
  {
    title: string;
    badge: string;
    matched: (n: number) => string;
    syntaxError: string;
    noMatch: string;
    placeholder: string;
    copy: string;
    copied: string;
    sampleLabel: string;
    outputLabel: string;
    idleMsg: string;
    errMsg: string;
    emptyMsg: string;
    presets: { label: string; expr: string }[];
  }
> = {
  zh: {
    title: "JSONPath 交互演练场",
    badge: "同源解析引擎",
    matched: (n) => `命中 ${n} 项`,
    syntaxError: "语法错误",
    noMatch: "未匹配",
    placeholder: "输入 $.items[*].title 或点选下方常用表达式…",
    copy: "复制 JSON",
    copied: "已复制 ✓",
    sampleLabel: "输入样例 · sample.json",
    outputLabel: "提取结果 · Live Output",
    idleMsg: "请输入以 $ 开头的 JSONPath 表达式（如 $.items[*].title）",
    errMsg: "JSONPath 语法无效，请检查点号、索引或引号配对。",
    emptyMsg: "表达式语法正确，但当前数据中无匹配节点。",
    presets: [
      { label: "全部功能标题", expr: "$.items[*].title" },
      { label: "版本号", expr: "$.app.version" },
      { label: "第 2 条记录", expr: "$.items[1]" },
      { label: "JSON 特性", expr: "$.formats.json.features[*]" },
      { label: "特殊键名", expr: '$["special-key"]' },
      { label: "全部扩展名", expr: "$.formats[*].ext" },
    ],
  },
  en: {
    title: "Interactive JSONPath Playground",
    badge: "Same Engine as Folio",
    matched: (n) => `${n} matched`,
    syntaxError: "Syntax Error",
    noMatch: "No Match",
    placeholder: "Enter $.items[*].title or click a preset below…",
    copy: "Copy JSON",
    copied: "Copied ✓",
    sampleLabel: "Input · sample.json",
    outputLabel: "Live Output",
    idleMsg: "Start your expression with $ (for example: $.items[*].title).",
    errMsg: "Invalid JSONPath syntax. Check dots, array indices, or quotes.",
    emptyMsg: "Valid expression, but no nodes matched in the sample data.",
    presets: [
      { label: "All Item Titles", expr: "$.items[*].title" },
      { label: "App Version", expr: "$.app.version" },
      { label: "Second Item", expr: "$.items[1]" },
      { label: "JSON Features", expr: "$.formats.json.features[*]" },
      { label: "Hyphenated Key", expr: '$["special-key"]' },
      { label: "All Extensions", expr: "$.formats[*].ext" },
    ],
  },
  ja: {
    title: "JSONPath インタラクティブ試算",
    badge: "アプリ同源エンジン",
    matched: (n) => `${n} 件一致`,
    syntaxError: "構文エラー",
    noMatch: "一致なし",
    placeholder: "$.items[*].title を入力、または下の例をクリック…",
    copy: "JSON をコピー",
    copied: "コピー済み ✓",
    sampleLabel: "サンプル入力 · sample.json",
    outputLabel: "抽出結果 · Live Output",
    idleMsg: "$ から始まる JSONPath 式を入力してください（例: $.items[*].title）。",
    errMsg: "JSONPath 構文が無効です。ドット・添字・引用符を確認してください。",
    emptyMsg: "構文は有効ですが、一致するノードがありません。",
    presets: [
      { label: "全項目タイトル", expr: "$.items[*].title" },
      { label: "バージョン", expr: "$.app.version" },
      { label: "2 件目の要素", expr: "$.items[1]" },
      { label: "JSON の機能", expr: "$.formats.json.features[*]" },
      { label: "特殊キー名", expr: '$["special-key"]' },
      { label: "全拡張子", expr: "$.formats[*].ext" },
    ],
  },
  ko: {
    title: "JSONPath 인터랙티브 플레이그라운드",
    badge: "앱 동일 엔진",
    matched: (n) => `${n}건 일치`,
    syntaxError: "구문 오류",
    noMatch: "일치 없음",
    placeholder: "$.items[*].title 입력 또는 아래 프리셋 클릭…",
    copy: "JSON 복사",
    copied: "복사됨 ✓",
    sampleLabel: "샘플 입력 · sample.json",
    outputLabel: "실시간 결과 · Live Output",
    idleMsg: "$로 시작하는 JSONPath 식을 입력하세요(예: $.items[*].title).",
    errMsg: "JSONPath 구문이 올바르지 않습니다. 점(.), 인덱스, 따옴표를 확인하세요.",
    emptyMsg: "구문은 올바르지만 일치하는 노드가 없습니다.",
    presets: [
      { label: "전체 항목 제목", expr: "$.items[*].title" },
      { label: "앱 버전", expr: "$.app.version" },
      { label: "2번째 항목", expr: "$.items[1]" },
      { label: "JSON 기능", expr: "$.formats.json.features[*]" },
      { label: "특수 키 이름", expr: '$["special-key"]' },
      { label: "전체 확장자", expr: "$.formats[*].ext" },
    ],
  },
};

const { lang } = useData();
const docLang = computed(() => resolveDocLang(lang.value));
const t = computed(() => UI[docLang.value]);
const sampleData = computed(() => SAMPLE_BY_LANG[docLang.value]);

const expression = ref("$.items[*].title");
const copied = ref(false);

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return val !== null && typeof val === "object" && !Array.isArray(val);
}

function evaluateJsonPath(data: unknown, rawExpr: string) {
  const trimmed = rawExpr.trim();
  if (!trimmed.startsWith("$.") && !trimmed.startsWith("$[") && trimmed !== "$") {
    return { status: "idle" as const, message: t.value.idleMsg };
  }
  if (trimmed === "$") {
    return { status: "ok" as const, value: data, count: 1 };
  }

  const tokenPattern = /\.([A-Za-z0-9_$\-\u4e00-\u9fa5]+)|\[(\*|\d+|"[^"]*"|'[^']*')\]/g;
  type Segment = { kind: "key"; key: string } | { kind: "index"; index: number } | { kind: "wildcard" };
  const segments: Segment[] = [];
  let cursor = 1;
  let match: RegExpExecArray | null;
  tokenPattern.lastIndex = 1;

  while ((match = tokenPattern.exec(trimmed)) !== null) {
    if (match.index !== cursor) {
      return { status: "error" as const, message: t.value.errMsg };
    }
    if (match[1] !== undefined) {
      segments.push({ kind: "key", key: match[1] });
    } else if (match[2] === "*") {
      segments.push({ kind: "wildcard" });
    } else if (/^\d+$/.test(match[2])) {
      segments.push({ kind: "index", index: Number.parseInt(match[2], 10) });
    } else {
      segments.push({ kind: "key", key: match[2].slice(1, -1) });
    }
    cursor = match.index + match[0].length;
  }

  if (cursor !== trimmed.length || segments.length === 0) {
    return { status: "error" as const, message: t.value.errMsg };
  }

  let current: unknown[] = [data];
  let usedWildcard = false;

  for (const seg of segments) {
    const next: unknown[] = [];
    for (const node of current) {
      if (seg.kind === "wildcard") {
        usedWildcard = true;
        if (Array.isArray(node)) next.push(...node);
        else if (isPlainRecord(node)) next.push(...Object.values(node));
      } else if (seg.kind === "index") {
        if (Array.isArray(node) && seg.index >= 0 && seg.index < node.length) {
          next.push(node[seg.index]);
        }
      } else if (isPlainRecord(node) && Object.prototype.hasOwnProperty.call(node, seg.key)) {
        next.push(node[seg.key]);
      }
    }
    current = next;
    if (current.length === 0) {
      return { status: "empty" as const, message: t.value.emptyMsg };
    }
  }

  const value = usedWildcard ? current : current[0];
  return { status: "ok" as const, value, count: current.length };
}

function tokenizeJson(jsonText: string): Token[] {
  const tokens: Token[] = [];
  const re = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false)\b|\bnull\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(jsonText)) !== null) {
    if (m.index > last) {
      tokens.push({ kind: "plain", text: jsonText.slice(last, m.index) });
    }
    if (m[1] !== undefined) {
      if (m[2]) {
        tokens.push({ kind: "key", text: m[1] });
        tokens.push({ kind: "plain", text: m[2] });
      } else {
        tokens.push({ kind: "str", text: m[1] });
      }
    } else if (m[3] !== undefined) {
      tokens.push({ kind: "bool", text: m[0] });
    } else if (m[0] === "null") {
      tokens.push({ kind: "null", text: m[0] });
    } else {
      tokens.push({ kind: "num", text: m[0] });
    }
    last = re.lastIndex;
  }
  if (last < jsonText.length) {
    tokens.push({ kind: "plain", text: jsonText.slice(last) });
  }
  return tokens;
}

const result = computed(() => evaluateJsonPath(sampleData.value, expression.value));
const sampleTokens = computed(() => tokenizeJson(JSON.stringify(sampleData.value, null, 2)));
const formattedResult = computed(() =>
  result.value.status === "ok" ? JSON.stringify(result.value.value, null, 2) : "",
);
const resultTokens = computed(() =>
  formattedResult.value ? tokenizeJson(formattedResult.value) : [],
);

async function copyResult() {
  if (!formattedResult.value || typeof navigator === "undefined" || !navigator.clipboard) return;
  try {
    await navigator.clipboard.writeText(formattedResult.value);
    copied.value = true;
    setTimeout(() => {
      copied.value = false;
    }, 1500);
  } catch {
    // ignore clipboard errors
  }
}
</script>

<template>
  <div class="folio-widget jsonpath-playground">
    <div class="folio-widget-header">
      <div class="folio-widget-title">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: var(--vp-c-brand-1)">
          <polyline points="16 18 22 12 16 6" />
          <polyline points="8 6 2 12 8 18" />
        </svg>
        <span>{{ t.title }}</span>
        <span class="folio-widget-badge">{{ t.badge }}</span>
      </div>
      <span v-if="result.status === 'ok'" class="jp-status is-ok">
        <span class="jp-dot" />{{ t.matched(result.count) }}
      </span>
      <span v-else-if="result.status === 'error'" class="jp-status is-error">
        <span class="jp-dot" />{{ t.syntaxError }}
      </span>
      <span v-else class="jp-status is-empty">
        <span class="jp-dot" />{{ t.noMatch }}
      </span>
    </div>

    <div class="jp-controls">
      <div class="jp-input-row">
        <span class="jp-prefix">QUERY</span>
        <input
          v-model="expression"
          type="text"
          class="jp-input"
          spellcheck="false"
          :placeholder="t.placeholder"
          aria-label="JSONPath"
        />
        <button
          v-if="result.status === 'ok'"
          type="button"
          class="jp-copy-btn"
          @click="copyResult"
        >
          {{ copied ? t.copied : t.copy }}
        </button>
      </div>
      <div class="jp-presets">
        <button
          v-for="preset in t.presets"
          :key="preset.expr"
          type="button"
          :class="['jp-preset-chip', { 'is-active': expression === preset.expr }]"
          @click="expression = preset.expr"
        >
          <span>{{ preset.label }}</span>
          <code>{{ preset.expr }}</code>
        </button>
      </div>
    </div>

    <div class="jp-panes">
      <div class="jp-pane">
        <div class="jp-pane-label">{{ t.sampleLabel }}</div>
        <pre class="jp-code"><code><span v-for="(tok, idx) in sampleTokens" :key="idx" :class="tok.kind !== 'plain' ? `tok-${tok.kind}` : undefined">{{ tok.text }}</span></code></pre>
      </div>
      <div class="jp-pane">
        <div class="jp-pane-label">{{ t.outputLabel }}</div>
        <pre v-if="result.status === 'ok'" class="jp-code"><code><span v-for="(tok, idx) in resultTokens" :key="idx" :class="tok.kind !== 'plain' ? `tok-${tok.kind}` : undefined">{{ tok.text }}</span></code></pre>
        <div v-else class="jp-message">{{ result.message }}</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.jp-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  padding: 3px 10px;
  border-radius: 999px;
}

.jp-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: currentColor;
}

.jp-status.is-ok {
  color: #047857;
  background: rgba(16, 185, 129, 0.13);
}

.dark .jp-status.is-ok {
  color: #6ee7b7;
}

.jp-status.is-error {
  color: #dc2626;
  background: rgba(220, 38, 38, 0.12);
}

.dark .jp-status.is-error {
  color: #fca5a5;
}

.jp-status.is-empty {
  color: #b45309;
  background: rgba(217, 119, 6, 0.13);
}

.dark .jp-status.is-empty {
  color: #fcd34d;
}

.jp-controls {
  padding: 14px 18px;
  border-bottom: 1px solid var(--folio-border);
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.jp-input-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.jp-prefix {
  font-family: var(--vp-font-family-mono);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: var(--vp-c-brand-1);
  padding: 7px 10px;
  border-radius: 9px;
  background: var(--vp-c-brand-soft);
  flex-shrink: 0;
}

.jp-input {
  flex: 1;
  min-width: 0;
  height: 38px;
  padding: 0 13px;
  border-radius: 10px;
  border: 1px solid var(--folio-border);
  background: var(--folio-surface-2);
  color: var(--vp-c-text-1);
  font-family: var(--vp-font-family-mono);
  font-size: 13px;
  outline: none;
  transition: border-color 150ms ease, box-shadow 150ms ease;
}

.jp-input:focus {
  border-color: var(--vp-c-brand-1);
  background: var(--folio-surface);
  box-shadow: 0 0 0 3px var(--vp-c-brand-soft);
}

.jp-copy-btn {
  height: 36px;
  padding: 0 14px;
  border-radius: 9px;
  border: 1px solid var(--folio-border);
  background: var(--folio-surface);
  color: var(--vp-c-text-1);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  flex-shrink: 0;
  transition: all 150ms ease;
}

.jp-copy-btn:hover {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
}

.jp-presets {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.jp-preset-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-radius: 8px;
  border: 1px solid var(--folio-border);
  background: var(--folio-surface-2);
  color: var(--vp-c-text-2);
  font-size: 12px;
  cursor: pointer;
  transition: all 150ms var(--folio-ease);
}

.jp-preset-chip code {
  font-size: 11.5px;
  color: var(--vp-c-brand-1);
  background: transparent;
  border: none;
  padding: 0;
}

.jp-preset-chip.is-active,
.jp-preset-chip:hover {
  border-color: color-mix(in srgb, var(--vp-c-brand-1) 45%, transparent);
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-text-1);
}

.jp-panes {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
}

.jp-pane {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.jp-pane + .jp-pane {
  border-left: 1px solid var(--folio-border);
}

.jp-pane-label {
  padding: 9px 16px;
  font-size: 11.5px;
  font-weight: 650;
  color: var(--vp-c-text-3);
  background: var(--folio-surface-2);
  border-bottom: 1px solid var(--folio-border);
}

.jp-code {
  margin: 0;
  padding: 16px;
  font-family: var(--vp-font-family-mono);
  font-size: 12.2px;
  line-height: 1.62;
  color: var(--vp-c-text-2);
  overflow: auto;
  max-height: 290px;
  background: transparent;
}

.jp-code .tok-key {
  color: var(--folio-syn-key);
  font-weight: 600;
}

.jp-code .tok-str {
  color: var(--folio-syn-str);
}

.jp-code .tok-num {
  color: var(--folio-syn-num);
}

.jp-code .tok-bool {
  color: var(--folio-syn-bool);
  font-weight: 600;
}

.jp-code .tok-null {
  color: var(--folio-syn-null);
  font-style: italic;
}

.jp-message {
  padding: 28px 18px;
  font-size: 13px;
  color: var(--vp-c-text-2);
}

@media (max-width: 640px) {
  .jp-pane + .jp-pane {
    border-left: none;
    border-top: 1px solid var(--folio-border);
  }
}
</style>
