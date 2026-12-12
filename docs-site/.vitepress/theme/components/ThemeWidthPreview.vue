<script setup lang="ts">
import { computed, ref } from "vue";
import { useData } from "vitepress";
import { resolveDocLang, type DocLang } from "../i18n";
import { FOLIO_VERSION, FOLIO_VERSION_TAG } from "../version";

type DemoTheme = "light" | "paper" | "dark";
type DemoWidth = "default" | "wide" | "full";
type DemoTab = "md" | "json" | "csv";

const props = withDefaults(
  defineProps<{
    showcase?: boolean;
  }>(),
  { showcase: false },
);

const { lang } = useData();
const docLang = computed(() => resolveDocLang(lang.value));

const UI = {
  zh: {
    liveLabel: "实时交互预览",
    liveHint: "点击标签页、主题、页宽或复选框体验",
    themes: { light: "纯净白", paper: "暖纸白", dark: "深邃暗" },
    widths: { default: "默认", wide: "较宽", full: "全宽" },
    starred: "收藏文档",
    workspace: "工作区 · folio-notes",
    sidebarFixed: "侧边栏比例恒定",
    modeMd: "阅读模式",
    modeJson: "树形 · JSONPath",
    modeCsv: "AG Grid 表格",
    mdTitle: "极简排版，专注内容本身",
    mdBody1: "Folio 为本地 Markdown、JSON、CSV 与纯文本打造无干扰的原生阅读体验。切换主题时界面平滑过渡；调整页宽与 ",
    mdBody2: " 正文缩放时，四周工具栏与侧边栏始终保持精致紧凑。",
    task1: "点击复选框直接回写源码任务状态",
    task2: "按 Ctrl+V 粘贴截图自动保存至 ./assets/",
    csvHeaders: ["模块", "月活跃次数", "响应耗时", "状态"],
    csvRows: [
      { name: "Markdown 阅读器", users: 4280, latency: "12ms", status: "稳定" },
      { name: "JSONPath 查询", users: 3150, latency: "4ms", status: "稳定" },
      { name: "CSV 列统计条", users: 2890, latency: "8ms", status: "稳定" },
      { name: "静默自动更新", users: 2160, latency: "后台", status: FOLIO_VERSION_TAG },
    ],
    statsLabel: "列统计 · 月活跃次数",
    statsRows: "行",
    statsNonEmpty: "非空",
    statsSum: "求和",
    statsAvg: "均值",
    statusLeft: "UTF-8 · 本地工作区已监听",
  },
  en: {
    liveLabel: "Live Interactive Preview",
    liveHint: "Click tabs, themes, page widths, or checkboxes",
    themes: { light: "Pure White", paper: "Warm Paper", dark: "Deep Dark" },
    widths: { default: "Default", wide: "Wide", full: "Full" },
    starred: "Starred",
    workspace: "Workspace · folio-notes",
    sidebarFixed: "Sidebar stays fixed",
    modeMd: "Preview",
    modeJson: "Tree · JSONPath",
    modeCsv: "AG Grid Table",
    mdTitle: "Calm typography built for focus",
    mdBody1: "Folio brings crisp local reading to Markdown, JSON, CSV, and plain text. Themes transition smoothly, while page width and ",
    mdBody2: " body zoom scale only your content — keeping chrome compact.",
    task1: "Click checkboxes in Preview to update Markdown source",
    task2: "Press Ctrl+V to auto-save clipboard screenshots into ./assets/",
    csvHeaders: ["Module", "Monthly Uses", "Latency", "Status"],
    csvRows: [
      { name: "Markdown Reader", users: 4280, latency: "12ms", status: "Stable" },
      { name: "JSONPath Query", users: 3150, latency: "4ms", status: "Stable" },
      { name: "CSV Column Stats", users: 2890, latency: "8ms", status: "Stable" },
      { name: "Silent Updater", users: 2160, latency: "Quiet", status: FOLIO_VERSION_TAG },
    ],
    statsLabel: "Column Stats · Monthly Uses",
    statsRows: "Rows",
    statsNonEmpty: "Non-empty",
    statsSum: "Sum",
    statsAvg: "Avg",
    statusLeft: "UTF-8 · Watching local workspace",
  },
  ja: {
    liveLabel: "リアルタイム体験プレビュー",
    liveHint: "タブ・テーマ・本文幅・チェックボックスを操作できます",
    themes: { light: "ピュアホワイト", paper: "ウォームペーパー", dark: "ディープダーク" },
    widths: { default: "標準", wide: "ワイド", full: "全幅" },
    starred: "お気に入り",
    workspace: "ワークスペース · folio-notes",
    sidebarFixed: "サイドバー固定比率",
    modeMd: "閲覧モード",
    modeJson: "ツリー · JSONPath",
    modeCsv: "AG Grid テーブル",
    mdTitle: "内容に集中できるミニマル組版",
    mdBody1: "ローカルの Markdown・JSON・CSV・テキストに快適な閲覧体験を提供。テーマ切替は滑らかに移行し、ページ幅や ",
    mdBody2: " 本文ズームは本文のみを拡大縮小します。",
    task1: "閲覧モードでチェックボックスを直接トグルしてソースへ反映",
    task2: "Ctrl+V でクリップボード画像を ./assets/ へ自動保存",
    csvHeaders: ["機能", "月間利用回数", "応答速度", "状態"],
    csvRows: [
      { name: "Markdown リーダー", users: 4280, latency: "12ms", status: "安定" },
      { name: "JSONPath 抽出", users: 3150, latency: "4ms", status: "安定" },
      { name: "CSV 列統計バー", users: 2890, latency: "8ms", status: "安定" },
      { name: "サイレント更新", users: 2160, latency: "自動", status: FOLIO_VERSION_TAG },
    ],
    statsLabel: "列統計 · 月間利用回数",
    statsRows: "行",
    statsNonEmpty: "非空",
    statsSum: "合計",
    statsAvg: "平均",
    statusLeft: "UTF-8 · ローカル変更を監視中",
  },
  ko: {
    liveLabel: "실시간 인터랙티브 미리보기",
    liveHint: "탭, 테마, 페이지 너비, 체크박스를 직접 눌러보세요",
    themes: { light: "퓨어 화이트", paper: "웜 페이퍼", dark: "딥 다크" },
    widths: { default: "기본", wide: "넓게", full: "전체" },
    starred: "즐겨찾기",
    workspace: "워크스페이스 · folio-notes",
    sidebarFixed: "사이드바 비율 고정",
    modeMd: "읽기 모드",
    modeJson: "트리 · JSONPath",
    modeCsv: "AG Grid 테이블",
    mdTitle: "콘텐츠에 집중하는 미니멀 조판",
    mdBody1: "로컬 Markdown, JSON, CSV, 텍스트를 깔끔하게 읽고 편집하세요. 테마는 부드럽게 전환되며 페이지 너비와 ",
    mdBody2: " 본문 확대/축소는 주변 도구 모음 없이 본문에만 적용됩니다.",
    task1: "읽기 모드에서 체크박스를 클릭해 소스에 즉시 반영",
    task2: "Ctrl+V로 클립보드 스크린샷을 ./assets/에 자동 저장",
    csvHeaders: ["모듈", "월간 사용량", "응답 속도", "상태"],
    csvRows: [
      { name: "Markdown 리더", users: 4280, latency: "12ms", status: "안정" },
      { name: "JSONPath 쿼리", users: 3150, latency: "4ms", status: "안정" },
      { name: "CSV 열 통계 바", users: 2890, latency: "8ms", status: "안정" },
      { name: "자동 무음 업데이트", users: 2160, latency: "백그라운드", status: FOLIO_VERSION_TAG },
    ],
    statsLabel: "열 통계 · 월간 사용량",
    statsRows: "행",
    statsNonEmpty: "값 있음",
    statsSum: "합계",
    statsAvg: "평균",
    statusLeft: "UTF-8 · 로컬 워크스페이스 감시 중",
  },
} satisfies Record<DocLang, unknown>;

