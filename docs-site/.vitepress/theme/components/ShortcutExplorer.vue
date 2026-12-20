<script setup lang="ts">
import { computed, ref } from "vue";
import { useData } from "vitepress";
import { resolveDocLang, type DocLang } from "../i18n";

type CatId = "all" | "tabs" | "search" | "view" | "tree" | "markdown" | "data" | "lightbox";

interface LocalizedText {
  zh: string;
  en: string;
  ja: string;
  ko: string;
}

interface ShortcutDef {
  id: string;
  category: Exclude<CatId, "all">;
  label: LocalizedText;
  keys: string[] | Record<DocLang, string[]>;
  note: LocalizedText;
  customizable?: boolean;
  tags: string[];
}

const CAT_LABELS: Record<CatId, LocalizedText> = {
  all: { zh: "全部", en: "All", ja: "すべて", ko: "전체" },
  tabs: { zh: "文件与标签页", en: "Files & Tabs", ja: "ファイルとタブ", ko: "파일 및 탭" },
  search: { zh: "搜索与跳转", en: "Search & Jump", ja: "検索と移動", ko: "검색 및 이동" },
  view: { zh: "阅读与视图", en: "Reading & View", ja: "閲覧と表示", ko: "읽기 및 보기" },
  tree: { zh: "侧边栏文件树", en: "Sidebar Tree", ja: "ファイルツリー", ko: "파일 트리" },
  markdown: { zh: "Markdown 写作", en: "Markdown Writing", ja: "Markdown 執筆", ko: "Markdown 작성" },
  data: { zh: "JSON & CSV 工作台", en: "JSON & CSV Workbench", ja: "JSON・CSV ワークベンチ", ko: "JSON & CSV 워크벤치" },
  lightbox: { zh: "图片灯箱", en: "Image Lightbox", ja: "画像ライトボックス", ko: "이미지 라이트박스" },
};

const CAT_ORDER: CatId[] = ["all", "tabs", "search", "view", "tree", "markdown", "data", "lightbox"];

const UI: Record<
  DocLang,
  {
    title: string;
    placeholder: string;
    clear: string;
    customizable: string;
    empty: (q: string) => string;
  }
> = {
  zh: {
    title: "快捷键检索中心",
    placeholder: "搜索功能、场景或按键（如：拼音、截图、Ctrl+P）",
    clear: "清空",
    customizable: "可自定义",
    empty: (q) => `没有匹配「${q}」的快捷键，试试搜索：保存、拼音、截图、回收站、缩放。`,
  },
  en: {
    title: "Shortcut Explorer",
    placeholder: "Filter by action, scenario, or key (e.g. pinyin, screenshot, Ctrl+P)",
    clear: "Clear",
    customizable: "Customizable",
    empty: (q) => `No shortcuts match "${q}". Try save, pinyin, screenshot, zoom, or recycle.`,
  },
  ja: {
    title: "ショートカット検索センター",
    placeholder: "機能・操作・キーで検索（例: ズーム、スクショ、Ctrl+P）",
    clear: "クリア",
    customizable: "変更可",
    empty: (q) => `「${q}」に一致するショートカットはありません。保存・ズーム・スクショ等で試してください。`,
  },
  ko: {
    title: "단축키 검색 센터",
    placeholder: "기능, 작업 또는 키로 검색(예: 확대, 스크린샷, Ctrl+P)",
    clear: "지우기",
    customizable: "사용자 지정",
    empty: (q) => `"${q}"에 일치하는 단축키가 없습니다. 저장, 확대, 스크린샷, 휴지통 등으로 검색해 보세요.`,
  },
};

