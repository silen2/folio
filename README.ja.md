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

サイト内には **デスクトップ体験シミュレーター**・**33 個のショートカット検索センター**・**JSONPath オンライン試算ツール** を備えており、初めての方でも全機能をすぐ把握できます。

| 章 | 主な内容 | リンク |
| --- | --- | --- |
| **クイックスタート＆便利技 10 選** | インストール、Windows 単一インスタンス＆関連付け、ようこそ単体ファイル起動と時短技 | [ガイドを開く →](https://silen2.github.io/folio/ja/guide/getting-started) |
| **ワークスペース・サイドバー・タブ** | タブドラッグ並び替え＆永続ピン留め、お気に入り、ごみ箱削除、自動リロード、並べて比較＆テキスト Diff、集中モード（`F11`） | [ガイドを開く →](https://silen2.github.io/folio/ja/guide/workspace-tabs) |
| **検索・置換・クイック切替** | `Ctrl+P` あいまい切替、`Ctrl+F` 閲覧モード本文ハイライト・正規表現、`Ctrl+Shift+F` 2 ペイン検索 | [ガイドを開く →](https://silen2.github.io/folio/ja/guide/search-navigation) |
| **書き出し・共有・外観設定** | PDF 印刷、単体 HTML、リッチテキストコピー、3 テーマ・3 段階ページ幅・本文ズーム・選択文字数統計・最前面表示 | [ガイドを開く →](https://silen2.github.io/folio/ja/guide/export-appearance) |
| **ショートカット検索一覧** | カテゴリ絞り込み・キーワード検索対応の全 33 ショートカット | [一覧を開く →](https://silen2.github.io/folio/ja/reference/shortcuts) |
| **自動更新・プロキシ・FAQ** | バックグラウンド確認、サイレント更新、更新プロキシ設定、よくある質問 | [ガイドを開く →](https://silen2.github.io/folio/ja/guide/updates-proxy) |

---

## 4 つの対応形式

| 形式 | 主な機能 | 詳細ガイド |
| --- | --- | --- |
| **Markdown (`.md`)** | 閲覧 / 分割 / **CodeMirror 6 ソース編集**（構文ハイライト・見出し/ブロック折りたたみ・行番号＆折り返し・書式ツールバー・アンドゥ保護・同期スクロール）。Mermaid 図、KaTeX 数式、**GitHub アラート＆ GFM 脚注**、YAML Frontmatter カード、直接チェック可能なタスクリスト、`Ctrl+V` スクショ自動保存、全画面ライトボックス、自動スペース調整、目次＆プログレスバー | [Markdown ガイド](https://silen2.github.io/folio/ja/formats/markdown) |
| **JSON (`.json`)** | **ソース / ツリー / テーブル 3 ビューワークベンチ**：リアルタイム構文診断・**外部 `$schema` 検証 / ホバー解説 / 自動補完**・Sticky JSONPath・Redis 多重エスケープ解除・汚れた JSON 修復・**Java クラス生成（Fastjson / Jackson / Lombok）**・**構造化 JSON Diff**；ツリー要約・タイムスタンプ/色/埋め込み JSON チップ・直接ビジュアル編集・ゼロ設定異常検出・**Godot 会話ツリー ↔ 翻訳 CSV 連携（BBCode 双態表示＆ノードジャンプ試読）**；ES `_source` 自動展開対応テーブルビュー＆ CSV 書き出し | [JSON ガイド](https://silen2.github.io/folio/ja/formats/json) |
| **CSV (`.csv`)** | **SQL / Godot / Excel 対応 6 モジュール CSV プロワークベンチ**：マルチ文字コード自動判定・変換（**UTF-8 / UTF-8 BOM / GB18030(GBK) / Shift-JIS / EUC-KR / UTF-16LE**）＆区切り文字切替；列管理（追加/改名/削除/並替/表示切替/先頭 0–3 列固定）、**Godot BBCode リアルタイムプレビュー**対応複数行セル編集、表内 `Ctrl+Z / Ctrl+Y`、連番自動複製、**Excel 2D 範囲 `Ctrl+V` 貼り付け＆TSV コピー**；**Godot 翻訳 QA ダッシュボード**（言語別完了率・訳漏れ・重複キー・プレースホルダー不一致・未閉 BBCode・文字数超過）；SQL `NULL`/`\N` ピル・数値右揃え・Snowflake 長大 ID 保持・一括データクレンジング＆ **SQL `INSERT` / `UPDATE` / JSON / Markdown / Excel BOM 書き出し**；分割比較の主キー/行番号整列 **「テーブル Diff」** | [CSV ガイド](https://silen2.github.io/folio/ja/formats/csv) |
| **プレーンテキスト (`.txt`)** | 集中できる等幅組版。フォント・文字サイズ・行間調整、3 段階ページ幅、本文単独ズーム、自動スペース調整、正規表現置換 | [テキストガイド](https://silen2.github.io/folio/ja/formats/plaintext) |

---

## 設計の特徴

- **4 言語フルローカライズ**：初回起動時に OS 言語を自動判定し、アプリ本体と操作マニュアルの両方が **简体中文・English・日本語・한국어** に完全対応、設定から即座に切り替えられます。
- **完全ローカル＆安全なサンドボックス**：すべての読み書き・画像表示・検索・書き出しはローカル端末内で完結し、クラウド送信やテレメトリは一切ありません。削除はごみ箱へ移動し、外部変更も未保存編集を保護しながら自動反映します。
- **3 つの洗練テーマと滑らかなモーション**：ピュアホワイト・ウォームペーパー・ディープダーク・システム連動をスムーズに切り替え。引き出し式サイドバー/目次、流体セグメント切替、ホバー表示スクロールバーを備えます。
- **邪魔しないサイレント自動更新**：起動 3 秒後にバックグラウンド確認、署名検証・プロキシ対応・ウィザードなしのサイレント更新・更新後の変更点ポップアップに対応。

---

## ダウンロードとインストール

- **最新リリースページ（推奨）**：https://github.com/silen2/folio/releases/latest
- **Windows x64 インストーラー（v0.11.0）**：[`Folio_0.11.0_x64-setup.exe`](https://github.com/silen2/folio/releases/download/app-v0.11.0/Folio_0.11.0_x64-setup.exe)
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