const t = computed(() => UI[docLang.value]);

const theme = ref<DemoTheme>("light");
const pageWidth = ref<DemoWidth>("default");
const zoom = ref(100);
const activeTab = ref<DemoTab>("md");
const sidebarOpen = ref(true);
const task1 = ref(true);
const task2 = ref(false);

const THEME_IDS: { id: DemoTheme; dot: string }[] = [
  { id: "light", dot: "#ffffff" },
  { id: "paper", dot: "#f6efe2" },
  { id: "dark", dot: "#151923" },
];

const WIDTH_META: { id: DemoWidth; maxWidth: string }[] = [
  { id: "default", maxWidth: "440px" },
  { id: "wide", maxWidth: "600px" },
  { id: "full", maxWidth: "100%" },
];

const TABS: { id: DemoTab; name: string; badge: string; folder: string }[] = [
  { id: "md", name: "README.md", badge: "MD", folder: "docs" },
  { id: "json", name: "config.json", badge: "JSON", folder: "settings" },
  { id: "csv", name: "metrics.csv", badge: "CSV", folder: "data" },
];

const activeTabMeta = computed(() => TABS.find((item) => item.id === activeTab.value) ?? TABS[0]);

function stepZoom(delta: number) {
  zoom.value = Math.min(130, Math.max(80, zoom.value + delta));
}
</script>

