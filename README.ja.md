<div align="center">

<img src="./src-tauri/icons/128x128@2x.png" alt="Folio Logo" width="92" height="92" />

# Folio

**ローカルの Markdown・JSON・CSV・プレーンテキスト向け軽量デスクトップリーダー＆エディタ**

Tauri v2 + React + TypeScript 製 · 高速起動 · 洗練された組版 · 100% ローカル完結

<p>
  <a href="./README.md">简体中文</a> &nbsp;|&nbsp;
  <a href="./README.en.md">English</a> &nbsp;|&nbsp;
  <strong>日本語</strong> &nbsp;|&nbsp;
  <a href="./README.ko.md">한국어</a>
</p>

<p>
  <a href="https://silen2.github.io/folio/ja/">
    <img src="https://img.shields.io/badge/Docs-日本語マニュアル-2563eb?style=flat-square" alt="日本語マニュアル" />
  </a>
  <a href="https://github.com/silen2/folio/releases/latest">
    <img src="https://img.shields.io/github/v/release/silen2/folio?style=flat-square&color=1d4ed8&label=Release" alt="Latest Release" />
  </a>
  <a href="https://github.com/silen2/folio/releases">
    <img src="https://img.shields.io/github/downloads/silen2/folio/total?style=flat-square&color=059669&label=Downloads" alt="Total Downloads" />
  </a>
  <img src="https://img.shields.io/badge/Platform-Windows%20x64-0f172a?style=flat-square" alt="Windows x64" />
  <img src="https://img.shields.io/badge/i18n-中%20%7C%20EN%20%7C%20日%20%7C%20한-4f46e5?style=flat-square" alt="4 Languages" />
</p>

<p>
  <a href="https://silen2.github.io/folio/ja/"><strong>オンライン操作マニュアル</strong></a> ·
  <a href="https://silen2.github.io/folio/ja/guide/getting-started">クイックスタート</a> ·
  <a href="https://silen2.github.io/folio/ja/reference/shortcuts">ショートカット一覧</a> ·
  <a href="https://github.com/silen2/folio/releases/latest">最新版をダウンロード</a> ·
  <a href="https://silen2.github.io/folio/ja/reference/changelog">更新履歴</a>
</p>

</div>

---

## オンライン操作マニュアル

**簡体字中国語 / English / 日本語 / 한국어** の 4 言語対応インタラクティブマニュアルを公開中：**https://silen2.github.io/folio/ja/**

サイト内には **デスクトップ体験シミュレーター**・**45 個のショートカット検索センター**・**JSONPath オンライン試算ツール** を備え、アプリ起動時のスタート画面にも **4 言語インタラクティブ体験サンドボックス** を内蔵しています。

