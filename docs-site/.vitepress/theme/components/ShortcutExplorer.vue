<script setup lang="ts">
import { computed, ref } from "vue";

interface ShortcutItem {
  id: string;
  category: string;
  label: string;
  keys: string[];
  note: string;
  customizable?: boolean;
  tags: string[];
}

const ITEMS: ShortcutItem[] = [
  {
    id: "save",
    category: "文件与标签页",
    label: "保存当前文档",
    keys: ["Ctrl+S"],
    note: "原子写入磁盘，避免意外断电或中途退出损坏文件。",
    tags: ["保存", "save", "write"],
  },
  {
    id: "close-tab",
    category: "文件与标签页",
    label: "关闭当前标签页",
    keys: ["Ctrl+W"],
    note: "若存在未保存修改，会先弹出保护确认弹窗。",
    tags: ["关闭", "标签", "tab"],
  },
  {
    id: "reopen-tab",
    category: "文件与标签页",
    label: "恢复刚关闭的标签页",
    keys: ["Ctrl+Shift+T"],
    note: "按关闭逆序恢复最近关闭的文档，标签栏右键菜单也可调用。",
    tags: ["恢复", "撤销", "关闭", "reopen"],
  },
  {
    id: "cycle-tabs",
    category: "文件与标签页",
    label: "轮换切换标签页",
    keys: ["Ctrl+Tab", "Ctrl+Shift+Tab"],
    note: "在已打开标签页之间顺向或逆向快速切换。",
    tags: ["切换", "标签", "tab"],
  },
  {
    id: "jump-tab-num",
    category: "文件与标签页",
    label: "直达第 1–9 个标签页",
    keys: ["Ctrl+1", "…", "Ctrl+9"],
    note: "像浏览器一样一键跳到对应序号标签页。",
    tags: ["数字", "直达", "标签"],
  },
  {
    id: "middle-close",
    category: "文件与标签页",
    label: "中键快速关闭标签页",
    keys: ["鼠标中键"],
    note: "在顶部任意标签上点击鼠标滚轮中键即可关闭。",
    tags: ["鼠标", "中键", "关闭"],
  },
  {
    id: "quick-open",
    category: "搜索与跳转",
    label: "快速切换文件（含中文拼音）",
    keys: ["Ctrl+P"],
    note: "支持英文模糊子序列、中文全拼与拼音首字母高亮检索，最近访问自动靠前。",
    tags: ["拼音", "模糊", "跳转", "打开", "pinyin", "quick"],
  },
  {
    id: "find-file",
    category: "搜索与跳转",
    label: "文件内查找",
    keys: ["Ctrl+F"],
    note: "右上角轻量悬浮查找条，Markdown 阅读模式下直接正文高亮并滚动定位。",
    customizable: true,
    tags: ["搜索", "查找", "高亮", "find"],
  },
  {
    id: "replace-file",
    category: "搜索与跳转",
    label: "文件内查找与替换",
    keys: ["Ctrl+H"],
    note: "支持区分大小写（Aa）、正则表达式（.*）、单条替换与全部替换。",
    tags: ["替换", "正则", "regex", "replace"],
  },
  {
    id: "project-search",
    category: "搜索与跳转",
    label: "全项目工作区搜索",
    keys: ["Ctrl+Shift+F"],
    note: "双栏预览弹窗：左侧按文件折叠分组，右侧即时高亮前后文并一键跳行。",
    customizable: true,
    tags: ["全局", "项目", "全文", "grep"],
  },
  {
    id: "find-next-prev",
    category: "搜索与跳转",
    label: "跳转上一处 / 下一处匹配",
    keys: ["Shift+Enter", "Enter"],
    note: "在悬浮查找条聚焦时快速遍历当前文档所有命中位置。",
    tags: ["下一处", "上一处", "匹配"],
  },
  {
    id: "zoom-in-out",
    category: "阅读与视图",
    label: "放大 / 缩小正文内容",
    keys: ["Ctrl+=", "Ctrl+-"],
    note: "仅缩放阅读与编辑正文（70%–180%），侧边栏与顶部菜单保持精致比例。",
    tags: ["缩放", "字号", "放大", "缩小", "zoom"],
  },
  {
    id: "zoom-reset",
    category: "阅读与视图",
    label: "恢复默认 100% 正文缩放",
    keys: ["Ctrl+0"],
    note: "也可直接点击底部状态栏的缩放百分比徽标一键复位。",
    tags: ["重置", "复位", "缩放"],
  },
  {
    id: "toggle-sidebar",
    category: "阅读与视图",
    label: "展开 / 收起左侧边栏",
    keys: ["Ctrl+B"],
    note: "在 Markdown 源码输入框之外生效（源码输入框内 Ctrl+B 为加粗）。",
    tags: ["侧边栏", "隐藏", "沉浸", "sidebar"],
  },
  {
    id: "settings",
    category: "阅读与视图",
    label: "打开偏好设置",
    keys: ["Ctrl+,", "Ctrl+Alt+S"],
    note: "配置主题、页宽、字体字号、自动保存、代理与快捷键。",
    tags: ["设置", "主题", "配置", "settings"],
  },
  {
    id: "shortcuts-help",
    category: "阅读与视图",
    label: "呼出应用内快捷键速查",
    keys: ["Ctrl+/"],
    note: "随时查看全部常用快捷键，按 Esc 立即关闭。",
    tags: ["帮助", "速查", "快捷键"],
  },
  {
    id: "escape",
    category: "阅读与视图",
    label: "关闭当前浮层、查找条或弹窗",
    keys: ["Esc"],
    note: "适用于查找条、菜单、设置窗口、快捷键面板与全屏图片灯箱。",
    tags: ["取消", "退出", "关闭"],
  },
  {
    id: "tree-nav",
    category: "侧边栏文件树",
    label: "上下移动文件树焦点",
    keys: ["↑", "↓"],
    note: "在侧边栏聚焦时纯键盘浏览当前工作区所有目录与文档。",
    tags: ["方向键", "文件树", "导航"],
  },
  {
    id: "tree-expand",
    category: "侧边栏文件树",
    label: "展开 / 折叠文件夹",
    keys: ["→", "←"],
    note: "快速展开子目录或回到父级目录节点。",
    tags: ["展开", "折叠", "目录"],
  },
  {
    id: "tree-open",
    category: "侧边栏文件树",
    label: "打开文件或切换目录状态",
    keys: ["Enter"],
    note: "在文件节点上打开标签页，在目录节点上切换展开/折叠。",
    tags: ["打开", "回车"],
  },
  {
    id: "tree-rename",
    category: "侧边栏文件树",
    label: "重命名当前选中项",
    keys: ["F2"],
    note: "自动同步更新已打开标签页与收藏文档路径。",
    tags: ["重命名", "rename"],
  },
  {
    id: "tree-delete",
    category: "侧边栏文件树",
    label: "安全删除到系统回收站",
    keys: ["Delete"],
    note: "经确认后移入 Windows 回收站，可随时还原，避免误删不可逆。",
    tags: ["删除", "回收站", "trash"],
  },
  {
    id: "md-bold",
    category: "Markdown 写作",
    label: "加粗选区（**文字**）",
    keys: ["Ctrl+B"],
    note: "仅在 Markdown 源码编辑区生效；再次按下自动取消包裹。",
    tags: ["加粗", "markdown", "bold"],
  },
  {
    id: "md-italic",
    category: "Markdown 写作",
    label: "斜体选区（*文字*）",
    keys: ["Ctrl+I"],
    note: "自动包裹星号，重复按下切换取消。",
    tags: ["斜体", "italic"],
  },
  {
    id: "md-link",
    category: "Markdown 写作",
    label: "插入 Markdown 链接",
    keys: ["Ctrl+K"],
    note: "若选中 URL 自动补全链接文本；若选中普通文字自动定位到链接地址位。",
    tags: ["链接", "url", "link"],
  },
  {
    id: "md-strike",
    category: "Markdown 写作",
    label: "删除线（~~文字~~）",
    keys: ["Ctrl+Shift+X"],
    note: "快速标记废弃内容或已完成条目。",
    tags: ["删除线", "strike"],
  },
  {
    id: "md-code",
    category: "Markdown 写作",
    label: "行内代码（`代码`）",
    keys: ["Ctrl+`"],
    note: "将选中词包裹为反引号行内代码。",
    tags: ["代码", "反引号", "code"],
  },
  {
    id: "md-indent",
    category: "Markdown 写作",
    label: "单行或多行缩进 / 反缩进",
    keys: ["Tab", "Shift+Tab"],
    note: "支持多行选区整体增加或减少两空格缩进。",
    tags: ["缩进", "对齐", "tab"],
  },
  {
    id: "md-list-enter",
    category: "Markdown 写作",
    label: "智能续写列表",
    keys: ["Enter"],
    note: "在无序、有序或任务列表行回车自动续写下一项；中文输入法选词期间不误触发。",
    tags: ["列表", "任务", "续写", "回车"],
  },
  {
    id: "md-paste-img",
    category: "Markdown 写作",
    label: "粘贴剪贴板截图并自动存图",
    keys: ["Ctrl+V"],
    note: "截图自动写入当前文档同级 ./assets/image-*.png 并插入相对路径图片语法。",
    tags: ["截图", "图片", "粘贴", "assets"],
  },
  {
    id: "lightbox-zoom",
    category: "图片灯箱",
    label: "放大 / 缩小全屏图片",
    keys: ["+", "-", "鼠标滚轮"],
    note: "支持 50%–400% 平滑缩放查看细节。",
    tags: ["灯箱", "图片", "放大", "滚轮"],
  },
  {
    id: "lightbox-reset",
    category: "图片灯箱",
    label: "恢复 100% / 切换 200% 预览",
    keys: ["0", "双击图片"],
    note: "按 0 键一键重置比例，双击图片在 100% 与 200% 之间快速切换。",
    tags: ["复位", "双击", "灯箱"],
  },
];