<template>
  <div :class="['folio-sim-shell', { 'is-showcase': props.showcase }]">
    <div class="sim-controls-bar">
      <div class="sim-controls-left">
        <span class="sim-live-dot" aria-hidden="true" />
        <span class="sim-controls-label">{{ t.liveLabel }}</span>
        <span class="sim-controls-hint">{{ t.liveHint }}</span>
      </div>

      <div class="sim-controls-right">
        <div class="sim-seg" role="group">
          <button
            v-for="item in THEME_IDS"
            :key="item.id"
            type="button"
            :class="['sim-seg-btn', { 'is-active': theme === item.id }]"
            @click="theme = item.id"
          >
            <span class="sim-swatch-dot" :style="{ background: item.dot }" />
            <span>{{ t.themes[item.id] }}</span>
          </button>
        </div>

        <div v-if="activeTab === 'md'" class="sim-seg" role="group">
          <button
            v-for="item in WIDTH_META"
            :key="item.id"
            type="button"
            :class="['sim-seg-btn', { 'is-active': pageWidth === item.id }]"
            @click="pageWidth = item.id"
          >
            {{ t.widths[item.id] }}
          </button>
        </div>

        <div class="sim-seg" role="group">
          <button type="button" class="sim-seg-btn sim-icon-step" @click="stepZoom(-10)">−</button>
          <button type="button" class="sim-seg-btn sim-zoom-readout" @click="zoom = 100">
            {{ zoom }}%
          </button>
          <button type="button" class="sim-seg-btn sim-icon-step" @click="stepZoom(10)">+</button>
        </div>
      </div>
    </div>

    <div :class="['sim-window', `is-${theme}`]">
      <div class="sim-titlebar">
        <div class="sim-titlebar-left">
          <button
            type="button"
            class="sim-sidebar-toggle"
            @click="sidebarOpen = !sidebarOpen"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <path d="M9 3v18" />
            </svg>
          </button>

          <div class="sim-tabs" role="tablist">
            <button
              v-for="tab in TABS"
              :key="tab.id"
              type="button"
              role="tab"
              :aria-selected="activeTab === tab.id"
              :class="['sim-tab', { 'is-active': activeTab === tab.id }]"
              @click="activeTab = tab.id"
            >
              <span :class="['sim-tab-dot', `is-${tab.id}`]" />
              <span>{{ tab.name }}</span>
            </button>
          </div>
        </div>

        <div class="sim-win-controls" aria-hidden="true">
          <span class="sim-win-btn">─</span>
          <span class="sim-win-btn">□</span>
          <span class="sim-win-btn is-close">×</span>
        </div>
      </div>

      <div class="sim-body">
        <aside :class="['sim-sidebar-drawer', { 'is-collapsed': !sidebarOpen }]">
          <div class="sim-sidebar-inner">
            <div class="sim-section-label">{{ t.starred }}</div>
            <button
              type="button"
              :class="['sim-tree-row', { 'is-active': activeTab === 'md' }]"
              @click="activeTab = 'md'"
            >
              <span class="sim-star">★</span>
              <span>README.md</span>
            </button>

            <div class="sim-section-label" style="margin-top: 12px">{{ t.workspace }}</div>
            <button
              v-for="tab in TABS"
              :key="tab.id"
              type="button"
              :class="['sim-tree-row', { 'is-active': activeTab === tab.id }]"
              @click="activeTab = tab.id"
            >
              <span :class="['sim-ext-tag', `is-${tab.id}`]">{{ tab.badge }}</span>
              <span>{{ tab.name }}</span>
            </button>

            <div class="sim-sidebar-footer">
              <span>{{ t.sidebarFixed }}</span>
              <kbd class="sim-mini-kbd">Ctrl+P</kbd>
            </div>
          </div>
        </aside>

        <div class="sim-canvas">
          <div class="sim-doc-header">
            <div class="sim-breadcrumb">
              <span>{{ activeTabMeta.folder }}</span>
              <span class="sim-sep">/</span>
              <strong>{{ activeTabMeta.name }}</strong>
            </div>
            <div class="sim-doc-pills">
              <span v-if="activeTab === 'md'" class="sim-mode-pill">{{ t.modeMd }}</span>
              <span v-else-if="activeTab === 'json'" class="sim-mode-pill is-json">{{ t.modeJson }}</span>
              <span v-else class="sim-mode-pill is-csv">{{ t.modeCsv }}</span>
              <span class="sim-menu-dots" aria-hidden="true">⋯</span>
            </div>
          </div>

          <div v-if="activeTab === 'md'" class="sim-progress-track" aria-hidden="true">
            <div class="sim-progress-fill" />
          </div>

          <div v-if="activeTab === 'md'" class="sim-doc-viewport">
            <article
              class="sim-md-article"
              :style="{
                maxWidth: WIDTH_META.find((w) => w.id === pageWidth)?.maxWidth,
                fontSize: `${(13.5 * zoom) / 100}px`,
              }"
            >
              <div class="sim-fm-card">
                <span class="sim-fm-label">YAML</span>
                <span class="sim-fm-kv"><b>version</b> {{ FOLIO_VERSION }}</span>
                <span class="sim-fm-kv"><b>theme</b> {{ t.themes[theme] }}</span>
                <span class="sim-fm-tag">local-first</span>
              </div>

              <h4>{{ t.mdTitle }}</h4>
              <p>
                {{ t.mdBody1 }}<code>{{ zoom }}%</code>{{ t.mdBody2 }}
              </p>

              <div class="sim-tasks">
                <label class="sim-task-item">
                  <input v-model="task1" type="checkbox" />
                  <span :class="{ 'is-checked': task1 }">{{ t.task1 }}</span>
                </label>
                <label class="sim-task-item">
                  <input v-model="task2" type="checkbox" />
                  <span :class="{ 'is-checked': task2 }">{{ t.task2 }}</span>
                </label>
              </div>
            </article>
          </div>

          <div v-else-if="activeTab === 'json'" class="sim-doc-viewport">
            <div class="sim-json-wrap" :style="{ fontSize: `${(12.5 * zoom) / 100}px` }">
              <div class="sim-jp-bar">
                <span class="sim-jp-chip">JSONPath</span>
                <code>$.formats[*].ext</code>
                <span class="sim-jp-result">→ [".md", ".json", ".csv", ".txt"]</span>
              </div>
              <div class="sim-json-tree">
                <div class="sim-jline"><span class="jk">"product"</span>: <span class="js">"Folio"</span>,</div>
                <div class="sim-jline"><span class="jk">"version"</span>: <span class="js">"{{ FOLIO_VERSION }}"</span>,</div>
                <div class="sim-jline"><span class="jk">"silentUpdater"</span>: <span class="jb">true</span>,</div>
                <div class="sim-jline"><span class="jk">"maxImageMB"</span>: <span class="jn">20</span>,</div>
                <div class="sim-jline">
                  <span class="jk">"formats"</span>: [
                  <span class="js">".md"</span>, <span class="js">".json"</span>, <span class="js">".csv"</span>, <span class="js">".txt"</span>
                  ]
                </div>
              </div>
            </div>
          </div>

          <div v-else class="sim-doc-viewport is-csv-view">
            <div class="sim-csv-table-wrap" :style="{ fontSize: `${(12.5 * zoom) / 100}px` }">
              <table class="sim-csv-table">
                <thead>
                  <tr>
                    <th v-for="head in t.csvHeaders" :key="head">{{ head }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in t.csvRows" :key="row.name">
                    <td>{{ row.name }}</td>
                    <td class="is-num">{{ row.users.toLocaleString("en-US") }}</td>
                    <td class="is-mono">{{ row.latency }}</td>
                    <td><span class="sim-csv-badge">{{ row.status }}</span></td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div class="sim-csv-stats">
              <span><b>{{ t.statsLabel }}</b></span>
              <span>{{ t.statsRows }} <b>4</b></span>
              <span>{{ t.statsNonEmpty }} <b>4</b></span>
              <span>{{ t.statsSum }} <b>12,480</b></span>
              <span>{{ t.statsAvg }} <b>3,120</b></span>
            </div>
          </div>

          <div class="sim-statusbar">
            <span>{{ t.statusLeft }}</span>
            <div class="sim-status-right">
              <span v-if="zoom !== 100" class="sim-status-zoom">{{ zoom }}%</span>
              <span>Folio {{ FOLIO_VERSION_TAG }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.folio-sim-shell {
  margin: 24px 0 28px;
}

.folio-sim-shell.is-showcase {
  margin: 0;
}

.sim-controls-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.sim-controls-left {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
}

.sim-live-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: #10b981;
  box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.2);
}

