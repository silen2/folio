<script setup lang="ts">
import { computed, ref } from "vue";

interface Token {
  kind: "key" | "str" | "num" | "bool" | "null" | "plain";
  text: string;
}

const SAMPLE_DATA = {
  app: {
    name: "Folio",
    version: "0.7.0",
    engine: "Tauri v2 + React",
  },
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
};

const PRESETS = [
  { label: "全部功能标题", expr: "$.items[*].title" },
  { label: "版本号", expr: "$.app.version" },
  { label: "第 2 条记录", expr: "$.items[1]" },
  { label: "JSON 特性", expr: "$.formats.json.features[*]" },
  { label: "特殊键名", expr: '$["special-key"]' },
  { label: "全部扩展名", expr: "$.formats[*].ext" },
];

const expression = ref("$.items[*].title");
const copied = ref(false);

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return val !== null && typeof val === "object" && !Array.isArray(val);
}

// Mirrors Folio's exact src/lib/json.ts evaluateJsonPath engine
function evaluateJsonPath(data: unknown, rawExpr: string) {
  const trimmed = rawExpr.trim();
  if (!trimmed.startsWith("$.") && !trimmed.startsWith("$[") && trimmed !== "$") {
    return { status: "idle" as const, message: "请输入以 $ 开头的 JSONPath 表达式（如 $.items[*].title）" };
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
      return { status: "error" as const, message: "JSONPath 语法无效，请检查点号、索引或引号配对。" };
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
    return { status: "error" as const, message: "JSONPath 语法无效，请检查点号、索引或引号配对。" };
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
      return { status: "empty" as const, message: "表达式语法正确，但当前数据中无匹配节点。" };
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

const result = computed(() => evaluateJsonPath(SAMPLE_DATA, expression.value));
const formattedSample = JSON.stringify(SAMPLE_DATA, null, 2);
const sampleTokens = tokenizeJson(formattedSample);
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
        <span>JSONPath 交互演练场</span>
        <span class="folio-widget-badge">同源解析引擎</span>
      </div>
      <span v-if="result.status === 'ok'" class="jp-status is-ok">
        <span class="jp-dot" />命中 {{ result.count }} 项
      </span>
      <span v-else-if="result.status === 'error'" class="jp-status is-error">
        <span class="jp-dot" />语法错误
      </span>
      <span v-else class="jp-status is-empty">
        <span class="jp-dot" />未匹配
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
          placeholder="输入 $.items[*].title 或点选下方常用表达式…"
          aria-label="JSONPath 表达式"
        />
        <button
          v-if="result.status === 'ok'"
          type="button"
          class="jp-copy-btn"
          @click="copyResult"
        >
          {{ copied ? "已复制 ✓" : "复制 JSON" }}
        </button>
      </div>
      <div class="jp-presets">
        <button
          v-for="preset in PRESETS"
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
        <div class="jp-pane-label">输入样例 · sample.json</div>
        <pre class="jp-code"><code><span v-for="(tok, idx) in sampleTokens" :key="idx" :class="tok.kind !== 'plain' ? `tok-${tok.kind}` : undefined">{{ tok.text }}</span></code></pre>
      </div>
      <div class="jp-pane">
        <div class="jp-pane-label">提取结果 · Live Output</div>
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