const ITEMS: ShortcutDef[] = [
  {
    id: "save",
    category: "tabs",
    label: { zh: "保存当前文档", en: "Save current document", ja: "現在のドキュメントを保存", ko: "현재 문서 저장" },
    keys: ["Ctrl+S"],
    note: {
      zh: "原子写入磁盘，避免意外断电或中途退出损坏文件。",
      en: "Writes atomically to disk to prevent partial or corrupted files.",
      ja: "ディスクへアトミック書き込みし、ファイル破損を防ぎます。",
      ko: "원자적 쓰기로 예기치 않은 종료 시에도 파일 손상을 방지합니다.",
    },
    tags: ["保存", "save", "저장"],
  },
  {
    id: "close-tab",
    category: "tabs",
    label: { zh: "关闭当前标签页", en: "Close active tab", ja: "現在のタブを閉じる", ko: "현재 탭 닫기" },
    keys: ["Ctrl+W"],
    note: {
      zh: "若存在未保存修改，会先弹出保护确认弹窗。",
      en: "Prompts with a save guard before closing if you have unsaved edits.",
      ja: "未保存の変更がある場合は保護確認ダイアログを表示します。",
      ko: "저장되지 않은 변경 사항이 있으면 먼저 보호 확인 창을 띄웁니다.",
    },
    tags: ["关闭", "close", "tab", "閉じる", "닫기"],
  },
  {
    id: "reopen-tab",
    category: "tabs",
    label: { zh: "恢复刚关闭的标签页", en: "Reopen closed tab", ja: "閉じたタブを復元", ko: "닫은 탭 다시 열기" },
    keys: ["Ctrl+Shift+T"],
    note: {
      zh: "按关闭逆序恢复最近关闭的文档，标签栏右键菜单也可调用。",
      en: "Restores recently closed tabs in reverse order; also in the tab context menu.",
      ja: "直前に閉じたタブを逆順に復元します（タブ右クリックからも実行可能）。",
      ko: "최근에 닫은 탭을 역순으로 복원합니다(탭 우클릭 메뉴에서도 지원).",
    },
    tags: ["恢复", "reopen", "復元", "복원"],
  },
  {
    id: "cycle-tabs",
    category: "tabs",
    label: { zh: "轮换切换标签页", en: "Cycle through tabs", ja: "タブを順に切り替え", ko: "탭 순환 전환" },
    keys: ["Ctrl+Tab", "Ctrl+Shift+Tab"],
    note: {
      zh: "在已打开标签页之间顺向或逆向快速切换。",
      en: "Move forward or backward across your open tabs.",
      ja: "開いているタブを順方向・逆方向に素早く切り替えます。",
      ko: "열려 있는 탭 사이를 순방향 또는 역방향으로 빠르게 전환합니다.",
    },
    tags: ["切换", "cycle", "tab", "切替", "전환"],
  },
  {
    id: "jump-tab-num",
    category: "tabs",
    label: { zh: "直达第 1–9 个标签页", en: "Jump to tab 1–9", ja: "1～9 番目のタブへ移動", ko: "1~9번 탭으로 이동" },
    keys: ["Ctrl+1", "…", "Ctrl+9"],
    note: {
      zh: "像浏览器一样一键跳到对应序号标签页。",
      en: "Jump straight to a tab by its position, just like in a browser.",
      ja: "ブラウザと同じように番号指定で目的のタブへ即移動します。",
      ko: "브라우저처럼 번호로 해당 위치의 탭으로 바로 이동합니다.",
    },
    tags: ["数字", "jump", "tab", "番号", "번호"],
  },
  {
    id: "toggle-split-compare",
    category: "tabs",
    label: {
      zh: "开启 / 退出分页对比",
      en: "Toggle Split View Compare",
      ja: "並べて比較のオン／オフ",
      ko: "분할 비교 전환 / 해제",
    },
    keys: ["Ctrl+\\"],
    note: {
      zh: "一键将当前标签与相邻标签进入或退出分页对比；也可直接拖动标签合并或拖出胶囊外拆分。",
      en: "Instantly split or unsplit the active tab with its neighbor; you can also drag tabs onto each other to merge or drag out to unsplit.",
      ja: "現在のタブと隣接タブの並べて比較をワンキーで切り替え。タブ中央へのドラッグ結合や外へのドラッグ解除にも対応します。",
      ko: "현재 탭과 인접 탭의 분할 비교를 한 번에 켜거나 끕니다. 탭 중앙 드래그 병합 및 바깥 드래그 해제도 지원합니다.",
    },
    tags: ["分页对比", "拆分", "合并", "split", "compare", "unsplit", "比較", "비교"],
  },
  {
    id: "middle-close",
    category: "tabs",
    label: { zh: "中键快速关闭标签页", en: "Middle-click to close tab", ja: "中クリックでタブを閉じる", ko: "휠 클릭으로 탭 닫기" },
    keys: { zh: ["鼠标中键"], en: ["Middle Click"], ja: ["中クリック"], ko: ["휠 클릭"] },
    note: {
      zh: "在顶部任意标签上点击鼠标滚轮中键即可关闭。",
      en: "Click any tab in the top bar with your mouse wheel button to close it.",
      ja: "上部タブバーの任意のタブをホイールクリックで即閉じられます。",
      ko: "상단 탭 바에서 원하는 탭을 마우스 휠로 클릭해 바로 닫습니다.",
    },
    tags: ["中键", "middle", "中クリック", "휠"],
  },
  {
    id: "command-palette",
    category: "search",
    label: {
      zh: "打开统一命令面板（含中文拼音）",
      en: "Open Command Palette (Fuzzy & Pinyin)",
      ja: "統合コマンドパレットを開く",
      ko: "통합 명령 팔레트 열기",
    },
    keys: ["Ctrl+Shift+P"],
    note: {
      zh: "一键模糊搜索并执行全工作区与当前格式的所有命令，支持英文别名与中文拼音首字母，最近使用优先。",
      en: "Fuzzy-search and execute any workspace, view, format, or appearance command with recent commands prioritized.",
      ja: "ワークスペース・表示・形式別コマンドをあいまいに検索して即座に実行でき、最近使った操作を上位表示します。",
      ko: "워크스페이스·보기·형식별 명령을 퍼지 검색으로 즉시 실행하며 최근 사용한 명령을 우선 정렬합니다.",
    },
    tags: ["命令面板", "command", "palette", "拼音", "コマンド", "명령"],
  },
  {
    id: "quick-open",
    category: "search",
    label: { zh: "快速切换文件（含中文拼音）", en: "Quick Open File (Fuzzy & Pinyin)", ja: "クイックファイル切替", ko: "빠른 파일 전환" },
    keys: ["Ctrl+P"],
    note: {
      zh: "支持英文模糊子序列、中文全拼与拼音首字母高亮检索，最近访问自动靠前。",
      en: "Fuzzy subsequence & Chinese Pinyin matching with recently visited files prioritized.",
      ja: "あいまい一致とピンイン検索に対応し、最近開いたファイルを上位表示します。",
      ko: "퍼지 매칭과 병음 검색을 지원하며 최근 열어본 파일을 우선 정렬합니다.",
    },
    tags: ["拼音", "pinyin", "fuzzy", "quick", "クイック", "빠른"],
  },
  {
    id: "find-file",
    category: "search",
    label: { zh: "文件内查找", en: "Find in file", ja: "ファイル内検索", ko: "현재 파일에서 찾기" },
    keys: ["Ctrl+F"],
    note: {
      zh: "右上角轻量悬浮查找条，Markdown 阅读模式下直接正文高亮并滚动定位。",
      en: "Floating find bar with direct rendered highlights in Markdown Preview mode.",
      ja: "右上のフローティング検索バー。Markdown 閲覧モードでも本文を直接ハイライトします。",
      ko: "오른쪽 상단 플로팅 찾기 바. Markdown 읽기 모드에서도 본문을 직접 강조합니다.",
    },
    customizable: true,
    tags: ["搜索", "查找", "find", "検索", "찾기"],
  },
  {
    id: "replace-file",
    category: "search",
    label: { zh: "文件内查找与替换", en: "Find & Replace", ja: "検索と置換", ko: "찾기 및 바꾸기" },
    keys: ["Ctrl+H"],
    note: {
      zh: "支持区分大小写（Aa）、正则表达式（.*）、单条替换与全部替换。",
      en: "Supports Match Case (Aa), Regular Expressions (.*), single replace, and replace all.",
      ja: "大文字小文字区別 (Aa)・正規表現 (.*)・1 件置換・すべて置換に対応。",
      ko: "대/소문자 구분(Aa), 정규식(.*), 단일 바꾸기 및 모두 바꾸기를 지원합니다.",
    },
    tags: ["替换", "regex", "replace", "置換", "바꾸기"],
  },
  {
    id: "project-search",
    category: "search",
    label: { zh: "全项目工作区搜索", en: "Search across workspace", ja: "ワークスペース横断検索", ko: "워크스페이스 전체 검색" },
    keys: ["Ctrl+Shift+F"],
    note: {
      zh: "双栏预览弹窗：左侧按文件折叠分组，右侧即时高亮前后文并一键跳行。",
      en: "Dual-pane search modal: grouped files on the left, live context preview on the right.",
      ja: "左にファイル別グループ、右に前後文プレビューを表示して該当行へ直接ジャンプ。",
      ko: "왼쪽 파일별 그룹과 오른쪽 실시간 문맥 미리보기로 해당 줄에 바로 이동합니다.",
    },
    customizable: true,
    tags: ["全局", "workspace", "project", "横断", "전체"],
  },
  {
    id: "find-next-prev",
    category: "search",
    label: { zh: "跳转上一处 / 下一处匹配", en: "Previous / Next match", ja: "前 / 次の一致箇所", ko: "이전 / 다음 일치 항목" },
    keys: ["Shift+Enter", "Enter"],
    note: {
      zh: "在悬浮查找条聚焦时快速遍历当前文档所有命中位置。",
      en: "Step forward or backward through matches while the find bar is focused.",
      ja: "検索バーにフォーカス中、ドキュメント内の一致箇所を素早く巡回します。",
      ko: "찾기 바에 포커스가 있을 때 문서 내 모든 일치 위치를 빠르게 이동합니다.",
    },
    tags: ["匹配", "next", "prev", "一致", "일치"],
  },
  {
    id: "zoom-in-out",
    category: "view",
    label: { zh: "放大 / 缩小正文内容", en: "Zoom body content in / out", ja: "本文ズーム拡大 / 縮小", ko: "본문 확대 / 축소" },
    keys: {
      zh: ["Ctrl+=", "Ctrl+-", "Ctrl+滚轮"],
      en: ["Ctrl+=", "Ctrl+-", "Ctrl+Wheel"],
      ja: ["Ctrl+=", "Ctrl+-", "Ctrl+ホイール"],
      ko: ["Ctrl+=", "Ctrl+-", "Ctrl+휠"],
    },
    note: {
      zh: "仅缩放阅读与编辑正文（60%–200%），支持状态栏滑块气泡与触控板双指捏合。",
      en: "Scales document content only (60%–200%), plus status bar slider popover and trackpad pinch.",
      ja: "本文のみを 60%～200% で拡大縮小。ステータスバーのスライダーやピンチ操作にも対応。",
      ko: "본문만 60%~200%로 조절하며 상태 표시줄 슬라이더 팝오버와 터치패드 핀치도 지원합니다.",
    },
    tags: ["缩放", "滚轮", "滑块", "zoom", "wheel", "slider", "ズーム", "ホイール", "확대", "축소", "휠"],
  },
  {
    id: "zoom-reset",
    category: "view",
    label: { zh: "恢复默认 100% 正文缩放", en: "Reset zoom to 100%", ja: "本文ズームを 100% に戻す", ko: "본문 배율 100%로 재설정" },
    keys: ["Ctrl+0"],
    note: {
      zh: "也可直接双击底部状态栏缩放百分比，或点击弹出滑块里的 100% 按钮一键复位。",
      en: "You can also double-click the status bar zoom pill or tap 100% inside the zoom popover.",
      ja: "下部ステータスバーの倍率をダブルクリック、またはポップオーバー内の 100% でも戻せます。",
      ko: "하단 상태 표시줄 배율을 더블 클릭하거나 팝오버의 100% 버튼으로 즉시 초기화할 수 있습니다.",
    },
    tags: ["复位", "reset", "zoom", "リセット", "초기화"],
  },
  {
    id: "zen-mode",
    category: "view",
    label: { zh: "切换沉浸专注模式（Zen）", en: "Toggle Zen Focus Mode", ja: "集中モード（Zen）切替", ko: "집중 모드(Zen) 전환" },
    keys: ["F11"],
    note: {
      zh: "一键隐藏侧边栏、顶栏、标签栏与状态栏并进入全屏专注视野；按 F11 或 Esc 随时退出。",
      en: "Hides sidebar, top bar, tab bar, and status bar in fullscreen; press F11 or Esc to exit.",
      ja: "サイドバー・上部バー・タブ・ステータスバーを隠して全画面集中表示。F11 または Esc で解除。",
      ko: "사이드바·상단 바·탭·상태 표시줄을 숨기고 전체 화면 집중 모드로 전환합니다(F11 또는 Esc로 종료).",
    },
    tags: ["专注", "全屏", "zen", "focus", "fullscreen", "集中", "フルスクリーン", "집중", "전체화면"],
  },
  {
    id: "toggle-sidebar",
    category: "view",
    label: { zh: "展开 / 收起左侧边栏", en: "Toggle left sidebar", ja: "サイドバーを開閉", ko: "사이드바 열기 / 닫기" },
    keys: ["Ctrl+B"],
    note: {
      zh: "在 Markdown 源码输入框之外生效（源码输入框内 Ctrl+B 为加粗）。",
      en: "Works outside the Markdown source editor (inside source editor Ctrl+B toggles Bold).",
      ja: "Markdown ソース欄以外で動作します（ソース欄内では太字ショートカットになります）。",
      ko: "Markdown 소스 편집기 밖에서 동작합니다(편집기 안에서는 굵게 단축키).",
    },
    tags: ["侧边栏", "sidebar", "サイドバー", "사이드바"],
  },
  {
    id: "settings",
    category: "view",
    label: { zh: "打开偏好设置", en: "Open Preferences", ja: "環境設定を開く", ko: "환경설정 열기" },
    keys: ["Ctrl+,", "Ctrl+Alt+S"],
    note: {
      zh: "配置主题、页宽、字体字号、自动保存、代理与快捷键。",
      en: "Configure themes, page width, typography, auto-save, proxy, and shortcuts.",
      ja: "テーマ・本文幅・フォント・自動保存・プロキシ・ショートカットを設定。",
      ko: "테마, 페이지 너비, 글꼴, 자동 저장, 프록시 및 단축키를 설정합니다.",
    },
    tags: ["设置", "settings", "preferences", "設定", "설정"],
  },
  {
    id: "shortcuts-help",
    category: "view",
    label: { zh: "呼出应用内快捷键速查", en: "Toggle in-app shortcuts cheat sheet", ja: "ショートカット一覧を表示", ko: "앱 내 단축키 안내 열기" },
    keys: ["Ctrl+/"],
    note: {
      zh: "随时查看全部常用快捷键，按 Esc 立即关闭。",
      en: "Pop open the quick reference anytime; press Esc to dismiss.",
      ja: "いつでもアプリ内で一覧を確認でき、Esc で即閉じられます。",
      ko: "언제든 앱 안에서 단축키 요약을 확인하고 Esc로 닫을 수 있습니다.",
    },
    tags: ["帮助", "help", "shortcuts", "ショートカット", "단축키"],
  },
  {
    id: "escape",
    category: "view",
    label: { zh: "关闭当前浮层、查找条或弹窗", en: "Dismiss popover, find bar, or modal", ja: "ポップオーバー・検索バー・ダイアログを閉じる", ko: "팝오버·찾기 바·모달 닫기" },
    keys: ["Esc"],
    note: {
      zh: "适用于查找条、菜单、设置窗口、快捷键面板与全屏图片灯箱。",
      en: "Dismisses menus, find bar, settings, shortcut reference, and image lightbox.",
      ja: "検索バー・メニュー・設定・ショートカット一覧・画像ライトボックスに有効。",
      ko: "메뉴, 찾기 바, 설정 창, 단축키 패널 및 이미지 라이트박스를 닫습니다.",
    },
    tags: ["退出", "close", "escape", "閉じる", "닫기"],
  },
  {
    id: "tree-nav",
    category: "tree",
    label: { zh: "上下移动文件树焦点", en: "Move file tree focus", ja: "ツリーのフォーカス移動", ko: "파일 트리 포커스 이동" },
    keys: ["↑", "↓"],
    note: {
      zh: "在侧边栏聚焦时纯键盘浏览当前工作区所有目录与文档。",
      en: "Navigate workspace folders and files with the keyboard when sidebar is focused.",
      ja: "サイドバー選択中にキーボードだけで全フォルダ・文書を移動できます。",
      ko: "사이드바에 포커스가 있을 때 키보드만으로 모든 폴더와 파일을 탐색합니다.",
    },
    tags: ["文件树", "tree", "ツリー", "트리"],
  },
  {
    id: "tree-expand",
    category: "tree",
    label: { zh: "展开 / 折叠文件夹", en: "Expand / collapse folder", ja: "フォルダを展開 / 折りたたみ", ko: "폴더 펼치기 / 접기" },
    keys: ["→", "←"],
    note: {
      zh: "快速展开子目录或回到父级目录节点。",
      en: "Open nested folders or step back up to the parent folder.",
      ja: "サブフォルダの展開や親フォルダへの移動を素早く行います。",
      ko: "하위 폴더를 펼치거나 상위 폴더 노드로 이동합니다.",
    },
    tags: ["展开", "折叠", "folder", "フォルダ", "폴더"],
  },
  {
    id: "tree-open",
    category: "tree",
    label: { zh: "打开文件或切换目录状态", en: "Open file or toggle folder", ja: "ファイルを開く / フォルダ開閉", ko: "파일 열기 또는 폴더 토글" },
    keys: ["Enter"],
    note: {
      zh: "在文件节点上打开标签页，在目录节点上切换展开/折叠。",
      en: "Opens a file in a tab or toggles expansion on a folder.",
      ja: "ファイルならタブで開き、フォルダなら展開状態を切り替えます。",
      ko: "파일은 탭으로 열고 폴더는 펼침/접힘 상태를 전환합니다.",
    },
    tags: ["打开", "open", "開く", "열기"],
  },
  {
    id: "tree-rename",
    category: "tree",
    label: { zh: "重命名当前选中项", en: "Rename selected item", ja: "選択項目の名前を変更", ko: "선택 항목 이름 바꾸기" },
    keys: ["F2"],
    note: {
      zh: "自动同步更新已打开标签页与收藏文档路径。",
      en: "Automatically updates affected open tabs and starred favorite paths.",
      ja: "開いているタブやお気に入り登録済みパスも自動で追従更新します。",
      ko: "열려 있는 탭과 즐겨찾기 경로까지 자동으로 동기화합니다.",
    },
    tags: ["重命名", "rename", "名前変更", "이름"],
  },
  {
    id: "tree-delete",
    category: "tree",
    label: { zh: "安全删除到系统回收站", en: "Move to Recycle Bin", ja: "ごみ箱へ安全に削除", ko: "휴지통으로 안전 삭제" },
    keys: ["Delete"],
    note: {
      zh: "经确认后移入 Windows 回收站，可随时还原，避免误删不可逆。",
      en: "Safely moves items to the OS Recycle Bin after confirmation so you can restore anytime.",
      ja: "確認後に Windows のごみ箱へ移動するため、誤削除しても復元できます。",
      ko: "확인 후 OS 휴지통으로 이동하므로 실수로 지워도 언제든 복원할 수 있습니다.",
    },
    tags: ["删除", "回收站", "recycle", "trash", "ごみ箱", "휴지통"],
  },
  {
    id: "md-bold",
    category: "markdown",
    label: { zh: "加粗选区（**文字**）", en: "Bold selection (**text**)", ja: "選択範囲を太字 (**text**)", ko: "선택 영역 굵게 (**텍스트**)" },
    keys: ["Ctrl+B"],
    note: {
      zh: "仅在 Markdown 源码编辑区生效；再次按下自动取消包裹。",
      en: "Active inside the Markdown source editor; press again to unwrap.",
      ja: "Markdown ソース欄内で有効。再実行で解除されます。",
      ko: "Markdown 소스 편집기 내에서 동작하며 다시 누르면 해제됩니다.",
    },
    tags: ["加粗", "bold", "太字", "굵게"],
  },
  {
    id: "md-italic",
    category: "markdown",
    label: { zh: "斜体选区（*文字*）", en: "Italic selection (*text*)", ja: "選択範囲を斜体 (*text*)", ko: "선택 영역 기울임 (*텍스트*)" },
    keys: ["Ctrl+I"],
    note: {
      zh: "自动包裹星号，重复按下切换取消。",
      en: "Wraps or unwraps the selection with single asterisks.",
      ja: "アスタリスクで囲み、再度押すと解除します。",
      ko: "별표(*)로 감싸며 다시 누르면 해제합니다.",
    },
    tags: ["斜体", "italic", "기울임"],
  },
  {
    id: "md-link",
    category: "markdown",
    label: { zh: "插入 Markdown 链接", en: "Insert Markdown link", ja: "Markdown リンクを挿入", ko: "Markdown 링크 삽입" },
    keys: ["Ctrl+K"],
    note: {
      zh: "若选中 URL 自动补全链接文本；若选中普通文字自动定位到链接地址位。",
      en: "Auto-detects selected URLs or places your cursor on the URL placeholder.",
      ja: "URL 選択時はラベル欄、テキスト選択時は URL 欄へ自動フォーカスします。",
      ko: "URL을 선택하면 텍스트 위치로, 텍스트를 선택하면 URL 자리로 커서를 이동합니다.",
    },
    tags: ["链接", "link", "url", "リンク", "링크"],
  },
  {
    id: "md-strike",
    category: "markdown",
    label: { zh: "删除线（~~文字~~）", en: "Strikethrough (~~text~~)", ja: "取り消し線 (~~text~~)", ko: "취소선 (~~텍스트~~)" },
    keys: ["Ctrl+Shift+X"],
    note: {
      zh: "快速标记废弃内容或已完成条目。",
      en: "Wrap or unwrap text with double tildes.",
      ja: "二重チルダで取り消し線を素早く適用・解除します。",
      ko: "물결표(~~)로 취소선을 빠르게 적용하거나 해제합니다.",
    },
    tags: ["删除线", "strikethrough", "取り消し線", "취소선"],
  },
  {
    id: "md-code",
    category: "markdown",
    label: { zh: "行内代码（`代码`）", en: "Inline code (`code`)", ja: "インラインコード (`code`)", ko: "인라인 코드 (`코드`)" },
    keys: ["Ctrl+`"],
    note: {
      zh: "将选中词包裹为反引号行内代码。",
      en: "Wraps or unwraps selected text with backticks.",
      ja: "選択テキストをバッククォートで囲みます。",
      ko: "선택한 텍스트를 백틱(`)으로 감쌉니다.",
    },
    tags: ["代码", "code", "コード", "코드"],
  },
  {
    id: "md-indent",
    category: "markdown",
    label: { zh: "单行或多行缩进 / 反缩进", en: "Indent / Outdent lines", ja: "行のインデント / 解除", ko: "들여쓰기 / 내어쓰기" },
    keys: ["Tab", "Shift+Tab"],
    note: {
      zh: "支持多行选区整体增加或减少两空格缩进。",
      en: "Add or remove 2-space indentation across single or multi-line selections.",
      ja: "単一行・複数行選択に対して 2 スペース単位でインデント調整します。",
      ko: "단일 또는 여러 줄 선택 영역에 공백 2칸 단위로 들여쓰기/내어쓰기합니다.",
    },
    tags: ["缩进", "indent", "tab", "インデント", "들여쓰기"],
  },
  {
    id: "md-list-enter",
    category: "markdown",
    label: { zh: "智能续写列表", en: "Auto-continue lists", ja: "リストを自動継続", ko: "목록 자동 이어쓰기" },
    keys: ["Enter"],
    note: {
      zh: "在无序、有序或任务列表行回车自动续写下一项；中文输入法选词期间不误触发。",
      en: "Continues bullet, numbered, and task lists cleanly; IME composition safe.",
      ja: "箇条書き・番号・タスク項目を自動継続。日本語 IME 変換確定時には誤動作しません。",
      ko: "글머리·번호·작업 목록을 자동 이어쓰며 한글/IME 조합 중에는 오작동하지 않습니다.",
    },
    tags: ["列表", "list", "ime", "リスト", "목록"],
  },
  {
    id: "md-paste-img",
    category: "markdown",
    label: { zh: "粘贴剪贴板截图并自动存图", en: "Paste screenshot & auto-save", ja: "クリップボード画像を自動保存", ko: "클립보드 스크린샷 자동 저장" },
    keys: ["Ctrl+V"],
    note: {
      zh: "截图自动写入当前文档同级 ./assets/image-*.png 并插入相对路径图片语法。",
      en: "Saves clipboard images to ./assets/image-*.png beside the doc and inserts Markdown syntax.",
      ja: "画像を ./assets/image-*.png に自動保存し、相対パスの Markdown 記法を挿入します。",
      ko: "이미지를 ./assets/image-*.png로 저장하고 상대 경로 Markdown 문법을 자동 삽입합니다.",
    },
    tags: ["截图", "图片", "screenshot", "paste", "スクショ", "画像", "스크린샷"],
  },
  {
    id: "md-wikilink",
    category: "markdown",
    label: { zh: "Wiki 双链与相对路径自动补全", en: "WikiLink & relative path autocomplete", ja: "Wiki リンク・相対パス補完", ko: "위키링크 및 상대 경로 자동 완성" },
    keys: ["[[", "]("],
    note: {
      zh: "在 Markdown 源码区输入 [[ 补全工作区笔记与 #标题锚点，输入 ]( 补全本地文档与图片路径。",
      en: "Type [[ for workspace note & #heading completions, or ]( for local doc and image paths.",
      ja: "Markdown ソースで [[ を入力するとノートや #見出しを、]( でローカル文書・画像パスを補完します。",
      ko: "Markdown 소스에서 [[ 입력 시 노트와 #제목 앵커를, ]( 입력 시 로컬 문서·이미지 경로를 자동 완성합니다.",
    },
    tags: ["双链", "wikilink", "补全", "autocomplete", "リンク", "위키링크"],
  },
  {
    id: "csv-fill-down",
    category: "data",
    label: { zh: "CSV 选区向下填充（Excel 风格）", en: "CSV Fill Down selection", ja: "CSV 選択範囲を下方向へ一括入力", ko: "CSV 선택 영역 아래로 채우기" },
    keys: ["Ctrl+D"],
    note: {
      zh: "在 CSV / Excel 表格中选中多行后按 Ctrl+D，将首行当前列的值一键填充至所有选中行。",
      en: "Select multiple rows in CSV / Excel view and press Ctrl+D to copy the top cell downward.",
      ja: "CSV / Excel テーブルで複数行を選択し Ctrl+D を押すと先頭行の値を下方向へ一括複製します。",
      ko: "CSV / Excel 표에서 여러 행을 선택한 뒤 Ctrl+D를 누르면 첫 행 값을 아래 행들에 일괄 채웁니다.",
    },
    tags: ["csv", "excel", "填充", "fill", "一括入力", "채우기"],
  },
  {
    id: "csv-paste-2d",
    category: "data",
    label: { zh: "CSV 二维区块粘贴", en: "CSV 2D spreadsheet paste", ja: "CSV 2 次元ブロック貼り付け", ko: "CSV 2차원 블록 붙여넣기" },
    keys: ["Ctrl+V"],
    note: {
      zh: "从 Excel、Google Sheets 或数据库客户端复制多行多列区域后直接粘贴进表格，自动按需扩行。",
      en: "Paste multi-row, multi-column ranges directly from Excel or DB clients with automatic row expansion.",
      ja: "Excel や DB クライアントからコピーした複数行・複数列をそのまま貼り付け、必要に応じて行を追加します。",
      ko: "Excel이나 DB 클라이언트에서 복사한 다중 행·열 범위를 바로 붙여넣고 필요 시 행을 자동 확장합니다.",
    },
    tags: ["csv", "excel", "粘贴", "paste", "貼り付け", "붙여넣기"],
  },
  {
    id: "data-undo-redo",
    category: "data",
    label: { zh: "JSON 树/表与 CSV 表格撤销 / 重做", en: "Undo / Redo in JSON Tree/Table & CSV", ja: "JSON ツリー/表・CSV テーブルの元に戻す / やり直す", ko: "JSON 트리/표 및 CSV 표 실행 취소 / 다시 실행" },
    keys: ["Ctrl+Z", "Ctrl+Y", "Ctrl+Shift+Z"],
    note: {
      zh: "在 JSON 树形/表格视图与 CSV 表格视图中对任意原地编辑、清洗、增删行列均提供完整撤销栈。",
      en: "Full undo/redo stack for in-place edits, batch cleaning, and row/column mutations across JSON & CSV views.",
      ja: "JSON ツリー/テーブルおよび CSV テーブル内の編集・クレンジング・行列操作を自在に取り消せます。",
      ko: "JSON 트리/테이블 및 CSV 표 뷰의 모든 편집·정제·행/열 변경에 완전한 실행 취소/다시 실행을 지원합니다.",
    },
    tags: ["undo", "redo", "撤销", "重做", "json", "csv", "元に戻す", "실행 취소"],
  },
  {
    id: "json-nested-save",
    category: "data",
    label: { zh: "JSON 嵌套编辑器快捷保存", en: "Save nested JSON modal editor", ja: "ネスト JSON モーダルを即保存", ko: "중첩 JSON 모달 즉시 저장" },
    keys: ["Ctrl+Enter"],
    note: {
      zh: "在 JSON 树形内嵌转义 JSON 弹窗或表格嵌套单元格编辑器中快速校验并回写。",
      en: "Quickly validate and commit edits inside nested JSON string or cell modals.",
      ja: "エスケープ JSON 展開モーダルやテーブル内ネスト編集ダイアログから即座に反映します。",
      ko: "이스케이프 JSON 펼침 모달이나 표 중첩 셀 편집 창에서 빠르게 검증 후 반영합니다.",
    },
    tags: ["json", "nested", "modal", "嵌套", "保存", "저장"],
  },
  {
    id: "lightbox-zoom",
    category: "lightbox",
    label: { zh: "放大 / 缩小全屏图片", en: "Zoom lightbox image", ja: "ライトボックス画像を拡大 / 縮小", ko: "라이트박스 이미지 확대 / 축소" },
    keys: {
      zh: ["+", "-", "鼠标滚轮"],
      en: ["+", "-", "Mouse Wheel"],
      ja: ["+", "-", "マウスホイール"],
      ko: ["+", "-", "마우스 휠"],
    },
    note: {
      zh: "支持 50%–400% 平滑缩放查看细节。",
      en: "Smoothly inspect image details from 50% to 400%.",
      ja: "50%～400% の範囲で滑らかに細部を確認できます。",
      ko: "50%~400% 범위에서 이미지 디테일을 부드럽게 확대해 확인합니다.",
    },
    tags: ["灯箱", "lightbox", "wheel", "拡大", "라이트박스"],
  },
  {
    id: "goto-line",
    category: "search",
    label: { zh: "跳转到指定行 / 列", en: "Go to Line / Column", ja: "指定行・列へジャンプ", ko: "지정 줄 / 열로 이동" },
    keys: ["Ctrl+G"],
    note: {
      zh: "支持输入「行号」或「行号:列号」（也可直接点击底部状态栏 Ln X, Col Y 打开），跨 Markdown / JSON / CSV / 文本生效。",
      en: "Jump via `line` or `line:col` across Markdown, JSON, CSV, and Text (or click Ln X, Col Y in the status bar).",
      ja: "「行番号」または「行:列」で即移動（ステータスバーの Ln X, Col Y クリックからも起動可能）。",
      ko: "줄 번호 또는 줄:열 형식으로 즉시 이동합니다(상태 표시줄 Ln X, Col Y 클릭 지원).",
    },
    tags: ["行号", "goto", "line", "jump", "行移動", "줄이동"],
  },
  {
    id: "toggle-word-wrap",
    category: "view",
    label: { zh: "切换源码自动换行", en: "Toggle source word wrap", ja: "ソースの折り返し切替", ko: "소스 자동 줄바꿈 전환" },
    keys: ["Alt+Z"],
    note: {
      zh: "在 Markdown、JSON 与纯文本/日志 CodeMirror 源码视图中快速切换软换行。",
      en: "Instantly toggle soft wrapping in Markdown, JSON, and Text/Log CodeMirror editors.",
      ja: "Markdown・JSON・テキスト/ログの CodeMirror ソース画面で折り返しを即座に切替えます。",
      ko: "Markdown, JSON, 텍스트/로그 CodeMirror 편집기에서 자동 줄바꿈을 즉시 전환합니다.",
    },
    tags: ["换行", "wrap", "wordwrap", "折り返し", "줄바꿈"],
  },
  {
    id: "text-multi-cursor",
    category: "data",
    label: { zh: "多光标选中下一处匹配", en: "Select next occurrence (Multi-cursor)", ja: "次の一致箇所を選択（マルチカーソル）", ko: "다음 동일 항목 선택 (다중 커서)" },
    keys: ["Ctrl+D"],
    note: {
      zh: "在纯文本/日志/配置文件中连续按 Ctrl+D 添加多光标同步编辑，或按住 Alt+拖拽 进行列块编辑。",
      en: "Add cursors to subsequent identical matches in Text/Log/Config files, or hold Alt+Drag for column selection.",
      ja: "テキスト・ログ・設定ファイルで同じ語句を複数選択して同時編集（Alt+ドラッグで矩形選択も対応）。",
      ko: "텍스트·로그·설정 파일에서 동일한 텍스트에 다중 커서를 추가해 동시 편집합니다(Alt+드래그 열 선택 지원).",
    },
    tags: ["多光标", "cursor", "notepad", "マルチカーソル", "다중커서"],
  },
  {
    id: "text-bookmark-toggle",
    category: "data",
    label: { zh: "切换当前行书签", en: "Toggle line bookmark", ja: "現在行のブックマーク切替", ko: "현재 줄 북마크 전환" },
    keys: ["Ctrl+F2"],
    note: {
      zh: "在纯文本/日志编辑器行号槽标记书签（也可直接点击行号旁书签槽），支持批量复制/删除/仅保留书签行。",
      en: "Mark/unmark lines in the gutter (or click the gutter) to copy, delete, or keep only bookmarked lines.",
      ja: "ガターにブックマークを付与・解除し、ブックマーク行のみの抽出・コピー・削除を行えます。",
      ko: "거터에 줄 북마크를 표시/해제하고 북마크된 줄만 복사·삭제·유지할 수 있습니다.",
    },
    tags: ["书签", "bookmark", "notepad", "ブックマーク", "북마크"],
  },
  {
    id: "text-bookmark-nav",
    category: "data",
    label: { zh: "跳转到上 / 下一个书签", en: "Jump to previous / next bookmark", ja: "前 / 次のブックマークへ移動", ko: "이전 / 다음 북마크로 이동" },
    keys: ["Shift+F2", "F2"],
    note: {
      zh: "在纯文本/日志文档内循环定位已打书签的重点行，适合长日志排查。",
      en: "Cycle backward/forward across bookmarked lines when investigating long logs.",
      ja: "長いログの調査時にブックマーク済み行の間を循環移動します。",
      ko: "긴 로그 분석 시 북마크된 주요 줄 사이를 순환 이동합니다.",
    },
    tags: ["书签", "bookmark", "f2", "ブックマーク", "북마크"],
  },
  {
    id: "lightbox-reset",
    category: "lightbox",
    label: { zh: "恢复 100% / 切换 200% 预览", en: "Reset 100% / Toggle 200%", ja: "100% リセット / 200% 切替", ko: "100% 재설정 / 200% 전환" },
    keys: {
      zh: ["0", "双击图片"],
      en: ["0", "Double-Click"],
      ja: ["0", "ダブルクリック"],
      ko: ["0", "더블 클릭"],
    },
    note: {
      zh: "按 0 键一键重置比例，双击图片在 100% 与 200% 之间快速切换。",
      en: "Press 0 to reset zoom, or double-click the image to toggle between 100% and 200%.",
      ja: "0 キーで等倍リセット、画像ダブルクリックで 100% と 200% を素早く切り替えます。",
      ko: "0 키로 100% 초기화하며 이미지를 더블 클릭하면 100%와 200% 사이를 전환합니다.",
    },
    tags: ["双击", "double", "reset", "ダブルクリック", "더블"],
  },
];