.sim-controls-label {
  font-weight: 650;
  color: var(--vp-c-text-1);
}

.sim-controls-hint {
  color: var(--vp-c-text-3);
}

.sim-controls-right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.sim-seg {
  display: inline-flex;
  align-items: center;
  padding: 3px;
  border-radius: 10px;
  border: 1px solid var(--folio-border);
  background: var(--folio-surface-2);
  gap: 2px;
}

.sim-seg-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--vp-c-text-2);
  font-size: 12px;
  font-weight: 550;
  cursor: pointer;
  transition: all 150ms var(--folio-ease);
}

.sim-seg-btn:hover {
  color: var(--vp-c-text-1);
}

.sim-seg-btn.is-active {
  background: var(--folio-surface);
  color: var(--vp-c-brand-1);
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08), 0 0 0 1px var(--folio-border);
}

.sim-swatch-dot {
  width: 9px;
  height: 9px;
  border-radius: 999px;
  border: 1px solid rgba(15, 23, 42, 0.22);
}

.sim-icon-step {
  padding: 4px 8px;
  font-weight: 700;
}

.sim-zoom-readout {
  min-width: 46px;
  justify-content: center;
  font-family: var(--vp-font-family-mono);
  color: var(--vp-c-text-1);
}

.sim-window {
  border-radius: 16px;
  overflow: hidden;
  border: 1px solid var(--sim-border);
  box-shadow: var(--folio-shadow-lg);
  background: var(--sim-shell);
  color: var(--sim-text);
  transition: background-color 220ms ease, color 220ms ease, border-color 220ms ease;
}

