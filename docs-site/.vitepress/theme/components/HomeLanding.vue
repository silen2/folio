<script setup lang="ts">
import { withBase } from "vitepress";
import ThemeWidthPreview from "./ThemeWidthPreview.vue";

const FORMATS = [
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
];
</script>

<template>
  <div class="folio-home">
    <!-- Hero Section -->
    <section class="hl-hero">
      <div class="hl-bg-grid" aria-hidden="true" />
      <div class="hl-bg-glow" aria-hidden="true" />

      <div class="hl-container hl-hero-inner">
        <a :href="withBase('/reference/changelog')" class="hl-release-pill">
          <span class="hl-pill-tag">v0.7.0</span>
          <span>静默自动更新、交互式任务列表、JSONPath 与 9 项流畅动效现已上线</span>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M5 12h14M13 5l7 7-7 7" />
          </svg>
        </a>

        <h1 class="hl-title">
          本地文档阅读与编辑，<br />
          <span class="hl-title-accent">本该如此轻盈而趁手</span>
        </h1>

        <p class="hl-subtitle">
          Folio 是基于 Tauri v2 与 React 打造的原生桌面工具，专注本地
          <strong>Markdown、JSON、CSV 与纯文本</strong>——极速打开、精致排版、零云端上传。
        </p>

        <div class="hl-actions">
          <a :href="withBase('/guide/getting-started')" class="hl-btn is-primary">
            <span>阅读操作手册</span>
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
            <span>下载 Windows v0.7.0</span>
          </a>
          <a :href="withBase('/reference/shortcuts')" class="hl-btn is-ghost">
            <span>快捷键大全</span>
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
          <span class="hl-eyebrow">FORMATS</span>
          <h2>四大本地格式，一套流畅体验</h2>
          <p>无需在多个臃肿软件之间来回切换，点击卡片直达对应格式的深度使用指南。</p>
        </div>

        <div class="hl-format-grid">
          <a
            v-for="fmt in FORMATS"
            :key="fmt.id"
            :href="withBase(fmt.href)"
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
          <span class="hl-eyebrow">CAPABILITIES</span>
          <h2>把高频细节打磨到顺手无感</h2>
          <p>从键盘流检索到离线导出与后台静默更新，每一项能力都在操作手册中有清晰示例。</p>
        </div>

        <div class="hl-bento-grid">
          <!-- Card 1 (span 7) -->
          <a :href="withBase('/formats/markdown')" class="hl-bento-card is-span-7">
            <div class="hl-bento-icon is-blue">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
            </div>
            <div class="hl-bento-meta">
              <h3>Markdown 深度阅读与流畅写作</h3>
              <p>
                内置 Mermaid 图表、KaTeX 公式、YAML Frontmatter 折叠卡片、目录大纲 Scroll Spy 与顶部 2px 阅读进度条；阅读模式下直接勾选任务框，写作时按 Ctrl+V 粘贴截图自动存图。
              </p>
            </div>
            <div class="hl-bento-footer">
              <div class="hl-chip-row">
                <kbd class="folio-kbd">Ctrl+V</kbd>
                <span class="hl-chip">自动存图 ./assets/</span>
                <span class="hl-chip">盘古之白</span>
                <span class="hl-chip">全屏缩放灯箱</span>
              </div>
              <span class="hl-card-link">查看指南 →</span>
            </div>
          </a>

          <!-- Card 2 (span 5) -->
          <a :href="withBase('/guide/search-navigation')" class="hl-bento-card is-span-5">
            <div class="hl-bento-icon is-indigo">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
            </div>
            <div class="hl-bento-meta">
              <h3>三层键盘流极速检索</h3>
              <p>
                中文拼音模糊直达文件、阅读模式正文高亮替换、双栏上下文预览全项目搜索，手不离键盘秒定目标行。
              </p>
            </div>
            <div class="hl-bento-footer">
              <div class="hl-chip-row">
                <kbd class="folio-kbd">Ctrl+P</kbd>
                <kbd class="folio-kbd">Ctrl+F</kbd>
                <kbd class="folio-kbd">Ctrl+Shift+F</kbd>
              </div>
              <span class="hl-card-link">检索技巧 →</span>
            </div>
          </a>

          <!-- Card 3 (span 5) -->
          <a :href="withBase('/guide/workspace-tabs')" class="hl-bento-card is-span-5">
            <div class="hl-bento-icon is-teal">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <path d="M12 3v18" />
              </svg>
            </div>
            <div class="hl-bento-meta">
              <h3>工作区热重载与分页对比</h3>
              <p>
                外部修改自动无感热刷新并保护未保存草稿；支持双栏同步滚动对比、收藏文档、系统回收站删除与智能 .gitignore 过滤。
              </p>
            </div>
            <div class="hl-bento-footer">
              <div class="hl-chip-row">
                <kbd class="folio-kbd">Ctrl+Shift+T</kbd>
                <span class="hl-chip">分页对比</span>
              </div>
              <span class="hl-card-link">工作区指南 →</span>
            </div>
          </a>

          <!-- Card 4 (span 7) -->
          <a :href="withBase('/formats/json')" class="hl-bento-card is-span-7">
            <div class="hl-bento-icon is-amber">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="16 18 22 12 16 6" />
                <polyline points="8 6 2 12 8 18" />
              </svg>
            </div>
            <div class="hl-bento-meta">
              <h3>JSONPath 实时提取与 CSV 列统计</h3>
              <p>
                在 JSON 树形视图直接运行 JSONPath 表达式实时抽取节点并一键导出 CSV；在 CSV 表格按列即时查看非空、唯一值、求和与均值，并仅导出筛选结果。
              </p>
            </div>
            <div class="hl-bento-footer">
              <div class="hl-chip-row">
                <code class="hl-inline-code">$.items[*].title</code>
                <span class="hl-chip">内置在线演练场</span>
                <span class="hl-chip">CSV 实时统计</span>
              </div>
              <span class="hl-card-link">体验 JSONPath →</span>
            </div>
          </a>

          <!-- Card 5 (span 6) -->
          <a :href="withBase('/guide/export-appearance')" class="hl-bento-card is-span-6">
            <div class="hl-bento-icon is-violet">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
            </div>
            <div class="hl-bento-meta">
              <h3>优雅分享导出与个性化外观</h3>
              <p>
                支持打印/导出 PDF、生成离线独立 HTML 与一键复制富文本；提供纯净白 / 暖纸白 / 深邃暗三套主题、三档页宽、正文独立缩放与窗口置顶。
              </p>
            </div>
            <div class="hl-bento-footer">
              <div class="hl-chip-row">
                <span class="hl-chip">导出 PDF / HTML</span>
                <span class="hl-chip">复制富文本</span>
              </div>
              <span class="hl-card-link">外观与导出 →</span>
            </div>
          </a>

          <!-- Card 6 (span 6) -->
          <a :href="withBase('/guide/updates-proxy')" class="hl-bento-card is-span-6">
            <div class="hl-bento-icon is-emerald">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10" />
                <path d="m9 12 2 2 4-4" />
              </svg>
            </div>
            <div class="hl-bento-meta">
              <h3>静默自动更新与 100% 本地隐私</h3>
              <p>
                所有文件读写均严格限制在本地工作区沙箱内，零上传零遥测；支持后台静默检查、无弹窗静默升级、自定义更新代理与更新后新特性提示。
              </p>
            </div>
            <div class="hl-bento-footer">
              <div class="hl-chip-row">
                <span class="hl-chip">签名校验</span>
                <span class="hl-chip">代理支持</span>
                <span class="hl-chip">文件关联</span>
              </div>
              <span class="hl-card-link">更新与代理 →</span>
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
              <h2>准备好开启轻盈的本地阅读体验了吗？</h2>
              <p>开源免费、自动关联四大格式，或直接查阅 32 项交互式快捷键开始上手。</p>
            </div>
          </div>
          <div class="hl-cta-actions">
            <a
              href="https://github.com/silen2/folio/releases/latest"
              target="_blank"
              rel="noopener noreferrer"
              class="hl-btn is-primary"
            >
              下载最新版 v0.7.0
            </a>
            <a :href="withBase('/reference/faq')" class="hl-btn is-secondary">
              查看常见问题 FAQ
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

/* ============================================================================
   Hero Section
   ============================================================================ */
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
  max-width: 630px;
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

/* ============================================================================
   Shared Section Styles
   ============================================================================ */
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
  max-width: 640px;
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

/* ============================================================================
   4-Format Cards
   ============================================================================ */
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

/* ============================================================================
   Asymmetric Bento Grid
   ============================================================================ */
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

/* ============================================================================
   Bottom CTA Banner
   ============================================================================ */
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

/* ============================================================================
   Responsive Breakpoints
   ============================================================================ */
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
