<script setup lang="ts">
import { computed, ref } from "vue";

type DemoTheme = "light" | "paper" | "dark";
type DemoWidth = "default" | "wide" | "full";
type DemoTab = "md" | "json" | "csv";

const props = withDefaults(
  defineProps<{
    showcase?: boolean;
  }>(),
  { showcase: false },
);

const theme = ref<DemoTheme>("light");
const pageWidth = ref<DemoWidth>("default");
const zoom = ref(100);
const activeTab = ref<DemoTab>("md");
const sidebarOpen = ref(true);
const task1 = ref(true);
const task2 = ref(false);

const THEMES: { id: DemoTheme; label: string; dot: string }[] = [
  { id: "light", label: "纯净白", dot: "#ffffff" },
  { id: "paper", label: "暖纸白", dot: "#f6efe2" },
  { id: "dark", label: "深邃暗", dot: "#151923" },
];

const WIDTHS: { id: DemoWidth; label: string; maxWidth: string }[] = [
  { id: "default", label: "默认", maxWidth: "440px" },
  { id: "wide", label: "较宽", maxWidth: "600px" },
  { id: "full", label: "全宽", maxWidth: "100%" },
];

const TABS: { id: DemoTab; name: string; badge: string; folder: string }[] = [
  { id: "md", name: "README.md", badge: "MD", folder: "docs" },
  { id: "json", name: "config.json", badge: "JSON", folder: "settings" },
  { id: "csv", name: "metrics.csv", badge: "CSV", folder: "data" },
];

const CSV_ROWS = [
  { name: "Markdown 阅读器", users: 4280, latency: "12ms", status: "稳定" },
  { name: "JSONPath 查询", users: 3150, latency: "4ms", status: "稳定" },
  { name: "CSV 列统计条", users: 2890, latency: "8ms", status: "稳定" },
  { name: "静默自动更新", users: 2160, latency: "后台", status: "v0.7.0" },
];

const activeTabMeta = computed(() => TABS.find((t) => t.id === activeTab.value) ?? TABS[0]);

function stepZoom(delta: number) {
  zoom.value = Math.min(130, Math.max(80, zoom.value + delta));
}
</script>