.sim-window.is-light {
  --sim-shell: #f1f4f9;
  --sim-canvas: #ffffff;
  --sim-surface: #f7f9fc;
  --sim-text: #0f172a;
  --sim-muted: #556074;
  --sim-border: rgba(15, 23, 42, 0.1);
  --sim-accent: #2563eb;
  --sim-accent-soft: rgba(37, 99, 235, 0.1);
  --sim-code-bg: #f3f6fb;
  --sim-syn-key: #1d4ed8;
  --sim-syn-str: #047857;
  --sim-syn-num: #b45309;
  --sim-syn-bool: #7c3aed;
}

.sim-window.is-paper {
  --sim-shell: #efe8da;
  --sim-canvas: #faf6ec;
  --sim-surface: #f4eee1;
  --sim-text: #2c241b;
  --sim-muted: #6c5f50;
  --sim-border: rgba(82, 58, 28, 0.12);
  --sim-accent: #b45309;
  --sim-accent-soft: rgba(180, 83, 9, 0.12);
  --sim-code-bg: #f1eadb;
  --sim-syn-key: #1e40af;
  --sim-syn-str: #065f46;
  --sim-syn-num: #9a3412;
  --sim-syn-bool: #6d28d9;
}

.sim-window.is-dark {
  --sim-shell: #0e1118;
  --sim-canvas: #151923;
  --sim-surface: #1b202d;
  --sim-text: #eef2f8;
  --sim-muted: #94a3b8;
  --sim-border: rgba(255, 255, 255, 0.09);
  --sim-accent: #60a5fa;
  --sim-accent-soft: rgba(96, 165, 250, 0.16);
  --sim-code-bg: #1e2535;
  --sim-syn-key: #93c5fd;
  --sim-syn-str: #6ee7b7;
  --sim-syn-num: #fcd34d;
  --sim-syn-bool: #c4b5fd;
}

