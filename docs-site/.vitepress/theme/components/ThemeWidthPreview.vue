<script setup lang="ts">
import { ref } from "vue";

type DemoTheme = "light" | "paper" | "dark";
type DemoWidth = "default" | "wide" | "full";

const theme = ref<DemoTheme>("light");
const pageWidth = ref<DemoWidth>("default");
const zoom = ref(100);
const taskChecked = ref(true);

const THEMES: { id: DemoTheme; label: string }[] = [
  { id: "light", label: "纯净白" },
  { id: "paper", label: "暖纸白" },
  { id: "dark", label: "深邃暗" },
];

const WIDTHS: { id: DemoWidth; label: string; maxWidth: string }[] = [
  { id: "default", label: "默认", maxWidth: "430px" },
  { id: "wide", label: "较宽", maxWidth: "560px" },
  { id: "full", label: "全宽", maxWidth: "100%" },
];

function stepZoom(delta: number) {
  zoom.value = Math.min(140, Math.max(80, zoom.value + delta));
}
</script>

<template>
  <div class="folio-widget theme-preview-widget">
    <div class="folio-widget-header">
      <div class="folio-widget-title">
        <span>主题、页宽与独立缩放体验台</span>
        <span class="folio-widget-badge">点击实时预览效果</span>
      </div>

      <div class="tp-toolbar">
        <div class="tp-group" role="group" aria-label="选择主题">
          <button
            v-for="item in THEMES"
            :key="item.id"
            type="button"
            :class="['tp-btn', { 'is-active': theme === item.id }]"
            @click="theme = item.id"
          >
            {{ item.label }}
          </button>
        </div>

        <div class="tp-group" role="group" aria-label="选择页宽">
          <button
            v-for="item in WIDTHS"
            :key="item.id"
            type="button"
            :class="['tp-btn', { 'is-active': pageWidth === item.id }]"
            @click="pageWidth = item.id"
          >
            {{ item.label }}
          </button>
        </div>

        <div class="tp-group" role="group" aria-label="正文缩放">
          <button type="button" class="tp-btn" @click="stepZoom(-10)">−</button>
          <button type="button" class="tp-btn is-zoom" @click="zoom = 100">{{ zoom }}%</button>
          <button type="button" class="tp-btn" @click="stepZoom(10)">+</button>
        </div>
      </div>
    </div>

    <div :class="['tp-stage', `is-${theme}`]">
      <aside class="tp-sidebar">
        <div class="tp-rail-title">工作区</div>
        <div class="tp-rail-item is-active">README.md</div>
        <div class="tp-rail-item">roadmap.md</div>
        <div class="tp-rail-item">config.json</div>
        <div class="tp-rail-item">metrics.csv</div>
        <div class="tp-rail-note">侧边栏不随正文缩放</div>
      </aside>

      <div class="tp-canvas">
        <div class="tp-topbar">
          <span>docs / README.md</span>
          <span class="tp-topbar-badge">阅读模式</span>
        </div>

        <div class="tp-doc-scroll">
          <article
            class="tp-doc-article"
            :style="{
              maxWidth: WIDTHS.find((w) => w.id === pageWidth)?.maxWidth,
              fontSize: `${(14 * zoom) / 100}px`,
            }"
          >
            <h4>Folio 沉浸式排版演示</h4>
            <p>
              在 <strong>纯净白 / 暖纸白 / 深邃暗</strong> 三套主题间切换时，画布、侧边栏、代码块与表格会自动联动平滑过渡；
              调整页宽与正文缩放仅影响正文阅读区域，保持四周工具栏始终克制紧凑。
            </p>
            <label class="tp-task-row">
              <input v-model="taskChecked" type="checkbox" />
              <span :class="{ 'is-done': taskChecked }">
                点我试一试：阅读模式下直接勾选任务列表项并回写源码
              </span>
            </label>
          </article>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.tp-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.tp-group {
  display: inline-flex;
  padding: 2px;
  border-radius: 9px;
  border: 1px solid var(--folio-border);
  background: var(--folio-card-bg);
}

.tp-btn {
  padding: 4px 10px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--vp-c-text-2);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: all 140ms ease;
}

.tp-btn:hover {
  color: var(--vp-c-text-1);
}

.tp-btn.is-active {
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
  font-weight: 600;
}

.tp-btn.is-zoom {
  min-width: 48px;
  font-family: var(--vp-font-family-mono);
  color: var(--vp-c-text-1);
}

.tp-stage {
  display: grid;
  grid-template-columns: 165px minmax(0, 1fr);
  min-height: 240px;
  transition: background-color 220ms ease, color 220ms ease;
}

.tp-stage.is-light {
  --demo-shell: #f2f4f8;
  --demo-canvas: #ffffff;
  --demo-text: #14171f;
  --demo-muted: #5a6272;
  --demo-border: rgba(15, 23, 42, 0.08);
  --demo-accent: #2563eb;
  --demo-accent-soft: rgba(37, 99, 235, 0.1);
}

.tp-stage.is-paper {
  --demo-shell: #f2ece0;
  --demo-canvas: #faf6ed;
  --demo-text: #2a241d;
  --demo-muted: #6c6153;
  --demo-border: rgba(70, 50, 20, 0.1);
  --demo-accent: #b45309;
  --demo-accent-soft: rgba(180, 83, 9, 0.11);
}

.tp-stage.is-dark {
  --demo-shell: #101218;
  --demo-canvas: #171a22;
  --demo-text: #eef1f7;
  --demo-muted: #98a2b3;
  --demo-border: rgba(255, 255, 255, 0.09);
  --demo-accent: #60a5fa;
  --demo-accent-soft: rgba(96, 165, 250, 0.16);
}

.tp-sidebar {
  padding: 14px 10px;
  background: var(--demo-shell);
  border-right: 1px solid var(--demo-border);
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--demo-muted);
}

.tp-rail-title {
  font-size: 11px;
  font-weight: 700;
  padding: 0 8px 6px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.tp-rail-item {
  padding: 5px 8px;
  border-radius: 7px;
}

.tp-rail-item.is-active {
  background: var(--demo-accent-soft);
  color: var(--demo-accent);
  font-weight: 600;
}

.tp-rail-note {
  margin-top: auto;
  padding: 8px 8px 0;
  font-size: 11px;
  opacity: 0.78;
}

.tp-canvas {
  display: flex;
  flex-direction: column;
  background: var(--demo-canvas);
  color: var(--demo-text);
}

.tp-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 16px;
  font-size: 12px;
  color: var(--demo-muted);
  border-bottom: 1px solid var(--demo-border);
}

.tp-topbar-badge {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--demo-accent-soft);
  color: var(--demo-accent);
  font-size: 11px;
  font-weight: 600;
}

.tp-doc-scroll {
  padding: 18px 20px;
  flex: 1;
}

.tp-doc-article {
  margin: 0 auto;
  transition: max-width 200ms cubic-bezier(0.16, 1, 0.3, 1), font-size 150ms ease;
}

.tp-doc-article h4 {
  margin: 0 0 8px;
  font-size: 1.25em;
  color: var(--demo-text);
}

.tp-doc-article p {
  margin: 0 0 12px;
  line-height: 1.72;
  color: var(--demo-muted);
}

.tp-task-row {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid var(--demo-border);
  background: var(--demo-shell);
  cursor: pointer;
  font-size: 0.92em;
  color: var(--demo-text);
}

.tp-task-row .is-done {
  text-decoration: line-through;
  opacity: 0.68;
}

@media (max-width: 640px) {
  .tp-stage {
    grid-template-columns: 1fr;
  }

  .tp-sidebar {
    display: none;
  }
}
</style>
