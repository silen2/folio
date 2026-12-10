import { defineConfig } from "vitepress";

export default defineConfig({
  base: "/folio/",
  lang: "zh-CN",
  title: "Folio",
  titleTemplate: ":title · Folio 操作手册",
  description: "轻量化的 Markdown、JSON、CSV 与纯文本桌面阅读与编辑工具操作手册",
  cleanUrls: true,
  lastUpdated: true,

  head: [
    ["link", { rel: "icon", type: "image/png", href: "/folio/favicon.png" }],
    ["meta", { name: "theme-color", content: "#2563eb" }],
  ],

  themeConfig: {
    logo: "/logo.png",
    siteTitle: "Folio",

    nav: [
      { text: "使用指南", link: "/guide/getting-started", activeMatch: "/guide/" },
      { text: "文档格式", link: "/formats/markdown", activeMatch: "/formats/" },
      { text: "快捷键速查", link: "/reference/shortcuts", activeMatch: "/reference/shortcuts" },
      { text: "更新日志", link: "/reference/changelog", activeMatch: "/reference/changelog" },
      {
        text: "v0.7.0",
        items: [
          { text: "下载最新版（Releases）", link: "https://github.com/silen2/folio/releases/latest" },
          { text: "全部历史版本", link: "https://github.com/silen2/folio/releases" },
          { text: "常见问题（FAQ）", link: "/reference/faq" },
          { text: "GitHub 仓库", link: "https://github.com/silen2/folio" },
        ],
      },
    ],

    sidebar: [
      {
        text: "使用指南",
        collapsed: false,
        items: [
          { text: "快速上手与界面总览", link: "/guide/getting-started" },
          { text: "工作区、侧边栏与标签页", link: "/guide/workspace-tabs" },
          { text: "搜索、替换与快速跳转", link: "/guide/search-navigation" },
          { text: "导出分享与外观个性化", link: "/guide/export-appearance" },
          { text: "自动更新与网络代理", link: "/guide/updates-proxy" },
        ],
      },
      {
        text: "四大文档格式",
        collapsed: false,
        items: [
          { text: "Markdown (.md)", link: "/formats/markdown" },
          { text: "JSON (.json)", link: "/formats/json" },
          { text: "CSV (.csv)", link: "/formats/csv" },
          { text: "纯文本 (.txt)", link: "/formats/plaintext" },
        ],
      },
      {
        text: "速查与参考",
        collapsed: false,
        items: [
          { text: "交互式快捷键大全", link: "/reference/shortcuts" },
          { text: "更新日志 (Changelog)", link: "/reference/changelog" },
          { text: "常见问题 (FAQ)", link: "/reference/faq" },
        ],
      },
    ],

    search: {
      provider: "local",
      options: {
        translations: {
          button: {
            buttonText: "搜索功能或快捷键",
            buttonAriaLabel: "搜索文档",
          },
          modal: {
            noResultsText: "未找到相关功能说明",
            resetButtonTitle: "清除搜索词",
            displayDetails: "显示详情",
            footer: {
              selectText: "进入",
              navigateText: "切换",
              closeText: "关闭",
            },
          },
        },
      },
    },

    outline: {
      level: [2, 3],
      label: "本页目录",
    },

    docFooter: {
      prev: "上一篇",
      next: "下一篇",
    },

    lastUpdated: {
      text: "最后更新于",
      formatOptions: {
        dateStyle: "short",
        timeStyle: "short",
      },
    },

    darkModeSwitchLabel: "深浅主题",
    lightModeSwitchTitle: "切换到浅色模式",
    darkModeSwitchTitle: "切换到深色模式",
    sidebarMenuLabel: "导航目录",
    returnToTopLabel: "返回顶部",

    socialLinks: [{ icon: "github", link: "https://github.com/silen2/folio" }],

    footer: {
      message: "Folio — 专注 Markdown、JSON、CSV 与纯文本的轻量化桌面阅读与编辑工具",
      copyright: "MIT License · 基于 Tauri v2 + React 构建",
    },
  },
});