.sim-titlebar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 40px;
  padding: 0 10px;
  background: var(--sim-shell);
  border-bottom: 1px solid var(--sim-border);
}

.sim-titlebar-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.sim-sidebar-toggle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 7px;
  border: none;
  background: transparent;
  color: var(--sim-muted);
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease;
}

.sim-sidebar-toggle:hover {
  background: var(--sim-accent-soft);
  color: var(--sim-accent);
}

.sim-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
}

.sim-tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 30px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--sim-muted);
  font-size: 12px;
  font-weight: 550;
  cursor: pointer;
  transition: all 150ms ease;
}

.sim-tab:hover {
  color: var(--sim-text);
  background: color-mix(in srgb, var(--sim-canvas) 55%, transparent);
}

.sim-tab.is-active {
  background: var(--sim-canvas);
  color: var(--sim-text);
  border-color: var(--sim-border);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06);
}

.sim-tab.is-active::after {
  content: "";
  position: absolute;
  left: 10px;
  right: 10px;
  bottom: 0;
  height: 2px;
  border-radius: 999px;
  background: var(--sim-accent);
}

.sim-tab-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
}

.sim-tab-dot.is-md {
  background: #2563eb;
}

.sim-tab-dot.is-json {
  background: #d97706;
}

.sim-tab-dot.is-csv {
  background: #059669;
}

.sim-win-controls {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--sim-muted);
  font-size: 11px;
  user-select: none;
}

.sim-win-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 22px;
  border-radius: 5px;
  opacity: 0.72;
}

.sim-body {
  display: flex;
  min-height: 290px;
}

.sim-sidebar-drawer {
  width: 196px;
  flex-shrink: 0;
  overflow: hidden;
  border-right: 1px solid var(--sim-border);
  background: var(--sim-shell);
  transition: width 210ms var(--folio-ease), border-color 210ms ease;
}

.sim-sidebar-drawer.is-collapsed {
  width: 0;
  border-right-color: transparent;
}