const CATEGORIES = [
  "全部",
  "文件与标签页",
  "搜索与跳转",
  "阅读与视图",
  "侧边栏文件树",
  "Markdown 写作",
  "图片灯箱",
];

const activeCategory = ref("全部");
const query = ref("");

const categoryCounts = computed(() => {
  const counts: Record<string, number> = { 全部: ITEMS.length };
  for (const item of ITEMS) {
    counts[item.category] = (counts[item.category] ?? 0) + 1;
  }
  return counts;
});

const filteredItems = computed(() => {
  const q = query.value.trim().toLowerCase();
  return ITEMS.filter((item) => {
    if (activeCategory.value !== "全部" && item.category !== activeCategory.value) {
      return false;
    }
    if (!q) return true;
    const haystack = [item.label, item.note, item.category, ...item.keys, ...item.tags]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });
});

const groupedItems = computed(() => {
  const map = new Map<string, ShortcutItem[]>();
  for (const item of filteredItems.value) {
    const list = map.get(item.category) ?? [];
    list.push(item);
    map.set(item.category, list);
  }
  return Array.from(map.entries());
});
</script>

<template>
  <div class="folio-widget shortcut-explorer">
    <div class="folio-widget-header">
      <div class="folio-widget-title">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: var(--vp-c-brand-1)">
          <rect x="2" y="4" width="20" height="16" rx="2" />
          <path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10" />
        </svg>
        <span>快捷键检索中心</span>
        <span class="folio-widget-badge">{{ filteredItems.length }} / {{ ITEMS.length }}</span>
      </div>

      <div class="shortcut-search-wrap">
        <svg class="shortcut-search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" />
        </svg>
        <input
          v-model="query"
          type="text"
          class="shortcut-search-input"
          placeholder="搜索功能、场景或按键（如：拼音、截图、Ctrl+P）"
          aria-label="筛选快捷键"
        />
        <button
          v-if="query"
          type="button"
          class="shortcut-clear-btn"
          @click="query = ''"
        >
          清空
        </button>
      </div>
    </div>

    <div class="shortcut-tabs" role="tablist" aria-label="快捷键分类">
      <button
        v-for="cat in CATEGORIES"
        :key="cat"
        type="button"
        role="tab"
        :aria-selected="activeCategory === cat"
        :class="['shortcut-tab', { 'is-active': activeCategory === cat }]"
        @click="activeCategory = cat"
      >
        <span>{{ cat }}</span>
        <span class="shortcut-tab-count">{{ categoryCounts[cat] ?? 0 }}</span>
      </button>
    </div>

    <div class="shortcut-body">
      <div v-if="groupedItems.length === 0" class="shortcut-empty">
        没有匹配「{{ query }}」的快捷键，试试搜索：保存、拼音、截图、回收站、缩放。
      </div>

      <section
        v-for="[groupName, rows] in groupedItems"
        :key="groupName"
        class="shortcut-group"
      >
        <h4 class="shortcut-group-heading">{{ groupName }}</h4>
        <div class="shortcut-cards">
          <article v-for="item in rows" :key="item.id" class="shortcut-card">
            <div class="shortcut-card-top">
              <div class="shortcut-card-title-row">
                <strong class="shortcut-card-label">{{ item.label }}</strong>
                <span v-if="item.customizable" class="shortcut-custom-tag">可自定义</span>
              </div>
              <div class="shortcut-key-group">
                <kbd v-for="k in item.keys" :key="k" class="folio-kbd">{{ k }}</kbd>
              </div>
            </div>
            <p class="shortcut-card-note">{{ item.note }}</p>
          </article>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.shortcut-search-wrap {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1 1 260px;
  max-width: 390px;
}