const { lang } = useData();
const docLang = computed(() => resolveDocLang(lang.value));
const t = computed(() => UI[docLang.value]);

const activeCategory = ref<CatId>("all");
const query = ref("");

function keysFor(item: ShortcutDef, l: DocLang): string[] {
  return Array.isArray(item.keys) ? item.keys : item.keys[l];
}

const categoryCounts = computed(() => {
  const counts: Record<CatId, number> = {
    all: ITEMS.length,
    tabs: 0,
    search: 0,
    view: 0,
    tree: 0,
    markdown: 0,
    data: 0,
    lightbox: 0,
  };
  for (const item of ITEMS) {
    counts[item.category] += 1;
  }
  return counts;
});

const filteredItems = computed(() => {
  const l = docLang.value;
  const q = query.value.trim().toLowerCase();
  return ITEMS.filter((item) => {
    if (activeCategory.value !== "all" && item.category !== activeCategory.value) {
      return false;
    }
    if (!q) return true;
    const haystack = [
      item.label[l],
      item.note[l],
      CAT_LABELS[item.category][l],
      ...keysFor(item, l),
      ...item.tags,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });
});

const groupedItems = computed(() => {
  const map = new Map<Exclude<CatId, "all">, ShortcutDef[]>();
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
        <span>{{ t.title }}</span>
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
          :placeholder="t.placeholder"
          :aria-label="t.title"
        />
        <button
          v-if="query"
          type="button"
          class="shortcut-clear-btn"
          @click="query = ''"
        >
          {{ t.clear }}
        </button>
      </div>
    </div>

    <div class="shortcut-tabs" role="tablist">
      <button
        v-for="cat in CAT_ORDER"
        :key="cat"
        type="button"
        role="tab"
        :aria-selected="activeCategory === cat"
        :class="['shortcut-tab', { 'is-active': activeCategory === cat }]"
        @click="activeCategory = cat"
      >
        <span>{{ CAT_LABELS[cat][docLang] }}</span>
        <span class="shortcut-tab-count">{{ categoryCounts[cat] }}</span>
      </button>
    </div>

    <div class="shortcut-body">
      <div v-if="groupedItems.length === 0" class="shortcut-empty">
        {{ t.empty(query) }}
      </div>

      <section
        v-for="[catId, rows] in groupedItems"
        :key="catId"
        class="shortcut-group"
      >
        <h4 class="shortcut-group-heading">{{ CAT_LABELS[catId][docLang] }}</h4>
        <div class="shortcut-cards">
          <article v-for="item in rows" :key="item.id" class="shortcut-card">
            <div class="shortcut-card-top">
              <div class="shortcut-card-title-row">
                <strong class="shortcut-card-label">{{ item.label[docLang] }}</strong>
                <span v-if="item.customizable" class="shortcut-custom-tag">{{ t.customizable }}</span>
              </div>
              <div class="shortcut-key-group">
                <kbd v-for="k in keysFor(item, docLang)" :key="k" class="folio-kbd">{{ k }}</kbd>
              </div>
            </div>
            <p class="shortcut-card-note">{{ item.note[docLang] }}</p>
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
  max-width: 410px;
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