.sim-sidebar-inner {
  width: 196px;
  height: 100%;
  padding: 12px 10px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.sim-section-label {
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: var(--sim-muted);
  padding: 2px 8px 4px;
}

.sim-tree-row {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  padding: 6px 8px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--sim-muted);
  font-size: 12px;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  transition: all 140ms ease;
}

.sim-tree-row:hover {
  background: color-mix(in srgb, var(--sim-canvas) 60%, transparent);
  color: var(--sim-text);
}

.sim-tree-row.is-active {
  background: var(--sim-accent-soft);
  color: var(--sim-accent);
  font-weight: 600;
}

.sim-star {
  color: #f59e0b;
  font-size: 11px;
}

.sim-ext-tag {
  font-family: var(--vp-font-family-mono);
  font-size: 9.5px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: 4px;
}

.sim-ext-tag.is-md {
  color: #2563eb;
  background: rgba(37, 99, 235, 0.12);
}

.sim-ext-tag.is-json {
  color: #d97706;
  background: rgba(217, 119, 6, 0.14);
}

.sim-ext-tag.is-csv {
  color: #059669;
  background: rgba(5, 150, 105, 0.14);
}

.sim-sidebar-footer {
  margin-top: auto;
  padding: 10px 8px 0;
  border-top: 1px solid var(--sim-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 10.5px;
  color: var(--sim-muted);
}

.sim-mini-kbd {
  font-family: var(--vp-font-family-mono);
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 4px;
  border: 1px solid var(--sim-border);
  background: var(--sim-canvas);
}

.sim-canvas {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--sim-canvas);
}

.sim-doc-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 16px;
  border-bottom: 1px solid var(--sim-border);
  font-size: 12px;
}

.sim-breadcrumb {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--sim-muted);
}

.sim-breadcrumb strong {
  color: var(--sim-text);
  font-weight: 650;
}

.sim-sep {
  opacity: 0.45;
}

.sim-doc-pills {
  display: flex;
  align-items: center;
  gap: 8px;
}

.sim-mode-pill {
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  color: var(--sim-accent);
  background: var(--sim-accent-soft);
}

.sim-mode-pill.is-json {
  color: #d97706;
  background: rgba(217, 119, 6, 0.14);
}

.sim-mode-pill.is-csv {
  color: #059669;
  background: rgba(5, 150, 105, 0.14);
}

.sim-menu-dots {
  color: var(--sim-muted);
  font-weight: 700;
  letter-spacing: 1px;
}

.sim-progress-track {
  height: 2px;
  background: transparent;
}

.sim-progress-fill {
  width: 44%;
  height: 100%;
  background: linear-gradient(90deg, var(--sim-accent), #6366f1);
  border-radius: 0 2px 2px 0;
}

.sim-doc-viewport {
  flex: 1;
  padding: 20px 22px;
  overflow: auto;
}

.sim-doc-viewport.is-csv-view {
  padding: 0;
  display: flex;
  flex-direction: column;
}

.sim-md-article {
  margin: 0 auto;
  transition: max-width 210ms var(--folio-ease), font-size 140ms ease;
}

.sim-fm-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 7px 11px;
  margin-bottom: 14px;
  border-radius: 9px;
  border: 1px solid var(--sim-border);
  background: var(--sim-surface);
  font-size: 11.5px;
  color: var(--sim-muted);
}

.sim-fm-label {
  font-family: var(--vp-font-family-mono);
  font-size: 10px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 5px;
  color: var(--sim-accent);
  background: var(--sim-accent-soft);
}

.sim-fm-kv b {
  color: var(--sim-text);
  font-weight: 600;
  margin-right: 3px;
}

.sim-fm-tag {
  margin-left: auto;
  font-family: var(--vp-font-family-mono);
  font-size: 10.5px;
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px solid var(--sim-border);
}

.sim-md-article h4 {
  margin: 0 0 8px;
  font-size: 1.28em;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--sim-text);
}

.sim-md-article p {
  margin: 0 0 14px;
  line-height: 1.72;
  color: var(--sim-muted);
}

