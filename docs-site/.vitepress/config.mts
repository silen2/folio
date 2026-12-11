import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitepress";

const rootPkg = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../package.json", import.meta.url)), "utf8"),
) as { version: string };
const APP_VERSION = rootPkg.version;
const APP_VERSION_TAG = `v${APP_VERSION}`;

export default defineConfig({
  base: "/folio/",
  title: "Folio",
  cleanUrls: true,
  lastUpdated: true,

  vite: {
    define: {
      __FOLIO_VERSION__: JSON.stringify(APP_VERSION),
    },
  },

  head: [
    ["link", { rel: "icon", type: "image/png", href: "/folio/favicon.png" }],
    ["meta", { name: "theme-color", content: "#2563eb" }],
  ],

  themeConfig: {
    logo: "/logo.png",
    siteTitle: "Folio",
    socialLinks: [{ icon: "github", link: "https://github.com/silen2/folio" }],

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
        locales: {
          en: {
            translations: {
              button: { buttonText: "Search docs or shortcuts", buttonAriaLabel: "Search docs" },
              modal: {
                noResultsText: "No matching features found",
                resetButtonTitle: "Clear query",
                displayDetails: "Display details",
                footer: { selectText: "Open", navigateText: "Navigate", closeText: "Close" },
              },
            },
          },
          ja: {
            translations: {
              button: { buttonText: "機能・ショートカットを検索", buttonAriaLabel: "ドキュメントを検索" },
              modal: {
                noResultsText: "該当する機能が見つかりません",
                resetButtonTitle: "検索語をクリア",
                displayDetails: "詳細を表示",
                footer: { selectText: "開く", navigateText: "移動", closeText: "閉じる" },
              },
            },
          },
          ko: {
            translations: {
              button: { buttonText: "기능 또는 단축키 검색", buttonAriaLabel: "문서 검색" },
              modal: {
                noResultsText: "일치하는 기능 설명이 없습니다",
                resetButtonTitle: "검색어 지우기",
                displayDetails: "자세히 보기",
                footer: { selectText: "열기", navigateText: "이동", closeText: "닫기" },
              },
            },
          },
        },
      },
    },
  },

  locales: {
    root: {
      label: "简体中文",
      lang: "zh-CN",
      titleTemplate: ":title · Folio 操作手册",
      description: "轻量化的 Markdown、JSON、CSV 与纯文本桌面阅读与编辑工具操作手册",
      themeConfig: {
        langMenuLabel: "切换语言",
        nav: [
          { text: "使用指南", link: "/guide/getting-started", activeMatch: "^/guide/" },
          { text: "文档格式", link: "/formats/markdown", activeMatch: "^/formats/" },
          { text: "快捷键速查", link: "/reference/shortcuts", activeMatch: "^/reference/shortcuts" },
          { text: "更新日志", link: "/reference/changelog", activeMatch: "^/reference/changelog" },
          {
            text: APP_VERSION_TAG,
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
        outline: { level: [2, 3], label: "本页目录" },
        docFooter: { prev: "上一篇", next: "下一篇" },
        lastUpdated: { text: "最后更新于", formatOptions: { dateStyle: "short", timeStyle: "short" } },
        darkModeSwitchLabel: "深浅主题",
        lightModeSwitchTitle: "切换到浅色模式",
        darkModeSwitchTitle: "切换到深色模式",
        sidebarMenuLabel: "导航目录",
        returnToTopLabel: "返回顶部",
        footer: {
          message: "Folio — 专注 Markdown、JSON、CSV 与纯文本的轻量化桌面阅读与编辑工具",
          copyright: "MIT License · 基于 Tauri v2 + React 构建",
        },
      },
    },

    en: {
      label: "English",
      lang: "en-US",
      link: "/en/",
      titleTemplate: ":title · Folio User Manual",
      description: "Official user manual for Folio — a lightweight local desktop reader & editor for Markdown, JSON, CSV, and plain text",
      themeConfig: {
        langMenuLabel: "Change language",
        nav: [
          { text: "Guide", link: "/en/guide/getting-started", activeMatch: "^/en/guide/" },
          { text: "Formats", link: "/en/formats/markdown", activeMatch: "^/en/formats/" },
          { text: "Shortcuts", link: "/en/reference/shortcuts", activeMatch: "^/en/reference/shortcuts" },
          { text: "Changelog", link: "/en/reference/changelog", activeMatch: "^/en/reference/changelog" },
          {
            text: APP_VERSION_TAG,
            items: [
              { text: "Download Latest (Releases)", link: "https://github.com/silen2/folio/releases/latest" },
              { text: "All Releases", link: "https://github.com/silen2/folio/releases" },
              { text: "FAQ", link: "/en/reference/faq" },
              { text: "GitHub Repo", link: "https://github.com/silen2/folio" },
            ],
          },
        ],
        sidebar: [
          {
            text: "User Guide",
            collapsed: false,
            items: [
              { text: "Getting Started & Overview", link: "/en/guide/getting-started" },
              { text: "Workspace, Sidebar & Tabs", link: "/en/guide/workspace-tabs" },
              { text: "Search, Replace & Quick Open", link: "/en/guide/search-navigation" },
              { text: "Export, Sharing & Appearance", link: "/en/guide/export-appearance" },
              { text: "Auto Updates & Proxy", link: "/en/guide/updates-proxy" },
            ],
          },
          {
            text: "Document Formats",
            collapsed: false,
            items: [
              { text: "Markdown (.md)", link: "/en/formats/markdown" },
              { text: "JSON (.json)", link: "/en/formats/json" },
              { text: "CSV (.csv)", link: "/en/formats/csv" },
              { text: "Plain Text (.txt)", link: "/en/formats/plaintext" },
            ],
          },
          {
            text: "Reference",
            collapsed: false,
            items: [
              { text: "Interactive Shortcuts", link: "/en/reference/shortcuts" },
              { text: "Changelog", link: "/en/reference/changelog" },
              { text: "FAQ", link: "/en/reference/faq" },
            ],
          },
        ],
        outline: { level: [2, 3], label: "On this page" },
        docFooter: { prev: "Previous", next: "Next" },
        lastUpdated: { text: "Last updated", formatOptions: { dateStyle: "short", timeStyle: "short" } },
        darkModeSwitchLabel: "Appearance",
        lightModeSwitchTitle: "Switch to light mode",
        darkModeSwitchTitle: "Switch to dark mode",
        sidebarMenuLabel: "Menu",
        returnToTopLabel: "Return to top",
        footer: {
          message: "Folio — Lightweight local desktop reader & editor for Markdown, JSON, CSV, and plain text",
          copyright: "MIT License · Built with Tauri v2 + React",
        },
      },
    },

    ja: {
      label: "日本語",
      lang: "ja-JP",
      link: "/ja/",
      titleTemplate: ":title · Folio ユーザーマニュアル",
      description: "ローカルの Markdown・JSON・CSV・プレーンテキスト向け軽量デスクトップリーダー＆エディタ「Folio」公式操作マニュアル",
      themeConfig: {
        langMenuLabel: "言語を切り替え",
        nav: [
          { text: "ガイド", link: "/ja/guide/getting-started", activeMatch: "^/ja/guide/" },
          { text: "対応形式", link: "/ja/formats/markdown", activeMatch: "^/ja/formats/" },
          { text: "ショートカット", link: "/ja/reference/shortcuts", activeMatch: "^/ja/reference/shortcuts" },
          { text: "更新履歴", link: "/ja/reference/changelog", activeMatch: "^/ja/reference/changelog" },
          {
            text: APP_VERSION_TAG,
            items: [
              { text: "最新版をダウンロード (Releases)", link: "https://github.com/silen2/folio/releases/latest" },
              { text: "すべてのリリース", link: "https://github.com/silen2/folio/releases" },
              { text: "よくある質問 (FAQ)", link: "/ja/reference/faq" },
              { text: "GitHub リポジトリ", link: "https://github.com/silen2/folio" },
            ],
          },
        ],
        sidebar: [
          {
            text: "使い方ガイド",
            collapsed: false,
            items: [
              { text: "クイックスタートと画面構成", link: "/ja/guide/getting-started" },
              { text: "ワークスペース・サイドバー・タブ", link: "/ja/guide/workspace-tabs" },
              { text: "検索・置換・クイック切替", link: "/ja/guide/search-navigation" },
              { text: "書き出し・共有・外観設定", link: "/ja/guide/export-appearance" },
              { text: "自動更新とプロキシ設定", link: "/ja/guide/updates-proxy" },
            ],
          },
          {
            text: "4 つのドキュメント形式",
            collapsed: false,
            items: [
              { text: "Markdown (.md)", link: "/ja/formats/markdown" },
              { text: "JSON (.json)", link: "/ja/formats/json" },
              { text: "CSV (.csv)", link: "/ja/formats/csv" },
              { text: "プレーンテキスト (.txt)", link: "/ja/formats/plaintext" },
            ],
          },
          {
            text: "リファレンス",
            collapsed: false,
            items: [
              { text: "ショートカット検索一覧", link: "/ja/reference/shortcuts" },
              { text: "更新履歴 (Changelog)", link: "/ja/reference/changelog" },
              { text: "よくある質問 (FAQ)", link: "/ja/reference/faq" },
            ],
          },
        ],
        outline: { level: [2, 3], label: "このページの目次" },
        docFooter: { prev: "前のページ", next: "次のページ" },
        lastUpdated: { text: "最終更新", formatOptions: { dateStyle: "short", timeStyle: "short" } },
        darkModeSwitchLabel: "外観モード",
        lightModeSwitchTitle: "ライトモードに切り替え",
        darkModeSwitchTitle: "ダークモードに切り替え",
        sidebarMenuLabel: "メニュー",
        returnToTopLabel: "トップへ戻る",
        footer: {
          message: "Folio — ローカル Markdown・JSON・CSV・テキスト向け軽量デスクトップリーダー＆エディタ",
          copyright: "MIT License · Tauri v2 + React 製",
        },
      },
    },

    ko: {
      label: "한국어",
      lang: "ko-KR",
      link: "/ko/",
      titleTemplate: ":title · Folio 사용 설명서",
      description: "로컬 Markdown, JSON, CSV 및 일반 텍스트를 위한 경량 데스크톱 리더 겸 편집기 Folio 공식 사용 설명서",
      themeConfig: {
        langMenuLabel: "언어 변경",
        nav: [
          { text: "사용 가이드", link: "/ko/guide/getting-started", activeMatch: "^/ko/guide/" },
          { text: "문서 형식", link: "/ko/formats/markdown", activeMatch: "^/ko/formats/" },
          { text: "단축키", link: "/ko/reference/shortcuts", activeMatch: "^/ko/reference/shortcuts" },
          { text: "변경 기록", link: "/ko/reference/changelog", activeMatch: "^/ko/reference/changelog" },
          {
            text: APP_VERSION_TAG,
            items: [
              { text: "최신 버전 다운로드 (Releases)", link: "https://github.com/silen2/folio/releases/latest" },
              { text: "전체 릴리스 보기", link: "https://github.com/silen2/folio/releases" },
              { text: "자주 묻는 질문 (FAQ)", link: "/ko/reference/faq" },
              { text: "GitHub 저장소", link: "https://github.com/silen2/folio" },
            ],
          },
        ],
        sidebar: [
          {
            text: "사용 가이드",
            collapsed: false,
            items: [
              { text: "빠른 시작 및 화면 구성", link: "/ko/guide/getting-started" },
              { text: "워크스페이스, 사이드바 및 탭", link: "/ko/guide/workspace-tabs" },
              { text: "검색, 바꾸기 및 빠른 이동", link: "/ko/guide/search-navigation" },
              { text: "내보내기, 공유 및 모양 설정", link: "/ko/guide/export-appearance" },
              { text: "자동 업데이트 및 프록시", link: "/ko/guide/updates-proxy" },
            ],
          },
          {
            text: "4대 문서 형식",
            collapsed: false,
            items: [
              { text: "Markdown (.md)", link: "/ko/formats/markdown" },
              { text: "JSON (.json)", link: "/ko/formats/json" },
              { text: "CSV (.csv)", link: "/ko/formats/csv" },
              { text: "일반 텍스트 (.txt)", link: "/ko/formats/plaintext" },
            ],
          },
          {
            text: "참고 자료",
            collapsed: false,
            items: [
              { text: "인터랙티브 단축키 사전", link: "/ko/reference/shortcuts" },
              { text: "변경 기록 (Changelog)", link: "/ko/reference/changelog" },
              { text: "자주 묻는 질문 (FAQ)", link: "/ko/reference/faq" },
            ],
          },
        ],
        outline: { level: [2, 3], label: "이 페이지 목차" },
        docFooter: { prev: "이전 문서", next: "다음 문서" },
        lastUpdated: { text: "마지막 업데이트", formatOptions: { dateStyle: "short", timeStyle: "short" } },
        darkModeSwitchLabel: "테마 전환",
        lightModeSwitchTitle: "라이트 모드로 전환",
        darkModeSwitchTitle: "다크 모드로 전환",
        sidebarMenuLabel: "메뉴",
        returnToTopLabel: "맨 위로",
        footer: {
          message: "Folio — 로컬 Markdown, JSON, CSV, 일반 텍스트를 위한 경량 데스크톱 리더 겸 편집기",
          copyright: "MIT License · Tauri v2 + React 기반",
        },
      },
    },
  },
});