.shortcut-search-icon {
  position: absolute;
  left: 11px;
  color: var(--vp-c-text-3);
  pointer-events: none;
}

.shortcut-search-input {
  width: 100%;
  height: 36px;
  padding: 0 12px 0 33px;
  border-radius: 10px;
  border: 1px solid var(--folio-border);
  background: var(--folio-surface);
  color: var(--vp-c-text-1);
  font-size: 13px;
  outline: none;
  transition: border-color 150ms ease, box-shadow 150ms ease;
}

.shortcut-search-input:focus {
  border-color: var(--vp-c-brand-1);
  box-shadow: 0 0 0 3px var(--vp-c-brand-soft);
}

.shortcut-clear-btn {
  padding: 5px 10px;
  font-size: 12px;
  border-radius: 8px;
  border: 1px solid var(--folio-border);
  background: var(--folio-surface);
  color: var(--vp-c-text-2);
  cursor: pointer;
  flex-shrink: 0;
}

.shortcut-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 12px 18px;
  border-bottom: 1px solid var(--folio-border);
  background: var(--folio-surface);
}

.shortcut-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  border-radius: 999px;
  border: 1px solid transparent;
  background: var(--folio-surface-2);
  color: var(--vp-c-text-2);
  font-size: 12.5px;
  font-weight: 550;
  cursor: pointer;
  transition: all 150ms var(--folio-ease);
}