<template>
  <div :class="['folio-sim-shell', { 'is-showcase': props.showcase }]">
    <!-- Floating Interactive Controls Bar -->
    <div class="sim-controls-bar">
      <div class="sim-controls-left">
        <span class="sim-live-dot" aria-hidden="true" />
        <span class="sim-controls-label">实时交互预览</span>
        <span class="sim-controls-hint">点击标签页、主题、页宽或复选框体验</span>
      </div>

      <div class="sim-controls-right">
        <div class="sim-seg" role="group" aria-label="选择主题">
          <button
            v-for="item in THEMES"
            :key="item.id"
            type="button"
            :class="['sim-seg-btn', { 'is-active': theme === item.id }]"
            @click="theme = item.id"
          >
            <span class="sim-swatch-dot" :style="{ background: item.dot }" />
            <span>{{ item.label }}</span>
          </button>
        </div>

        <div v-if="activeTab === 'md'" class="sim-seg" role="group" aria-label="选择页宽">
          <button
            v-for="item in WIDTHS"
            :key="item.id"
            type="button"
            :class="['sim-seg-btn', { 'is-active': pageWidth === item.id }]"
            @click="pageWidth = item.id"
          >
            {{ item.label }}
          </button>
        </div>

        <div class="sim-seg" role="group" aria-label="正文缩放">
          <button type="button" class="sim-seg-btn sim-icon-step" @click="stepZoom(-10)">−</button>
          <button
            type="button"
            class="sim-seg-btn sim-zoom-readout"
            title="点击复位 100%"
            @click="zoom = 100"
          >
            {{ zoom }}%
          </button>
          <button type="button" class="sim-seg-btn sim-icon-step" @click="stepZoom(10)">+</button>
        </div>
      </div>
    </div>

    <!-- Authentic Frameless Folio Desktop Window -->
    <div :class="['sim-window', `is-${theme}`]">
      <!-- Top Tab Strip -->
      <div class="sim-titlebar">
        <div class="sim-titlebar-left">
          <button
            type="button"
            class="sim-sidebar-toggle"
            :title="sidebarOpen ? '收起侧边栏' : '展开侧边栏'"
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

      <!-- Workspace Body -->
      <div class="sim-body">
        <!-- Animated Sidebar Drawer -->
        <aside :class="['sim-sidebar-drawer', { 'is-collapsed': !sidebarOpen }]">
          <div class="sim-sidebar-inner">
            <div class="sim-section-label">收藏文档</div>
            <button
              type="button"
              :class="['sim-tree-row', { 'is-active': activeTab === 'md' }]"
              @click="activeTab = 'md'"
            >
              <span class="sim-star">★</span>
              <span>README.md</span>
            </button>

            <div class="sim-section-label" style="margin-top: 12px">工作区 · folio-notes</div>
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
              <span>侧边栏比例恒定</span>
              <kbd class="sim-mini-kbd">Ctrl+P</kbd>
            </div>
          </div>
        </aside>

        <!-- Document Canvas -->
        <div class="sim-canvas">
          <div class="sim-doc-header">
            <div class="sim-breadcrumb">
              <span>{{ activeTabMeta.folder }}</span>
              <span class="sim-sep">/</span>
              <strong>{{ activeTabMeta.name }}</strong>
            </div>
            <div class="sim-doc-pills">
              <span v-if="activeTab === 'md'" class="sim-mode-pill">阅读模式</span>
              <span v-else-if="activeTab === 'json'" class="sim-mode-pill is-json">树形 · JSONPath</span>
              <span v-else class="sim-mode-pill is-csv">AG Grid 表格</span>
              <span class="sim-menu-dots" aria-hidden="true">⋯</span>
            </div>
          </div>

          <!-- Reading Progress Hairline for Markdown -->
          <div v-if="activeTab === 'md'" class="sim-progress-track" aria-hidden="true">
            <div class="sim-progress-fill" />
          </div>

          <!-- TAB 1: Markdown Preview -->
          <div v-if="activeTab === 'md'" class="sim-doc-viewport">
            <article
              class="sim-md-article"
              :style="{
                maxWidth: WIDTHS.find((w) => w.id === pageWidth)?.maxWidth,
                fontSize: `${(13.5 * zoom) / 100}px`,
              }"
            >
              <div class="sim-fm-card">
                <span class="sim-fm-label">YAML</span>
                <span class="sim-fm-kv"><b>version</b> 0.7.0</span>
                <span class="sim-fm-kv"><b>theme</b> {{ THEMES.find((t) => t.id === theme)?.label }}</span>
                <span class="sim-fm-tag">local-first</span>
              </div>

              <h4>极简排版，专注内容本身</h4>
              <p>
                Folio 为本地 Markdown、JSON、CSV 与纯文本打造无干扰的原生阅读体验。切换主题时界面平滑过渡；调整页宽与
                <code>{{ zoom }}%</code> 正文缩放时，四周工具栏与侧边栏始终保持精致紧凑。
              </p>

              <div class="sim-tasks">
                <label class="sim-task-item">
                  <input v-model="task1" type="checkbox" />
                  <span :class="{ 'is-checked': task1 }">点击复选框直接回写源码任务状态</span>
                </label>
                <label class="sim-task-item">
                  <input v-model="task2" type="checkbox" />
                  <span :class="{ 'is-checked': task2 }">按 Ctrl+V 粘贴截图自动保存至 ./assets/</span>
                </label>
              </div>
            </article>
          </div>

          <!-- TAB 2: JSON Tree + JSONPath -->
          <div v-else-if="activeTab === 'json'" class="sim-doc-viewport">
            <div
              class="sim-json-wrap"
              :style="{ fontSize: `${(12.5 * zoom) / 100}px` }"
            >
              <div class="sim-jp-bar">
                <span class="sim-jp-chip">JSONPath</span>
                <code>$.formats[*].ext</code>
                <span class="sim-jp-result">→ [".md", ".json", ".csv", ".txt"]</span>
              </div>
              <div class="sim-json-tree">
                <div class="sim-jline"><span class="jk">"product"</span>: <span class="js">"Folio"</span>,</div>
                <div class="sim-jline"><span class="jk">"version"</span>: <span class="js">"0.7.0"</span>,</div>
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

          <!-- TAB 3: CSV Grid + Column Stats -->
          <div v-else class="sim-doc-viewport is-csv-view">
            <div class="sim-csv-table-wrap" :style="{ fontSize: `${(12.5 * zoom) / 100}px` }">
              <table class="sim-csv-table">
                <thead>
                  <tr>
                    <th>模块</th>
                    <th>月活跃次数</th>
                    <th>响应耗时</th>
                    <th>状态</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in CSV_ROWS" :key="row.name">
                    <td>{{ row.name }}</td>
                    <td class="is-num">{{ row.users.toLocaleString() }}</td>
                    <td class="is-mono">{{ row.latency }}</td>
                    <td><span class="sim-csv-badge">{{ row.status }}</span></td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div class="sim-csv-stats">
              <span>列统计 · <b>月活跃次数</b></span>
              <span>行 <b>4</b></span>
              <span>非空 <b>4</b></span>
              <span>求和 <b>12,480</b></span>
              <span>均值 <b>3,120</b></span>
            </div>
          </div>

          <!-- Status Bar -->
          <div class="sim-statusbar">
            <span>UTF-8 · 本地工作区已监听</span>
            <div class="sim-status-right">
              <span v-if="zoom !== 100" class="sim-status-zoom">{{ zoom }}%</span>
              <span>Folio v0.7.0</span>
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

/* Frameless Folio Window Container */
.sim-window {
  border-radius: 16px;
  overflow: hidden;
  border: 1px solid var(--sim-border);
  box-shadow: var(--folio-shadow-lg);
  background: var(--sim-shell);
  color: var(--sim-text);
  transition:
    background-color 220ms ease,
    color 220ms ease,
    border-color 220ms ease;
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
  width: 190px;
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
  width: 190px;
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

/* JSON Mini View */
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
  color: var(--folio-syn-key);
  font-weight: 600;
}

.sim-jline .js {
  color: var(--folio-syn-str);
}

.sim-jline .jn {
  color: var(--folio-syn-num);
}

.sim-jline .jb {
  color: var(--folio-syn-bool);
  font-weight: 600;
}

/* CSV Mini View */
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