| 章 | 主な内容 | リンク |
| --- | --- | --- |
| **クイックスタート＆便利技 10 選** | インストール、**スタート画面 4 言語体験サンドボックス**、Windows 単一インスタンス＆関連付け、時短技 | [ガイドを開く →](https://silen2.github.io/folio/ja/guide/getting-started) |
| **ワークスペース・サイドバー・タブ** | `Ctrl+Shift+P` コマンドパレット、新規テンプレート、タブドラッグ並び替え＆永続ピン留め、**ローカル履歴スナップショット復元**、お気に入り、ごみ箱削除、自動リロード、並べて比較＆4 形式 Diff・軽量マージ、集中モード（`F11`） | [ガイドを開く →](https://silen2.github.io/folio/ja/guide/workspace-tabs) |
| **検索・置換・クイック切替** | `Ctrl+P` あいまい切替、`Ctrl+G` 行/列ジャンプ、`Ctrl+F` 単語一致・選択範囲置換・ハイライト、`Ctrl+Shift+F` **複数ファイル一括置換** | [ガイドを開く →](https://silen2.github.io/folio/ja/guide/search-navigation) |
| **書き出し・共有・外観設定** | PDF 印刷、単体 HTML、**技術文書 / WeChat / Feishu 向けリッチテキストコピー**、3 テーマ・3 段階ページ幅・本文ズーム・行列＆改行コード変換・最前面表示 | [ガイドを開く →](https://silen2.github.io/folio/ja/guide/export-appearance) |
| **ショートカット検索一覧** | カテゴリ絞り込み・キーワード検索対応の全 45 ショートカット | [一覧を開く →](https://silen2.github.io/folio/ja/reference/shortcuts) |
| **自動更新・プロキシ・FAQ** | バックグラウンド確認、サイレント更新、更新プロキシ設定、よくある質問 | [ガイドを開く →](https://silen2.github.io/folio/ja/guide/updates-proxy) |

---

## 4 つの対応形式

| 形式 | 主な機能 | 詳細ガイド |
| --- | --- | --- |
| **Markdown (`.md`)** | 閲覧 / 分割 / **CodeMirror 6 ソース編集**（構文ハイライト・ブロック同期スクロール＆プレビューダブルクリックジャンプ・**`/` スラッシュコマンド・選択書式バー・タイプライター中央スクロール**・画像サブディレクトリ＆**貼り付け画像 WebP 自動圧縮**）。**`[[Wiki リンク]]` 補完＆バックリンク、ワンクリック `[[TOC]]`、ワークスペース健全性監査、ビジュアル GFM 表ツールバー、用途別リッチテキストコピー**；Mermaid 図（**専用ライトボックス＆SVG/PNG 書き出し**）、KaTeX 数式、GitHub アラート＆脚注、YAML Frontmatter カード、`Ctrl+V` スクショ自動保存 | [Markdown ガイド](https://silen2.github.io/folio/ja/formats/markdown) |
| **JSON (`.json / .jsonc / .jsonl`)** | **ソース / ツリー / テーブル 3 ビューワークベンチ**：**JSONC / JSONL** ネイティブ対応・構文診断・**ローカル/リモート HTTPS `$schema` 検証＆自動補完**・Sticky JSONPath・**JSON ⇄ YAML / URL QueryString 相互変換**・選択範囲のみ整形・**400 KB 超 Web Worker 非同期解析**・Redis エスケープ解除・汚れた JSON 修復・**5 形式逆生成（Java Record / Lombok / JSON Schema / TypeScript / Godot GDScript）**・構造化 JSON Diff＆**フィールド単位マージ**；ツリー配列並替・要約・チップ表示・直接編集・異常検出・**Godot 会話ツリー ↔ 翻訳 CSV 連携**；ES `_source` 自動展開テーブル | [JSON ガイド](https://silen2.github.io/folio/ja/formats/json) |
| **CSV / Excel (`.csv / .tsv / .xlsx`)** | **SQL / Godot / Excel プロワークベンチ**：**複数シート `.xlsx` 直接読み書き・元の数式 `fx` 表示＆シート間 Diff**、**8 色レインボー CSV テキスト表示**、Excel 風セル数式バー、**列別グループ集計（Group By ＋ 純 SVG 棒/円グラフ＆SVG 書き出し）**、`.tsv` 自動タブ解析、7 種文字コード変換、**200 KB 超 Web Worker＆5 万行超高速モード**；列管理、Godot BBCode プレビュー、`Ctrl+D` 下方向一括入力、列幅記憶、Excel 2D 貼り付け＆TSV コピー；**Godot 翻訳 QA ダッシュボード**；SQL `NULL` ピル・Snowflake ID 保持・`SQL IN (...)`・一括クレンジング＆ **SQL / JSON / Markdown / `.xlsx` 書き出し**・分割比較「テーブル Diff」 | [CSV ガイド](https://silen2.github.io/folio/ja/formats/csv) |
| **テキスト＆設定 (`.txt / .log / .yaml / .yml / .toml / .xml / .ini / .cfg / .conf / .properties / .env / .sql`)** | **CodeMirror 6 テキスト・ログ・設定プロワークベンチ**：ログ・YAML/TOML/XML（構文検証・YAML→JSON・XML 整形/圧縮）・INI・ENV・Properties・SQL 構文ハイライト、`Ctrl+D` マルチカーソル＆`Alt+ドラッグ` 矩形選択；**Notepad++ 級の行操作**、**行ブックマーク（`Ctrl+F2 / F2`）**＆`Ctrl+G` ジャンプ；**「分析・閲覧」ビュー**に **ログ分析（レベル絞込＋Java スタック折畳＋`Tail -f`）**・長文自動目次・**KV 設定インライン編集（Java `\uXXXX` 自動変換）**＆分割比較「設定 Diff」を搭載 | [テキスト＆ログガイド](https://silen2.github.io/folio/ja/formats/plaintext) |

---

## 設計の特徴

- **4 言語フルローカライズ**：初回起動時に OS 言語を自動判定し、アプリ本体と操作マニュアルの両方が **简体中文・English・日本語・한국어** に完全対応、設定から即座に切り替えられます。
- **完全ローカル＆安全なサンドボックス**：すべての読み書き・画像表示・検索・書き出しはローカル端末内で完結し、クラウド送信やテレメトリは一切ありません。削除はごみ箱へ移動し、外部変更も未保存編集を保護しながら自動反映します。
- **3 つの洗練テーマと滑らかなモーション**：ピュアホワイト・ウォームペーパー・ディープダーク・システム連動をスムーズに切り替え。引き出し式サイドバー/目次、流体セグメント切替、ホバー表示スクロールバーを備えます。
- **邪魔しないサイレント自動更新**：起動 3 秒後にバックグラウンド確認、署名検証・プロキシ対応・ウィザードなしのサイレント更新・更新後の変更点ポップアップに対応。

---

## ダウンロードとインストール

- **最新リリースページ（推奨）**：https://github.com/silen2/folio/releases/latest
- **Windows x64 インストーラー（v0.14.4）**：[`Folio_0.14.4_x64-setup.exe`](https://github.com/silen2/folio/releases/download/app-v0.14.4/Folio_0.14.4_x64-setup.exe)
- 管理者権限不要の `currentUser` インストール方式を採用し、`.md`・`.json`・`.csv`・`.txt` のファイル関連付けと単一インスタンス新タブ起動に対応します。

> GitHub Releases への接続にプロキシが必要な場合は、アプリ内の **環境設定（`Ctrl+,`）→ 一般 → アプリのアップデート** で「更新プロキシ（任意）」（例：`http://127.0.0.1:7890`）を設定してください。

---

## ローカル開発とビルド

```bash
# デスクトップ依存関係のインストールと開発起動
npm install
npm run tauri dev

# 全テストと本番ビルド
npm test
npm run build
cargo test --manifest-path src-tauri/Cargo.toml

# Windows NSIS インストーラーの作成
npm run package:win

# 多言語ドキュメントサイト（VitePress）のプレビュー・ビルド
npm --prefix docs-site install
npm run docs:dev
npm run docs:build
```

> 旧称 BetterMD から **Folio** へと刷新されました。詳細な変更履歴は [CHANGELOG.md](./CHANGELOG.md) または [日本語更新履歴](https://silen2.github.io/folio/ja/reference/changelog) をご覧ください。