.shortcut-tab:hover {
  color: var(--vp-c-text-1);
  border-color: var(--folio-border);
}

.shortcut-tab.is-active {
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
  border-color: color-mix(in srgb, var(--vp-c-brand-1) 30%, transparent);
  font-weight: 650;
}

.shortcut-tab-count {
  font-size: 11px;
  opacity: 0.72;
  font-family: var(--vp-font-family-mono);
}

.shortcut-body {
  padding: 18px 18px 22px;
  display: flex;
  flex-direction: column;
  gap: 22px;
}

.shortcut-empty {
  padding: 32px 16px;
  text-align: center;
  color: var(--vp-c-text-2);
  font-size: 13.5px;
}

.shortcut-group-heading {
  margin: 0 0 11px;
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--vp-c-text-3);
}

.shortcut-cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 11px;
}

.shortcut-card {
  padding: 14px 16px;
  border-radius: 12px;
  border: 1px solid var(--folio-border);
  background: var(--folio-surface-2);
  transition:
    border-color 160ms ease,
    transform 180ms var(--folio-ease),
    box-shadow 180ms ease;
}

.shortcut-card:hover {
  border-color: color-mix(in srgb, var(--vp-c-brand-1) 45%, var(--folio-border));
  transform: translateY(-1px);
  box-shadow: var(--folio-shadow-sm);
}

.shortcut-card-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 10px;
}

.shortcut-card-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.shortcut-card-label {
  font-size: 13.5px;
  font-weight: 650;
  color: var(--vp-c-text-1);
}

.shortcut-custom-tag {
  font-size: 10.5px;
  font-weight: 650;
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(16, 185, 129, 0.14);
  color: #059669;
}

.dark .shortcut-custom-tag {
  color: #6ee7b7;
}

.shortcut-key-group {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 4px;
  flex-shrink: 0;
}

.shortcut-card-note {
  margin: 8px 0 0;
  font-size: 12.5px;
  line-height: 1.58;
  color: var(--vp-c-text-2);
}
</style>