.sim-md-article code {
  font-family: var(--vp-font-family-mono);
  font-size: 0.88em;
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--sim-code-bg);
  color: var(--sim-accent);
  border: 1px solid var(--sim-border);
}

.sim-tasks {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.sim-task-item {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 12px;
  border-radius: 9px;
  border: 1px solid var(--sim-border);
  background: var(--sim-surface);
  cursor: pointer;
  font-size: 0.92em;
  color: var(--sim-text);
  transition: border-color 140ms ease;
}

.sim-task-item:hover {
  border-color: var(--sim-accent);
}

.sim-task-item .is-checked {
  text-decoration: line-through;
  opacity: 0.6;
}

.sim-json-wrap {
  display: flex;
  flex-direction: column;
  gap: 12px;
  font-family: var(--vp-font-family-mono);
}

.sim-jp-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 9px;
  border: 1px solid var(--sim-border);
  background: var(--sim-surface);
  font-size: 0.9em;
}

.sim-jp-chip {
  font-size: 10.5px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 6px;
  color: var(--sim-accent);
  background: var(--sim-accent-soft);
}

.sim-jp-result {
  color: #059669;
  font-weight: 600;
}

.sim-window.is-dark .sim-jp-result {
  color: #6ee7b7;
}

.sim-json-tree {
  padding: 12px 14px;
  border-radius: 10px;
  border: 1px solid var(--sim-border);
  background: var(--sim-code-bg);
  line-height: 1.75;
}

.sim-jline .jk {
  color: var(--sim-syn-key);
  font-weight: 600;
}

.sim-jline .js {
  color: var(--sim-syn-str);
}

.sim-jline .jn {
  color: var(--sim-syn-num);
}

.sim-jline .jb {
  color: var(--sim-syn-bool);
  font-weight: 600;
}

.sim-csv-table-wrap {
  flex: 1;
  overflow: auto;
  padding: 12px 16px;
}

.sim-csv-table {
  width: 100%;
  border-collapse: collapse;
  margin: 0 !important;
  border: 1px solid var(--sim-border) !important;
  border-radius: 8px;
  overflow: hidden;
  background: var(--sim-canvas) !important;
  box-shadow: none !important;
}

.sim-csv-table th,
.sim-csv-table td {
  padding: 8px 12px !important;
  border: none !important;
  border-bottom: 1px solid var(--sim-border) !important;
  font-size: inherit !important;
  color: var(--sim-text);
  background: transparent !important;
}

.sim-csv-table th {
  background: var(--sim-surface) !important;
  color: var(--sim-muted);
  font-weight: 650;
}

.sim-csv-table .is-num,
.sim-csv-table .is-mono {
  font-family: var(--vp-font-family-mono);
}

.sim-csv-badge {
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 600;
  background: rgba(5, 150, 105, 0.13);
  color: #059669;
}

.sim-window.is-dark .sim-csv-badge {
  color: #6ee7b7;
}

.sim-csv-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  padding: 8px 16px;
  font-size: 11.5px;
  color: var(--sim-muted);
  background: var(--sim-surface);
  border-top: 1px solid var(--sim-border);
}

.sim-csv-stats b {
  color: var(--sim-text);
  font-family: var(--vp-font-family-mono);
}

.sim-statusbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 14px;
  font-size: 11px;
  color: var(--sim-muted);
  background: var(--sim-surface);
  border-top: 1px solid var(--sim-border);
}

.sim-status-right {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.sim-status-zoom {
  padding: 1px 6px;
  border-radius: 5px;
  font-family: var(--vp-font-family-mono);
  font-weight: 600;
  color: var(--sim-accent);
  background: var(--sim-accent-soft);
}

@media (max-width: 720px) {
  .sim-controls-hint,
  .sim-sidebar-drawer,
  .sim-win-controls {
    display: none;
  }

  .sim-tabs {
    overflow-x: auto;
  }
}
</style>
