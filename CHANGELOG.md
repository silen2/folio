# 更新日志（Changelog）

本文件记录 **Folio** 每个版本的全部新增功能、体验优化与问题修复。发布新版本时，GitHub Releases 页面会自动同步对应版本的更新说明。

## v0.14.6 (2026-12-23)

### 🐛 Bug 修复
- **Markdown 多行引用定义围栏奇偶反转核心缺陷修复（P0）**：
  - 修复 `parseReferenceLinkDefAt` 读取多行引用链接目标时未拦截 CommonMark/GFM 块级打断行（```` ``` ````、`~~~`、`---`、`===`、`$$`、`<div>`、`<!--` 等）导致代码块起始围栏被吞噬、全文围栏与数学块奇偶状态反转的问题。
- **Markdown 表格、盘古之白、脚注、预览搜索与 WikiLink 补全加固**：
  - 统一 5 处行扫描器（引用定义收集、大纲提取、围栏判断、预览分块、目录更新）的 `inGfmTable` 与 `indentState` 复位逻辑，修复紧跟 GFM 表格后的 4 空格缩进代码误判；支持合法无表头竖线的单列 GFM 表格（`Header\n| --- |\n| val |`）。
  - 重写盘古之白（Pangu）CommonMark §6.3 多行链接目标/标题状态机，修复引号标题含 `(`/`)`、`<` 开头续行、被块级标题打断的 `](` 以及链接闭合行剩余文本绕过多行注释/公式切分的问题。
  - 修复脚注引用提取的 4 处边界偏差（外层未闭合括号后的合法子链接、无左括号 `foo](bar[^2])`、GFM 裸自动链接及脚注 ID 含 `[`）与脚注定义边界（Setext `===`、GFM 表格终止与引用块内懒续行）；修复空 `- [ ]` 接 `===` 或非打断 `2. cont` 的任务行判定。
  - 修复大文档预览搜索归一化中脚注内围栏/公式提前重置抑制状态、多行脚注保留 4 空格缩进漏剥链接/注释、未闭合 inline `<!--` 跨块未复位、缺少 `indentState` 误删正文续行 `[target]: url` 以及尖括号链接与原始 HTML 标签产生幽灵计数的问题；`[[#` 标题补全自动区分重名标题并规避 `<>$|` 语法冲突，离屏跳转支持行内代码 HTML 实体标题（`` ## `a &amp; b` ``）。
- **JSON / JSONL / Schema / YAML / TOML / KV / Godot / 选区正则修复**：
  - 修复 JSONL 含 UTF-8 BOM 或 Unicode 空白导致第 0 行索引丢失与报错错位 -1、单行未闭合字符串触发 Schema 补全误删 `,`/`}`/`]`，以及 `prefixItems` 补全对前方非法 JSONL 行自增 `recordIdx` 的问题。
  - 修复 YAML 多行流式集合剥离行内注释丢失跨行 `atTokenStart`/`afterFlowOrQuoted` 状态、双引号行尾 `\` 续行转义报非法 `\ ` 错误，以及块级多行双/单引号标量报未闭合错误的问题。
  - 修复编辑多行 TOML 三引号字符串（`"""`/`'''`）丢失引号写出非法裸值、多行 TOML 内联表逗号后 `#` 注释校验失败、多行 TOML 数组/内联表含 `#` 注释回写被错包为字符串、KV `key : value` 冒号前有空格被静默丢弃或误拆含 `=` URL、KV `decodedValue` 随 `\uXXXX` 共存导致 Diff 误报 `changed`，以及 Godot 本地化 CSV 回写丢失 UTF-8 BOM 的问题。
  - 修复选区正则搜索跳过 lookbehind 内部右上下文断言（`(?<=foo$)` / `(?<=foo(?=bar))` / `(?<=foo\b)`）、`regex + wholeWord` 在 `rangeTo` 边界漏回溯、跨界匹配后未回退 `lastIndex` 跳过后续选区内命中，以及前导零量词（`\ba{00,3}`）/反向引用/八进制/非十六进制 `\x`/`\u` 归类不准的问题。
- **CSV / Excel、标签栏、弹窗协调与 Rust 编码探测修复**：
  - 修复 `>= 200 KB` `.xlsx` 重命名当前工作表时 `docIdentity` 切换引发 `CsvEditor` 短暂卸载并丢失 `pendingRenamedSheetRef`（列宽/筛选/排序/撤销栈）的问题；CSV 公式栏、多行编辑与行操作排除隐藏列及被筛选隐藏的行。
  - 修复标签栏跨固定/非固定区拖拽及混合 `[固定, 普通]` 分屏胶囊拖拽的幽灵指示线，并打通 `App` 主菜单/右键菜单、`Sidebar` 筛选面板与 `PlainTextEditor` 工具栏下拉的 `folio:dismiss-popovers` 双向互斥协调。
  - 修复 Rust `decode_text_bytes` 当首个 UTF-8 错字节落在非末尾 64 KB 窗口最后 1–3 字节时跳过错误采样导致 >64 KB GB18030/Shift-JIS 误判为 UTF-8、错误前上下文逆向扫描停在 `err_pos - 1` 丢失前文特征，以及以 `b < 0x80` 同步切碎 GB18030/Shift-JIS/EUC-KR 多字节字符（收紧为 `b < 0x30`）的问题。

### 🎨 体验与视觉优化
- **极窄桌面窗口顶栏防裁切与深色主题对比度达标**：
  - 将窄屏侧边栏动态上限收敛为 `Math.max(200, viewportWidth - 520)`，并新增 `<= 860px` / `<= 800px` 紧凑顶栏规则（自动收纳反馈气泡、按钮装饰图标与更新胶囊文字），确保 `720px` 最小宽窗口展开侧边栏并处于多语对比模式或存在更新提示时，无边框窗口控制按钮始终完整可达。
  - 将深色主题下 4 处硬编码 `#fff`/`#ffffff`（危险按钮 `.btn-danger`、标签解耦徽章 `.tab-drag-ghost-badge.is-detach`、纯文本菜单计数 `.text-menu-count` 与 JSON 行内确认按钮 `.json-inline-btn.is-confirm`）统一替换为 `var(--text-inverse)`，全面达到 WCAG AA/AAA 对比度标准。

## v0.14.5 (2026-12-23)

### 🐛 Bug 修复
- **状态栏弹窗裁切与 `.xlsx` 并发保存核心缺陷修复（P0）**：
  - 修复 `.canvas-footer` 被设置为 `overflow: hidden` 导致底部状态栏的「文件编码」与「正文缩放」向上弹出面板被完全裁切不可见的问题，并在窄画布下自适应向左对齐避免左边缘裁切。
  - 修复 `.xlsx` 异步保存期间若并发新增、复制或重命名工作表，活动工作表被回退到首个 Sheet 并丢失后续编辑的问题，同时在并发保存完成时清理已写入磁盘静态化后的陈旧公式元数据。
- **Markdown 分块脚注、盘古之白、表格、搜索与导出全面加固**：
  - 修复分块预览中容器嵌套未闭合围栏/数学块与 Type-6/7 HTML 块输出错误闭合标记、脚注内 4 空格缩进数学/HTML/注释提前截断、引用块内裸 `>` / 列表续行 / Tab 跨列缩进 / 非段落块结束后的脚注生命周期边界、引用块后紧跟顶层脚注漏采，以及单趟行内扫描对带撇号 URL（`Newton's_law`）、非链接 `](`、URI 自动链接、尖括号标题与超长未闭合 `](` 的 $O(N)$ 稳定性。
  - 修复脚注内全局引用定义的先定义优先顺序与传递脚注扫描忽略引用定义 URL 的问题；修复非分块导出/打印 PDF 未等待图片与 Mermaid 渲染及空 Mermaid 块卡满 4 秒超时、独立 HTML 导出注入标题 `id` 时误改 `data-id=""` 或属性值中 `id` 单词、以及 `normalizeChunkTextForPreviewSearch` 多行注释续行/嵌套围栏/脚注后列表引用与注释-反引号优先级问题。
  - 修复盘古之白（Pangu）多行链接 `<...>` URL、闭合行续开第二个多行链接、行内数学/注释内 `](` 及平衡括号 $O(N^2)$ 退化；修复 GFM 表格后紧跟空列表标记、4 空格缩进代码或 `2. [ ]` 任务、围栏/数学/注释后残留 `inGfmTable`、偶数反斜杠 `\\|` 单元格、` ```code``` ` 行与第 0 行/表后 `Enter` 自动续行，以及 UTF-8 BOM Frontmatter、含 `|` 标题的 `[[#` 补全与双栏对比单侧滚动隔离。
- **JSON / JSONL / Schema / YAML / TOML / XML / KV / Godot / 选区正则修复**：
  - 修复 JSONL 严格模式索引器放行未闭合对象/数组、尾逗号、注释及非法字符串转义导致报错行号漂移的问题，并将非法行回滚从 $O(N^2)$ 优化为按行记录键的 $O(N)$；为 JSONL 面包屑补齐 `$[recordIdx]` 索引并采用预计算行映射消除光标移动重复解析与空行/EOF 越界。
  - 修复 YAML 根级 `&anchor` 后同缩进映射/块标量解析失败、`- &empty` 吞并后续兄弟列表项、多行流式集合跨行引号 `#` 截断与 $O(L^2)$ 重扫；修复 TOML 点分键穿过隐式表后仍可重开子表、XML `xml:space="preserve"` 内注释被移除及非法 DOCTYPE 放行、KV 配置 `preserveUnicodeEscapes` 叠加 `encodeUnicode` 反斜杠翻倍及 Windows 盘符根 `C:\` / 注释 / 空行误续行。
  - 修复 Godot 剧情试读忽略混合大小写语种键（如 `zh_CN`）、`+` 前缀大整数转换（同时拦截无效双符号 `+-`）、弹窗单文档校验误判 JSONL、`csvAsync.ts` 终止旧 Worker 监听与超时期限未重置导致的连锁超时、以及选区正则右边界断言对字符类 `[\w$]+` / 组内分支 `foo(x|\b)` / 可空 `\b`/`\B` / `\cm` 与 `\\r\n` 的误判。
- **CSV / Excel 工作台、标签栏与 Rust 后端修复**：
  - 修复退出分页对比回到 CSV 表格时因 AG Grid 销毁过渡期调用 `api.getColumnState()` 引发的空指针崩溃，并为全量 `gridRef`/`csvGridRef` API 调用补齐 `isDestroyed?.()` 守卫。
  - 修复 `CsvCleaningModal` 合并列后 `targetCol` 索引偏移、公式栏粘贴多行文本未自动展开多行输入框、`.xlsx` 公式列无缓存 `<v>` 丢列、增删复制工作表未重置查找状态、`.tsv` ↔ `.csv` 重命名未同步分隔符覆盖、`ConfirmDialog` 异步保存期间二次点击取消/不保存竞态、`TabBar` 固定+非固定交换胶囊拖拽误判、`handleJsonAction` 过期快照与模板内容嗅探、以及 `CHANGELOG` 缩进续行解析。
  - 修复 Rust `LineMatcher` 含 `İ`/`ẞ` 等长抵消 Unicode 搜索偏位、`decode_text_bytes` 两窗口采样（兼顾 >64 KB 欧文/西里尔有损 UTF-8 与含 2 字节 UTF-8 兼容头的 GB18030/EUC-KR/Shift-JIS 文件防误判乱码），以及 `delete_workspace_entry_with` 放行普通文件带尾部 `/` 或 `/.` 路径的问题。

### 🎨 体验与视觉优化
- **窄窗顶栏、工具栏换行与弹窗层叠防遮挡**：
  - 修复 `.csv-filter-bar > .tool-group` 缺少自动换行导致 CSV 与 JSON 树形工具栏右侧按钮被硬裁切不可达的问题，并同步支持 Markdown 与 CSV 工具栏自动换行；优化窄窗顶栏（`<= 960px` / `<= 800px`）紧凑排版与侧边栏动态最大宽度限制，确保 `720px` 极窄窗口（含对比模式）下无边框窗口控制按钮始终完整可见。
  - 提升 `.canvas-topbar` 层级并打通 `folio:dismiss-popovers` 联动，消除 JSON「智能处理」/「Schema」弹窗与 `Ctrl+F` 查找栏及顶栏「文档菜单」的层叠冲突，同时为 JSON 与状态栏弹窗补齐容器感知左右对齐与纵向滚动。
  - CSV 统计栏在存在任意筛选（列筛选、分组筛选、快速筛选或翻译审校筛选）时展示一键「清除筛选」按钮，聚焦行被滤除时自动清空公式栏残留值；将列管理弹窗纵向重排按钮文案修正为「上移 / 下移」，命令面板执行前自动关闭浮动菜单，并保证 Frontmatter 标签、代码复制按钮与侧边栏搜索标签保持单行排版。

## v0.14.4 (2026-12-22)

### 🐛 Bug 修复
- **顶部标签切换与 `.xlsx` 保存核心缺陷修复（P0）**：
  - 修复真实 Chromium / WebView2 环境下点击顶部标签页无法切换当前文档的问题：`TabBar` 改为仅在指针拖拽超过阈值后才调用 `setPointerCapture`，不再在 `pointerdown` 阶段劫持内层 `<button role="tab">` 的点击事件。
  - 修复 `.xlsx` 活动工作表名含首尾空格等字符、经 `sanitizeSheetName` 规范化保存后 `activeSheet` 未同步更新导致后续编辑永不标脏、`Ctrl+S` 早退与切表静默丢数据的问题。
- **Markdown 分块脚注、表格、导出与搜索全面加固**：
  - 修复 `See note[^1]:`（后接冒号）与 `\\[^1]`（转义反斜杠）跨块脚注漏采及定义消失问题；修复无空行紧跟脚注的 `<!-- comment -->` / HTML 块 / `$$` 数学块未中断脚注吞并正文、`inGfmTable` 未在 `#`/`>`/列表/`---`/`[^fn]:` 重置、`formatAllMarkdownTables` 误把紧跟表格的脚注改成表格行、引用块/列表内嵌套脚注漏采、以及行内注释/数学中 `[^id]` 产生幽灵脚注的问题。
  - 修复跨块重复 `user-content-fnref-*` DOM ID、多引用 `↩²` 回跳与传递脚注幽灵回跳、含 `-<数字>` 后缀（如 `[^note-1]`）及中文/百分号 ID 离屏回跳、`<UnifiedFootnotesSection>` 缺失 WikiLink/GitHub 告警/行号映射，以及分块预览搜索忽略脚注区与统计多行注释/引用定义/续行幽灵匹配的问题。
  - 修复超大 Markdown 导出 HTML/复制富文本/打印 PDF 未等待离屏 Mermaid 渲染而输出 `"正在渲染图表…"` 占位框、超时后 `forceRenderAll` 泄漏、独立 HTML 与富文本预设把 `#footnote-label` 渲染成大号 H2、`formatNormalizedRefDef` 破坏含反斜杠路径与放行不平衡括号、2–3 空格缩进脚注数学续行漏载 KaTeX、空有序列表项 `1.` 拆块、`SplitCompareView` 内 `[[#Heading]]` 跳转失效、非分块含脚注标题大纲 slug 失配、虚拟大纲缩减后空白以及尾块未闭合围栏中断跨块引用/脚注的问题。
- **YAML / TOML / XML / KV / Godot / JSON Worker / Schema / Excel / 选区正则修复**：
  - 修复 YAML 锚点 `&name` 破坏后续流式集合与带 `#`/`:`/`,` 引号串、`countFlowBalance` 误把流式 URL 冒号当引号起点、带引号字面键 `"<<": ...` 被误当合并键丢失，以及 `"... foo"` 往返被吞为空文档的问题。
  - 修复 TOML 校验器漏检点分键重复与标量/表前缀冲突并支持双引号键内 8 位 `\UXXXXXXXX` 转义；修复 XML `xml:space="preserve"` 内子元素 `xml:space="default"` 局部恢复格式化/压缩失效，并拦截畸形 `<!foo>` 声明与 DOCTYPE 注释内非法 `--`。
  - 修复 KV 双引号值含 `\f` 的 Windows 路径（如 `C:\Users\qa\file.txt`）与混合 `\n`/`\\new`/`\\u0041` 编辑保存破坏、`.env`/`.ini` 尾随 `\` 误当续行删除下一行键、字面键 `export = true` 无法更新、清空带行内注释的值把注释变成值、TOML 多行数组内三引号 `]` 提前截断，以及单引号字面量误解码 `\uXXXX` 的问题。
  - 修复 Godot `isJumpIdArray` 永远返回 `true` 导致隐藏嵌套对话节点与误识别非对话表；修复 `jsonAsync.ts` 终止旧 Worker 后迟到 `onerror` 杀死新 Worker；修复 `JsonTreeView` >64 KB 绑定 CSV 抽样漏刷、带 `+` 前缀大整数精度丢失、JSONC 去尾逗号列号偏移 1 位、以及 JSONL Schema 映射计入非法行导致报错行号漂移的问题。
  - 修复 `translateExcelSharedFormula` 误改 CJK/ASCII 3D 跨表引用（`表A1:表A3!B2`、`Q1:Q4!B2`）与 Unicode 定义名、`encodeOoxmlXstring` 破坏相邻 `_x000D_x000A_`、选区正则右边界误匹配 `$`/`\b`/`(?!...)` 或漏匹配 `(?=...)`、新建模板未传格式绕过 YAML/JSON 转义并截断 `Release 0.14` 点分名，以及 `.env.<custom>` 被 `joinEntryPath` 追加 `.txt` 的问题。
- **Rust 后端解码、单实例冷启动、并发保存与 CI 校验修复**：
  - 修复 `decode_text_bytes` 固定从字节 0 采样 64 KB 导致含 >64 KB 纯 ASCII 头的 Shift-JIS / EUC-KR / 有损 UTF-8 文件误解码为 GB18030 乱码（现锚定首个非 ASCII 字节起采样）；修复 `LineMatcher` 含大小写展开 Unicode（`İ`/`ẞ`）时搜索片段偏位问题。
  - 将 Rust `PendingOpenTargets` 合并为单锁原子状态消除冷启动 TOCTOU 竞态，并修复前端 `getStartupTargets` 与 `drainPendingOpenTargets` 异步竞态丢文件、双点保存/并发 `safetyConfirm` Promise 挂起、`handleJsonAction` 切标签覆盖错标签页、切换 `.xlsx` 工作表时查找索引陈旧，以及 `.github/workflows/release.yml` CHANGELOG 正则与环境变量注入问题。

### 🎨 体验与视觉优化
- **层叠遮挡、快捷键冲突与窄屏排版打磨**：降低 `.json-code-toolbar` 层级（`z-index: 10`）并支持窄窗自动换行，根治遮挡 `Ctrl+F` 查找栏与顶栏 `⋯` 文档菜单及右侧按钮裁切问题；在捕获阶段优先处理 `Ctrl+/`、`Ctrl+P`、`Ctrl+Shift+P`，避免 CodeMirror 聚焦时按 `Ctrl+/` 静默注释当前行。
- **状态栏、顶栏、沙盒横幅与分组图优化**：修复窄屏下状态栏光标/编码/未保存徽标多行折行裁切、顶栏文件名压为 0px、沙盒横幅截断汉字无省略号与标签下伸字母微裁；CSV 分组统计饼图排除非正分组时明确显示已排除数量提示，并统一柱状图尾部负值归并后的百分比归一化口径。

## v0.14.3 (2026-12-22)

### 🐛 Bug 修复
- **超大 Markdown 分块预览导出、脚注与边界全面修复**：
  - 修复超大 Markdown（`>= 80 KB` 或 `>= 1,200 行`）导出 HTML、复制富文本与打印 PDF 仅输出当前视口分块并夹带占位块的问题（导出/复制/打印前自动全量挂载全部分块并剥离 `.md-chunk-placeholder`）。
  - 修复 `collectDefinedMarkdownRefLabels` 快速路径漏判无空格 CommonMark 引用定义（如 `[id]:https://...`）与 CRLF 换行的问题，避免大纲/WikiLink/盘古之白连带错乱。
  - 新增跨分块 GFM 脚注全篇解析、统一编号与文档末尾 `<section class="footnotes">` 统一渲染及反向跳转；修复容器前缀引用定义渲染成垃圾块、未闭合尾围栏倾倒引用定义、HTML 块/注释/数学块紧贴代码围栏、`hasPotentialMarkdownMath` 注释内反引号、双空行列表项拆块、自动编号列表切分重置序号、CRLF 预览搜索、分块高度缓存失效、`SplitCompareView` 交换串状态、任务复选框局部回退、非分块分栏同步滚动 `ResizeObserver` 目标错误以及 WikiLink 离屏标题跳转。
- **YAML / TOML / XML / KV / JSON / Godot 深度解析修复**：
  - 修复 YAML 多行流式集合 `,` / `:` 后含 `#` 引号串被截断、根级/数组项多行流式集合与锚点 `&a` / 流式对象别名 `*ref` 缺失及 `{1, 2}` / `[1]+[2]` 畸形输入误放行。
  - 修复 TOML 1.0 `[[array]]` 下重复子表 `[array.sub]` 被误拒、数组/内联表内三引号与多行数组 `#` 注释校验问题；修复 XML 格式化遇到标签间空格/注释、DOCTYPE 注释内单引号、Unicode 标签/属性名及 `<root/ >` 边界问题。
  - 修复 KV 双引号值含 `\n`/`\t`/`\r` 零修改回车被双转义、单行 TOML `"""..."""` 及 Java `.properties` 转义分隔符 `http\://` 解析错误；统一 `diagnoseJsonSyntax` 与 `detectJsonDialect` 判定（修复 `.jsonc` 与纯基本类型 JSONL 误报）；JSON Worker 超时重启仅中止超时请求并无感重放其余并发请求。
  - 修复 Godot BBCode 方括号文案 `[Press [b]E[/b] to open]` 误吞标签、多 CSV 写回陈旧缓存与并发竞态、JSONPath `$..[?(@.msg =~ /\[/)]` 递归正则过滤，以及 Godot 剧情试读字典型选项与数字型 `next_ids` 支持。
- **CSV / Excel、本地历史、图片压缩与标签壳层修复**：
  - 修复未保存有损 `.xlsx` 触发「仍要保存」确认弹窗后中断关闭/切工作区/安装更新流程、异步保存期间并发改动工作表状态被回滚、保存后未更新字节数与警告标志的问题；修复 CSV 列重排绕过 `.xlsx` 公式清理与筛选态 2D 粘贴漏扩 `rawHeaders`。
  - 修复 `translateExcelSharedFormula` 误改结构化引用 `[@Q1]` / 表名 `S1!A1` 与漏移整列/整行区间（`A:A` / `1:1`）及 1,048,576 最大行校验；修复 CSV 分组图 `Infinity` 溢出、小数柱坍塌、非对称零轴越界、正负混合超 12 组饼图丢正数及 SVG XML 控制字符转义，并在空数据集时禁用导出按钮。
  - 修复 `imageCompress.ts` 压扁动态 APNG / 动态 WebP 及超长滚动截图（`> 16,383 px`）画布空白风险；将 `localHistory.ts` 全局 400 条上限裁剪与路径迁移/删除改为 `by_created` 索引游标，避免每次保存全库反序列化拉爆内存。
  - 修复固定+非固定标签交换对比后拖拽其他标签贴靠胶囊边缘意外拆开对比的问题；统一标签右键「分页对比」与 `Ctrl+\` / 拖拽对比的启用范围。
- **Rust 后端安全、性能与单实例冷启动加固**：
  - 加固 Rust 文本/二进制导出路径校验（拦截尾部目录语法、`..`、符号链接/NTFS Junction、目录覆盖与 100 MB 文本上限）；`decode_text_bytes` 改为 64 KB 前缀采样 + `HashSet` 查表 + 单次全量解码；`search_workspace` 与 `SearchModal` 上下文预览限制超长压缩单行（400/600 字符）防止 IPC 与高亮卡顿。
  - 新增 Rust 单实例待消费队列（`drain_pending_open_targets`），根治冷启动同时打开多文件时第二个文件被丢弃的竞态；修复 `rename_workspace_entry` 不存在同名静默成功及缺少瞬态重试、`resolve_cli_targets` 破坏前导空格与 `-` 前缀文件、`reveal_in_explorer` 异步化及 Windows 盘符根引号转义、`watcher.rs` 忽略缓存上限与目录移动失效，以及 `desktop.ts` 虚拟沙盒守卫与虚拟 FS 父目录/C1 控制字符一致性。

### 🎨 体验与视觉优化
- **快捷键录制与 Diff 窄屏顶栏打磨**：`SettingsModal` 快捷键录制器补充核心编辑键保护（`Ctrl+C/V/X/A/Z/Y/D`、`Alt+Z`、`F2` 等）、IME 防护、`Ctrl+Backspace` 防误清并新增内联冲突提示；`SplitCompareView` 四种 Diff 模式顶栏接入横向滚动操作条并固定右侧交换/关闭按钮。
- **全量国际化、模板转义与发布链路加固**：为 `ErrorBoundary` 兜底页、底层 YAML/JSON/Excel 解析错误与内置 Markdown/CSV 模板正文（含多语言表 `ko` 列）补齐四语本地化，修复新建弹窗中文态显示 `"Text"` 的遗漏并按格式自动转义模板 `{{title}}`、限制自定义模板 128 KB 体积上限并支持 `.env.<custom>`；同步更新英文首页 Bento 卡片、修正 `changelog.ts` 章节分类与围栏跳过，并在 CI 发布流水线新增标签与四处版本号一致性断言。

---

## v0.14.2 (2026-12-21)

### 🎨 体验与视觉优化
- **超长 Markdown 窗口化分块预览与长目录虚拟化**：
  - 新增 CommonMark 安全分块引擎（`markdownChunks.ts`）：超过 `80 KB` 或 `1,200 行` 的 Markdown 自动在安全顶层边界切分为独立区块，仅挂载当前视口及预渲染窗口（约 5–8 块），离屏区块以轻量高度占位渲染并通过 `ResizeObserver` 补偿上滑高度变化，实测 40,652 行（2.30 MB / 1,679 代码块）报告从十几秒卡死优化至秒级流畅打开且保留完整代码高亮。
  - 无段落级数学公式特征的分块自动跳过 `remark-math` / `rehype-katex` 扫描；全局标题 slug、跨分块引用链接 `[text][ref]`、`#anchor` 锚点跳转与预览内 `Ctrl+F` 跨分块全量搜索/定位全部完整保持，`SplitCompareView` 分页对比同步受益。
  - 右侧目录大纲在闭合态不再挂载标题按钮，展开且标题超过 `120` 条时自动启用固定行高虚拟滚动，上千条标题亦可 60fps 滑动并一键跳转至离屏分块。

### 🐛 Bug 修复
- **消除大文档 DOM 查询、滚动回流与状态栏分配风暴**：
  - 修复 `MarkdownEditor` 标题滚动追踪在每帧对全部标题循环执行 `container.querySelector` 导致的 `O(H × DOM)` 卡死问题（分块态改为 `O(log C + log H)` 二分定位，非分块态改为单次遍历缓存 `Map`），并缓存分栏同步滚动的 `[data-source-line]` 锚点。
  - 修复 `activeMdTable` 守卫条件误用 `&&` 导致每次移动光标都全量扫描整篇文档的问题；本地编辑时跳过冗余 `view.state.doc.toString()` 拷贝；`<CodeBlockCard>` 改为点击「复制」时懒提取纯文本。
  - 将 `StatusBar` 的行数统计、阅读时长估算、换行符与 JSON 校验改为零正则单趟扫描 + `useMemo` 缓存，并为 `extractFrontmatter`、`preprocessWikiLinks` 与 `collectDefinedMarkdownRefLabels` 补齐快速路径。

---

## v0.14.1 (2026-12-20)

### 🐛 Bug 修复
- **KV 配置双击行内编辑与解析器全面修复**：
  - 修复 KV 配置透视表整行点击跳回编辑模式导致双击值无法触发原地编辑的 P0 阻断问题（行号/键名负责跳转，双击值或点击编辑按钮平滑原地修改），并在切换文件/模式/解码选项时自动清理编辑态与手动语法覆盖。
  - 修复 `parseKeyValueConfig` / `updateKvConfigEntryValue` 对 TOML `[[array.of.tables]]` 与多行项、含 `=` 引号键名、Windows 路径反斜杠重复转义、双引号 `\uXXXX` 回写及无注释值包含 `#` 时的自动引号保护；`computeKvConfigDiff` 与「自动解码 `\uXXXX`」开关实时联动。
- **YAML / TOML / XML 校验、格式化与语法高亮加固**：
  - YAML 校验与转 JSON 改为无损序列化（杜绝 >15 位大整数哨兵泄露），补充拒绝 Tab 缩进、未闭合引号、括号不匹配与多文档 `---` 全量校验。
  - XML 格式化/压缩升级为树形序列化，完整保留 `xml:space="preserve"`、混合内容（`<p>Hello <b>world</b></p>`）、行内标签间空格、叶子文本空白与 CDATA；校验器补充拦截未加引号属性、重复属性、注释内 `--` 与根外 CDATA。
  - TOML 校验器支持多行三引号内的 `\"` 转义及 4/5 引号结尾、规范化键名查重、跨节重复 `[table]` 表头检测与内联表递归查重；同步修复 YAML / TOML / XML CodeMirror 6 高亮词法边界。
- **分页对比 Diff 布局与合并修复**：
  - 为 `.text-diff-table` 增加 `<colgroup>` 固定列宽，彻底修复首行为差异块操作栏时行号列被均分为 25% 宽度的布局错位，并优化窄分栏下对比顶栏横向滚动与交换/退出按钮防裁剪。
  - 收紧「配置 Diff」触发条件（不再误将 `.xml`/`.log`/`.sql`/`.yaml` 识别为 KV 配置）；JSON 结构合并支持无注释尾逗号 JSONC，并对跳序数组元素新增给出明确提示而非静默无变更；文本 Diff 合并修复空/单行目标文件 CRLF 继承与尾随空行保留。
- **CSV 分组 SVG 图表、Excel 共享公式与跨表对比修复**：
  - 分组聚合 SVG 柱状图支持负数数值列与零轴双向柱形展示，不再在全负数时静默回退行数；饼图过滤非正值切片并在无可绘正数时给出明确提示；重构按视觉宽度截断 CJK 标签与环形中心字号自适应，避免文字重叠与截断。
  - `.xlsx` 解析器支持展开 OOXML 共享公式（`<f t="shared" si="..."/>` 相对引用偏移与 `$` 绝对锚点）；编辑单元格或增删行列时自动同步清理失效公式缓存，复制工作表同步保留公式，文件监听热重载同步更新公式与有损保存警示状态。
  - 跨表对比弹窗（`XlsxSheetDiffModal`）强制按逗号解析内部 CSV（防止含分号单元格错列）、自动同步删除/重命名后的工作表选项、在超过 500 行时展示截断提示，并在切换文件/工作表时自动收起。
- **应用壳层、异步贴图、模板弹窗与焦点恢复修复**：
  - 修复 Markdown 异步压缩/粘贴/拖入图片时切换标签页或工作区可能导致的错写与孤立图片写入。
  - 修复新建弹窗保存自定义模板后下拉选项被重置、未继承 `.yaml`/`.toml` 等建议后缀、含点号文件名（如 `app.prod`）未补全模板后缀及按 `Esc` 误关整窗问题；模板内容写入失败时自动刷新目录树保持一致。
  - 修复 `<Modal>` 在含 `autoFocus` 输入框弹窗关闭后无法还原焦点至原触发元素的问题；快捷键录制期间停用焦点环拦截 `Tab`；命令面板与快速打开支持容器级 `↑↓` 导航，统一 `file.toggleCompare` 与 `Ctrl+\` 行为、同步编辑器自动换行/空白字符开关至命令面板、禁用源码态大纲命令、点击「检查更新」自动打开设置反馈状态，并补齐 `Ctrl+,` 的 `event.code === "Comma"` 兼容与工作区切换弹窗清理。
- **Rust 后端与多语言更新日志加固**：
  - 将 `save_workspace_image`、`copy_image_to_workspace_assets`、`create_workspace_entry`、`rename_workspace_entry` 与 `resolve_drop_target` 迁移至 `spawn_blocking` 异步执行；粘贴存图改用原子临时文件写入；`resolve_drop_path_with_root` 同步剥离 `workspace` 的 Windows `\\?\` 前缀并更新不支持扩展名报错提示；虚拟工作区同步拦截带尾空格的 DOS 保留设备名；更新日志解析器支持日/韩文分区图标识别。

### 🎨 体验与视觉优化
- **四语在线操作手册与架构文档全量对齐**：同步更新中/英/日/韩全部格式指南与使用指南（21 种支持格式、命令面板、YAML/TOML/XML 工具、KV 行内编辑、四格式 Diff 合并、SVG 图表、`.xlsx` 公式与跨表对比、WebP 图片压缩与文档模板）以及 `docs/architecture.md`。

---

## v0.14.0 (2026-12-20)

### ✨ 新增功能
- **统一命令面板（`Ctrl+Shift+P`）**：
  - 支持模糊子序列、英文关键词与中文全拼/首字母高亮检索全工作区与当前格式上下文命令（文件、视图、Markdown、JSON、表格、纯文本、主题语言与应用操作），最近执行命令自动置顶，并在主菜单、设置保留键与快捷键速查中完整联动。
- **原生 `.yaml` / `.yml` / `.toml` / `.xml` 全链路支持**：
  - Rust 后端白名单、系统打开文件选择器与左侧展开式筛选器扩展至 **21 种扩展名**；内置零外部依赖的 CodeMirror 6 语法高亮（YAML / TOML / XML）。
  - 纯文本工作台工具栏按格式自动呈现上下文工具：YAML 一键语法校验与转格式化 JSON 复制；TOML 语法校验（含表头/多行串/重复键检查）及 KV 透视；XML 标签栈校验、美化缩进格式化与空白注释压缩。
- **KV 配置检查器原地编辑与「配置 Diff」对比模式**：
  - 在 `.properties` / `.ini` / `.env` / `.conf` / `.toml` 的分析阅读模式中，支持双击键值或点击编辑按钮原地修改配置值，完整保留注释、空行、引号、续行与换行符，且在解码模式下编辑 Java `.properties` 时自动回写 `\uXXXX` 转义。
  - 在分页对比（`SplitCompareView`）中打开两份配置文件时自动提供 **「配置 Diff」** 模式，按 `[section]` 与键名结构化展示新增 / 删除 / 变更项，支持仅看差异与 `\uXXXX` 解码切换。
- **分页对比轻量级单向合并（文本 Diff & JSON 结构 Diff）**：
  - 在 **文本 Diff** 每个差异块顶部新增 **「采用左侧 →」** 与 **「← 采用右侧」** 按钮，一键将单块变更合并到另一侧并保留目标文件换行符；在 **JSON 结构 Diff** 每条差异行新增字段级单向合并，自动保留缩进与长整型精度。
- **CSV 分组聚合纯 SVG 可视化图表 + Excel 原始公式查看与跨表 Diff**：
  - 在「按列分组聚合统计（Group By）」弹窗新增 **表格 / 柱状图 / 饼图** 切换，支持悬浮高亮、点击图元反选筛选主表格，以及一键 **「导出 SVG」** 矢量图。
  - 解析 `.xlsx` 时自动提取单元格原始 `<f>` 公式，在顶部编辑栏以只读 `fx =...` 胶囊展示并支持单击复制；多 Sheet `.xlsx` 底部工作表栏新增 **「跨表对比」** 弹窗，支持在同工作簿内按行号或主键对比任意两张工作表。
- **Markdown 粘贴图片自动压缩（WebP）与新建文档内置/自定义模板**：
  - 在 **偏好设置 → 阅读与编辑** 新增 **「粘贴图片自动压缩为 WebP」** 开关，粘贴截图时通过 Canvas 自动缩放超宽图并转为轻量化 WebP（保留 GIF / SVG 原图），保存后提示节省体积。
  - 新建文件弹窗支持按类型选用内置模板（技术设计文档、会议纪要、工作周报、应用配置、任务清单、多语言表、YAML / TOML / `.env` / XML 等，自动替换 `{{title}}` / `{{date}}` 并补全后缀），支持一键 **「将当前文档存为模板」** 与删除自定义模板。

### 🐛 Bug 修复
- **样式层叠、滚动与布局修复**：重排 `overlays.css` 导入顺序并加固复合选择器，修复 7 类宽弹窗被误截断与 JSON 工具栏换行变形；修复 `.properties` KV 分区高度坍塌、专注模式退出胶囊移至右下角、CSV 筛选条窄屏溢出、侧边栏筛选浮层动态高度与空态一键复位，以及暗黑主题对比度细节。
- **拖拽、对比与快捷键加固**：标签拖拽增加 Pointer Capture、`pointerId` 校验与右键中断保护，并修复双栏对比固定/交换同步及 `Ctrl+\` 后台对比处理；完善系统保留快捷键与输入法（IME）组合态拦截。
- **解析器安全与数据一致性加固**：新增全局 React `ErrorBoundary`；全面加固 JSON / YAML / Schema / 代码生成遍历深度上限与大文档迭代器防栈溢出，修复 YAML 50k 展开预算与 `.xlsx` 128 MB 解压上限；新增含公式/样式 `.xlsx` 覆盖保存确认、JSONC 移除注释确认、CSV 原始表头保真、JSON CRLF 保留与本地历史原子事务；Rust 后端修复 GB18030 与 UTF-8 误判，将重 I/O 命令全面迁移至 `spawn_blocking` 异步执行，并统一采用带 Windows 重试与隐藏/系统属性保留的原子写入。

---

## v0.13.16 (2026-12-18)

### 🎨 体验与视觉优化
- **侧边栏文件筛选支持点击大类展开小类扩展名（三态勾选 + 一键全选）**：
  - 将左侧文件树筛选升级为「4 大类可展开 + 17 项细分扩展名」树状筛选器：默认保持 **Markdown**、**JSON**、**文本与日志**、**表格与 Excel** 4 个清爽大类，点击大类行或右侧箭头可展开紧凑双列小类勾选网格，精准按后缀过滤（如单独隐藏 `.log` 保留 `.txt`/`.properties`，或只看 `.xlsx` 隐藏 `.csv`）。
  - 大类复选框全面支持全选 / 半选（`indeterminate`）/ 未选三态并附带选中计数角标（如 `7/8`）；底部汇总显示总计已选小类数（`已选 17/17`），局部过滤时自动亮起筛选图标并提供「全选」一键恢复按钮。
  - 在 `contracts.test.ts` 新增跨层契约校验，确保侧边栏小类清单与 Rust `workspace.rs` 支持白名单 100% 对齐，并同步中/英/日/韩四语词条。

---

## v0.13.15 (2026-12-18)

### 🎨 体验与视觉优化
- **分页对比 2 标签拖出拆分、胶囊一键解开与 `Ctrl+\` 快捷键**：
  - **2 个标签也能直接拖动解开**：按住合并胶囊内的任意标签，拖出胶囊左/右侧空白处或向下拖离标签栏时，胶囊呈现虚线拆分态且浮窗显示「拆分标签」，松手即立即解开分页对比并按拖拽方向放置标签（不受标签数量限制）。
  - **胶囊左侧分屏图标支持点击解开**：合并胶囊左侧图标升级为可点击按钮，悬停切换为断开图标，单击即可一键取消分页对比。
  - **新增 `Ctrl+\` 全局快捷键**：一键将当前标签与相邻标签开启或退出分页对比（同步纳入设置页系统保留键、应用内快捷键速查弹窗与四语在线快捷键检索中心）。

---

## v0.13.14 (2026-12-18)

### 🎨 体验与视觉优化
- **顶部标签支持直接拖拽排序与拖拽合并分页对比**：
  - 将标签栏拖拽从 HTML5 原生拖拽全面重构为 Pointer Events（`pointerdown`/`pointermove`/`pointerup`），配合跟随鼠标的悬浮标签胶囊、边缘蓝色插入线、溢出自动横向滚动与 `Esc` 取消，彻底兼容 Windows 桌面端外部文件拖放而不被拦截。
  - **一键拖拽合并对比**：将任意标签拖到另一标签中央高亮区（浮窗提示「合并对比」）或将非当前标签拖入下方文档画布，松手即自动排齐相邻并合并为分页对比胶囊进入双栏对比（兼容固定与非固定标签跨区合并）；在已对比组内互拖可交换左右栏，拖离至非相邻位置则自动解除对比。

### 🐛 Bug 修复
- **修复 Windows 桌面端顶部标签无法拖动排序的问题**：
  - 移除 `TabBar.tsx` 对 HTML5 `draggable` 的依赖，解决 Tauri v2 Windows WebView2 开启原生拖放（`dragDropEnabled: true`）后拦截页面内所有 HTML5 拖拽导致标签无法移动的问题；补充 `arrangeTabsForCompare` 与显式 `before`/`after` 定位排序及四语本地化词条。

---

## v0.13.13 (2026-12-18)

### 🐛 Bug 修复
- **修复 JSON 源码编辑页缺少滚动条且鼠标滚轮无法滚动的问题**：
  - 为 `JsonEditor.tsx` 的 `<CodeMirror>` 补齐 `json-cm-editor` 容器类，并在 `editor-json.css` 中为 `.json-stage` 与 `.cm-theme-*` 补齐 `display: flex; flex-direction: column;` 与 `height: 100%; min-height: 0; overflow: hidden;` 高度约束，解决 CodeMirror 内部 `.cm-scroller` 被内容撑开而不触发内部滚动、导致右侧/底部滚动条消失且鼠标滚轮失效的问题；同步为 JSON 工具栏、面包屑栏、诊断条与 `.csv-filter-bar` 补充 `flex-shrink: 0`。
  - 在 `contracts.test.ts` 新增跨层静态契约测试，确保全仓所有 `<CodeMirror>` 挂载点均显式绑定带 `height: 100%` 与 `min-height: 0` 的 CSS 规则，杜绝同类布局回归。

---

## v0.13.12 (2026-12-15)

### 🎨 体验与视觉优化
- **弹窗键盘无障碍、快捷键防冲突与离线存储加固**：
  - 为 `Modal` 补齐顶层弹窗 `Tab`/`Shift+Tab` 键盘焦点陷阱与关闭后焦点自动恢复；`SettingsModal` 录制快捷键时自动拦截 `Ctrl+S`/`Ctrl+P` 等系统保留快捷键及相邻搜索键冲突。
  - 为 `localHistory` 补齐 IndexedDB 异常断连后的句柄失效重建与内存回退 LRU 上限（25 个文件）；对齐浏览器沙盒与演示工作区的文件名/路径校验规则；移除 `workspace.css` 中覆盖缩放按钮默认/修改态的重复样式。
  - 重写 `docs/architecture.md` 为完整的系统架构文档，并同步修正四语 `README` 与操作手册中过时的安装包版本、编码数（7 种）、快捷键数（43 项）与界面语言数（4 种）。

### 🐛 Bug 修复
- **数据安全、Rust 后端编码与多窗口目录监听**：
  - 修复外部文件修改/删除横幅点击「保留内容」关闭后，`Auto-Save` 仍会静默覆盖磁盘新内容或重新复活已删除文件的高危问题，改为要求用户显式手动保存。
  - Rust `decode_text_bytes` 将 `UTF-8` 纳入候选编码评分，防止含孤立非法字节的 UTF-8 文件被永久误解码为 GB18030 乱码；Unix 原子写入以 `0o600` 创建临时文件并继承原文件权限，保护 `.env` 等敏感配置文件权限不被放宽。
  - Rust `watcher.rs` 捕获 OS 事件缓冲区溢出（`need_rescan()` / `Err`）并推送全量重扫信号，同时将 `workspace-changed` 广播改为按窗口定向 `emit_to`（前端同步切为当前窗口监听），彻底消除多窗口 `N×` 广播风暴；前端统一 `savingPathsRef` 路径键归一化并过滤自身保存引发的冗余重扫与图片缓存清空。
- **App 壳层、正则查找替换与路径同步**：
  - 在 CSV 表格视图触发 `Ctrl+H` / 替换操作前自动刷入当前单元格编辑并切换至源码视图，防止纯文本替换破坏列分隔与引号结构。
  - 为 `search.ts` 正则查找与替换引入 CRLF 规范化视图与 `O(log K)` 偏移双射，确保 Windows `\r\n` 文件执行 `^\s*$`、`\s+$` 等正则替换时绝不撕裂换行符。
  - 文件重命名/删除同步更新或清理 `recentFiles`；修复工作区外独立 `.md` 文件粘贴与预览本地图片、项目搜索切入文件内查找时的模式/开关状态重置、`scrollToHeadingInArticle` 锚点一致性，以及自定义搜索快捷键穿透问题。
- **Markdown 解析内核、文档体检与导出**：
  - `MarkdownHealthModal` 在工作区 `.md` 文档超过 300 篇或任意读取失败时禁用孤立附件一键清理，且将普通 Markdown 链接引用的图片纳入已引用集合，杜绝误删正在使用的图片资源。
  - `markdownCore.ts` 补齐 GFM 脚注定义（`[^1]:`）4 列续行容器支持、列表/引用懒续行幽灵 Setext 标题与缩进代码判定、跨行行内代码保护及 HTML 块/GFM 表格/嵌套列表围栏打断；修复 Frontmatter 块标量缩进 `- bullet`、任务复选框 6 空格/懒续行/HTML 块打断、GFM 表头代码与无竖线表体行，以及 Pangu 多行链接目标保护。
  - 修复 `![[Note]]` 误转为损坏 `<img>`、`[[Doc|Alias\]]` 尾反斜杠与 `./`/`/` 相对 WikiLink 解析、TOC 成对 `$` 与格式化字符转义；完善深色主题独立导出 HTML 的 `@media print` 重置与空 `id=""` 去重、富文本导出补全 Callout/Frontmatter 内联样式，并将 Mermaid `namespaceSvgIds` 重写为单趟线性扫描。
- **JSON / Schema / YAML / JSONPath / Godot**：
  - 新增现代 V8（无 `position` 字段）语法报错扫描定位器与 1:1 列宽 JSONC 剥离，全面启用内容识别的 JSONL 语法诊断与点击跳行。
  - JSON Schema 支持 Draft-07 / 2020-12 布尔 Schema（`true`/`false`，含 `$ref`、组合分支与补全过滤，同步四语词条），`extractDeclaredSchemaRef` 升级为单趟流式注释感知扫描。
  - 修复 `yamlToJson` Tab 缩进误判，补齐多行流式集合、锚点/别名/合并键（`&`/`*`/`<<:`）、多行纯标量及带路径等号 URL 的 `queryStringToJson`；JSONPath 支持 `$..[...]` 与 `===`/`!==`；修复 JSON/CSV Web Worker 单次超时永久降级回退主线程；`JsonTableView` 保留 BigInt 列无损哨兵并支持空表态撤销；Godot 试玩器支持 `replies` 与内联 `{ zh, en }` 且 CSV 写回保留原换行；TypeScript 逆向生成规避 `Record`/`Array`/`Date` 等内建保留类型名。
- **CSV / Excel (.xlsx) / 纯文本分析与 Diff**：
  - `excelWorkbook.ts` 支持 ECMA-376 `ST_Xstring`（`_x000D_`/`_x005F_`）无损编解码、样式表覆写内建 `numFmtId` 识别、布尔 `<v>true</v>` 兼容与 Emoji 工作表名码点安全截断；CSV 序列化保留原有换行与尾换行，并禁用 AG Grid 拖拽换列防止列位漂移；抽取共享 `stripGodotBbcodeToPlainText` 保留 `[Shift]`/`[E]` 与 `[lb]`/`[rb]`。
  - 日志级别分类优先采用结构化级别字段而非正文关键字；`.properties`/`.env` 支持反斜杠跨行续行、`export ` 前缀与冒号/等号消歧；文本对比升级为带工作预算的 Myers `O((M+N)D)` 算法，解决数千行重复文本退化；Rainbow CSV 状态提升为 CM6 `StateField` 并透传 `csvHasHeader`。

---

## v0.13.11 (2026-12-15)

### 🎨 体验与视觉优化
- **深色主题打印/导出 PDF 清晰度、全编辑器浮层联动与删除防误触加固**：
  - 在 `@media print` 全面重置 `[data-theme="dark"]` / `[data-theme="paper"]` 的全部颜色、背景、边框、代码块与 Callout CSS 变量并强制 `color-scheme: light`，彻底解决深色主题下打印或导出 PDF 时标题、粗体、行内代码、KaTeX 公式、表头与 Frontmatter 值呈浅灰几乎不可见的问题。
  - 将 4 个编辑器内部浮动菜单（`PlainTextEditor` `.text-dropdown`、`CsvEditor` `.csv-context-menu`、`JsonEditor` `.json-tools-popover`、`MarkdownEditor` `.md-bubble-menu`）全部接入 `folio:dismiss-popovers` 统一收口与捕获阶段 IME `Escape` 守卫，消除快捷键切换视图/收起侧边栏/禅模式后浮层孤立悬空的问题；移除 `LocalHistoryModal` 冗余冒泡阶段 `Escape` 监听。
  - 为工作区删除确认框 `ConfirmDialog` 增加 `busy` 状态与同步重入锁，彻底消除快速双击「删除」触发二次 IPC 弹错；当 JSON 文件超过 2 MB 跳过同步校验时，状态栏不再误显「JSON 格式有效」。

### 🐛 Bug 修复
- **性能优化（消除多处 2–8 秒级 $O(N^2)$ 主线程冻结）**：
  - `indexJsonSourceLocations`（`jsonSchema.ts`）改用一次性 $O(N)$ `buildLineStarts` + 二分定位，将 172–348 KB 文档的 Schema 校验与悬浮提示从 **2–8 秒**降至 **<100 ms**；`uniqueItems` 校验改为规范哈希分桶 + 碰撞深比对降至 $O(N)$。
  - `repairDirtyJson`（`jsonTools.ts`）以 $O(1)$ 追踪 `lastNonWs` 与数组拼接替代循环内 `pass2.trimEnd().slice(-1)`，将 249–499 KB 语法错误实时诊断从 **2–7.8 秒**降至 **<100 ms**。
  - `computeCsvTableDiff`（`csvWorkbench.ts`）在重复/低基数对齐列上用游标 `Map` 替代 `bucket.find`，将 2 万行对比从 **2.13 秒**降至 **<50 ms**。
  - 修复 `markdownKnowledge.ts` 连续合法多行 `<img>` 预读的隐蔽 $O(n^2)$ 退化（遇首个未引号闭合 `>` 立即截断），同步修复 `<img bad` 后合法多行 `<img>` 被跳过及引用块/列表引用内多行 `<img>` 漏提的回归。
- **Rust 安全、路径规范化、摘要与快速打开**：
  - 为 `create_workspace_entry_in_workspace` 与 `ensure_workspace_image_dir` 补齐 `reject_symlink_or_parent_traversal` 校验；抽出共享 `has_trailing_dir_syntax`，在创建与写入文件时同步拦截尾随 `/`、`\`、`/.`、`\.`（含 `README.md/.` 等）；严格化 `decode_base64` 填充校验（拒绝 `"AA=A"`、`"AA=!"`、`"AA==AAAA"`）。
  - 在 `paths.ts` 全部 9 个路径辅助函数中统一 `isUncPosixPrefix` 区分 POSIX `///...` 与 UNC `//...`，并修复 `normalizePathKey` 对 `\\?\UNC\\...` 误剥 UNC 前缀；修复 `buildCenteredSnippet` 截断劈裂 Emoji UTF-16 代理对、`quickOpen.ts` 拼音匹配在 `'İ'` 等变长小写字符后的高亮偏移，以及虚拟沙盒/演示工作区文件创建/写入拦截尾随目录语法。
- **独立 Markdown 体检安全与 Godot / YAML / GDScript 修复**：
  - 修复 `MarkdownHealthModal` 对当前工作区外独立 `.md` 文件体检时误用当前工作区 `workspaceTree` 的问题：改为并行扫描文件所在目录，彻底消除同目录相对链接误报死链及误将同级文档引用图片标为可移入回收站的孤立附件（目录不可扫描时自动禁用孤立删除）。
  - 修复 `v0.13.10` Godot `containsNestedDialogueNodes` 回归：区分强对话叶字段与弱 `code` 字段、收窄叶节点覆盖容器键，避免无文案跳转/命令节点（`next` + `commands`）与含 `stages` 附件的节点被误判为结构容器；过滤数组/字典中的 `characters[]`、`meta` 等非对话对象防止劫持 `startNodeId`。
  - 修复 `yamlToJson` 处理 `--- # comment`、`%YAML 1.2`/`%TAG` 指令并在顶层 `...` 处停止首文档解析（不再合并后续文档）；修复 `generateGdscriptFromJson` 对 `"-"`/`"_"` 键生成非法 GDScript 4 保留占位符 `var _:` 的问题。
- **PlainText 书签行级重映射与 Markdown CommonMark 边界**：
  - 为 `PlainTextEditor` 外部改行数替换/删除引入行级 LCS 书签映射器（`remapBookmarkedLines`），修复共享前缀删行、多行正则删行与换行插入替换（`bar -> x\ny`）导致的未改动行丢书签、幽灵书签与错位回归，并完整保留 `Ctrl+Z` / `Ctrl+Y` 撤销重做。
  - 修复 `v0.13.10` Markdown 回归：`- > text\n===` 误提假 Setext 标题，以及引用嵌套列表内围栏代码块闭合清空 `indentState.bqStates` 导致后续正文与任务被误判为缩进代码；修复 `Para\n2. ```js` 伪围栏、`> para\n<span>` 懒惰 Type-7 HTML 块、`-\n\n    code` 空列表项后空行闭合，以及 `formatPanguSpacing`/`preprocessWikiLinks` 保护跨行行内 HTML 标签。
  - 修复 `toggleTaskListCheckbox` 缩进续行（`- [ ]\n    cont`）、空行拆分（`-\n  [ ]\n  cont`）与 Tab 复选框（`- [\t] task`）；实现行内代码与数学公式左到右统一扫描及跨行行内公式保护；支持标题 HTML 字符实体解码（`&amp;`/`&lt;`/`&#35;`）与 TOC `<` 转义对齐预览锚点；修复 CommonMark §6.3 嵌套链接提取内层链接与 §4.7 多行引用定义标题。

---

## v0.13.10 (2026-12-15)

### 🎨 体验与视觉优化
- **统一浮层快捷键收口、IME 输入法守卫与打印/导出 PDF 样式完善**：
  - 统一工作区快捷键（`Ctrl+F`/`Ctrl+H`/`Ctrl+P`/切签/禅模式等）与右键菜单打开时的浮层收口逻辑，通过 `folio:dismiss-popovers` 事件同步关闭文档菜单、侧边栏筛选浮层与状态栏缩放/编码浮层，彻底消除 `.doc-menu-popover` 遮挡刚打开查找栏的问题；为主菜单、文档菜单与侧边栏筛选浮层的捕获阶段 `Escape` 监听补齐 IME 组合态守卫。
  - 修复 `@media print` 样式表中残留的过期类名，正确重置 `.canvas-frame` 排版并隐藏 `.md-mermaid-toggle`、`.large-file-banner`、`.zen-exit-pill`、`.mermaid-lightbox-backdrop` 及各类浮动菜单，使打印与导出 PDF 版面干净无冗余控件。

### 🐛 Bug 修复
- **Rust 后端路径安全与虚拟工作区加固**：
  - 加固 `reject_symlink_or_parent_traversal` 回退遍历分支：跟踪 `entered_root` 状态，彻底拦截工作区内指向上级目录的软链/联接点（如经由符号别名或 Windows 设备路径 `\\.\D:\...` 访问 `up_link -> root/..`）。
  - 加固 `resolve_writable_workspace_file`：拒绝尾随分隔符写入、统一执行 `reject_symlink_or_parent_traversal` 并在返回前二次校验目标 `symlink_metadata`，彻底阻断 `root/link.md/` 或 `root\link.md\` 绕过文本/二进制软链覆盖保护。
  - 在 `sampleSandbox` 与 `demoWorkspace` 的 `writeFile` 补齐文件类型白名单校验（拦截 `.xlsx` 纯文本写入与不受支持扩展名）；`normalizePathKey` 及虚拟工作区统一折叠重复内部分隔符（保留前导 UNC `//`），消除 `D:\ws\\a.md` 等路径身份漂移与重复条目。
- **Godot 对话图谱、YAML 与 JSON Schema**：
  - 重构 Godot `buildDialogueNodeGraph` 结构容器识别为带记忆化的递归 `containsNestedDialogueNodes`，修复 `v0.13.9` 回归导致的深层嵌套容器（`chapters[].scenes[].dialogue[]`）、自定义容器键（`quests[].steps[]`）及含元信息章节包装节点被误剪枝的问题，同时保持对叶节点内 `events`/`choices` 的孤立隔离与 Pass 1 对 `entryNode` 的起始节点识别。
  - 为 `stripYamlInlineComment` 补齐流式括号深度跟踪并限制 `findYamlKeyColon` 仅在词首开启流式深度，修复块级普通标量中 `,`/`}` 后引号阻塞注释（`say: Yes, 'tis true # note`）及词中 `[`/`{`（`interval_[a,b): true`）静默截断键值的问题；修复 YAML `|+`/`>+` 文件尾换行 ±1 偏移，并对含 `\r\n` 字符串走 JSON 转义以保真往返。
  - 修复 `jsonSchema.ts` 前向键扫描未用 `JSON.parse` 解码转义属性键（如 `"a\"b"`）导致光标后已存在键被重复补全的问题。
- **Excel (.xlsx) 多段格式、纯文本书签与 CSV 原地筛选**：
  - 以统一的 ECMA-376 §18.8.31 多段评估模型重构 `excelWorkbook.ts` 的 `parseExcelTemporalRule`，全面支持 `[>0]yyyy-mm-dd;[<=0]"N/A"`、`[<0]"ERR";[>0]yyyy-mm-dd;"ZERO"`、`yyyy-mm-dd;;""`、`[>0]yyyy-mm-dd;0` 等多段条件与标准零值隐藏日期格式，彻底消除 `0`/负数误渲染为 `1899-12-30` 的问题。
  - 修复 `PlainTextEditor` 外部跨行「全部替换」与多行选区大小写变换（`Ctrl+A` → `UPPER` 等）静默擦除第 2..N 行书签且 `Ctrl+Z` 无法恢复的问题（改为逐行变更或原子书签事务）；修复混合 `LF`/`CRLF` 文档执行 0 变更行操作误清书签并压入空撤销步的问题。
  - 为 `CsvEditor` 的分组统计精确筛选增加规范签名跟踪（`exactFilterSignaturesRef`），原地修改已筛选列条件（无需先清空）即可立即释放 `.trim()` 与 `caseSensitive: true`，恢复常规空白与大小写不敏感筛选。
- **Markdown CommonMark、`remark-math` v6 兼容、性能线性化与 HTML 导出**：
  - 修复 `exportDoc.ts` 未闭合 `<h1..h6>` 标签的 $O(n^2)$ 扫描、列表标记剥离循环的 $O(n^2)$ 后缀重扫、括号链接标题 `\((?:\\.|[^()\\\r\n])*\)` 的 $O(n^2)$ 回溯，以及 `stripCommonMarkEmphasis` 的 CommonMark §6.2 `openersBottom` 优化，确保大文档及极端输入均严格线性完成。
  - 重构行内/块级数学公式扫描器全面对齐 `remark-math` v6：修复 `\$$...$` 后接 `$$` 跳步回归、支持首尾含空格的单 `$` 公式（`$ a [[Note]] b $`）以及 `$$ meta` / `$$$` 展示公式围栏（同时保留 `$$x$$\n===` 作为 Setext H1）；修复引用块内列表嵌套 HTML/注释/展示公式的 `innerMinIndent` 退缩闭合与引用块内 4+ 空格缩进代码块跳过。
  - 严格对齐 CommonMark §5.2 禁止段落后的 `2.` 与空列表标记打断段落或误计任务；支持引用内 ≥2 层嵌套列表的换行拆分任务切换；禁止 `a | b\n- | -`（段落+无序列表）被误判为 GFM 表格；修复 `formatPanguSpacing` 对非 HTTP 自动链接（`<file://...>`）、GFM `www.` 与二层括号/圆括号 URL 的保护；修复 `stripMarkdownHeadingInline` 数学优先保护、单波浪 `~text~` 删除线、WikiLink 嵌套与 TOC 尾随反斜杠转义；修复 Type-6/7 HTML 块跳过多行注释/`<script>` 并支持跨行 `<img>` 提取，以及引用定义目标反转义、空 `[a](<>)` 与链接标签内注释图片过滤。

---

## v0.13.9 (2026-12-15)

### 🎨 体验与视觉优化
- **禅模式查找定位、侧边栏筛选浮层与四语更新说明对齐**：
  - 禅模式（`F11`）下将 `.find-bar` 自动下移至 `top: 54px`，彻底消除右上角退出禅模式胶囊与查找栏控件重叠误触的问题；将侧边栏 `.filter-popover` 锚定在区块标题栏下并采用响应式宽度，解决收藏区展开错位及 200px 窄栏左侧复选框裁剪。
  - 修复 `Mermaid` 全屏灯箱 `z-index: 120` 覆盖未保存确认框、错误弹窗与拖拽层的问题（降至 `80` 低于弹窗 `84`）；`ContextMenu` / `TabContextMenu` 改为捕获阶段拦截 `Escape` 并与查找框协作，实现单次 `Escape` 逐层关闭浮层；补齐 `WhatsNewModal` 中所有 `CHANGELOG.md` 章节标题的英/日/韩四语本地化翻译（1088/1088/1088 键完全对齐）。

### 🐛 Bug 修复
- **P0 级 Markdown 性能与表格数据安全修复**：
  - 彻底消除 `markdownKnowledge.ts` 与 `exportDoc.ts` 中 HTML `<img>` 正则的三次方 $O(n^3)$ ReDoS，改为严格线性 $O(n)$ 引号感知 HTML 标签扫描器，同时修复 `<img alt="a > b" src="./real.png">` 被健康检查误判为孤立附件、以及转义 `\<img` 被误提取的问题。
  - 修复 `markdownTable.ts` 中 `splitMdTableRow` 与 `findMarkdownTableAtOffset` 跨单元格追踪反引号违背 GFM §4.10 的严重缺陷，防止格式化或可视化编辑 `| left \` | right \` |` 合并两列并永久破坏表格数据。
- **Rust 工作区安全、路径解析、搜索与沙盒**：
  - 修复 Windows NTFS 目录联接点（`mklink /J`）绕过扫描、搜索与图片列表的软链过滤导致真实目录被静默隐藏的问题；加固 `rename_workspace_entry` / `delete_workspace_entry` 逐级校验祖先软链/联接点并拦截 `..` 路径穿越；修复 Rust `watcher.rs` 持续忽略事件饥饿阻塞待上报变更超过 `MAX_BURST_DELAY` 的问题。
  - 修复 `paths.ts` 在正斜杠工作区根（如 `D:/ws`、`//server/share`）下把 Windows 逐字路径（`\\?\D:\...`、`\\?\UNC\...`）改坏为 `//?/...` 的回归；修复非 `wholeWord` 零长度正则在 `advanceZeroLengthIndex` 劈裂 Emoji/扩展汉字 UTF-16 代理对的问题；修复沙盒与演示工作区隐式父目录下子目录消失、重命名漏搬运、`writeFile` 文件/目录冲突及 `deleteEntry` 允许删除根目录的问题。
- **文件监听状态机与全应用交互**：
  - 重构 `useWorkspaceWatcher.ts` 外部删除重建后的差异状态管理：引入独立的 `diskDivergedFromClean` 标记替代覆写 `savedContent` / `savedXlsxWorkbook`，彻底修复 `V2 -> V3 -> V2` 与 `V2 -> 删除 -> V2` 静默清横幅并导致自动保存用旧内容覆盖磁盘，以及磁盘恢复原值 `V1` 后持续误报冲突的回归问题（文本与 `.xlsx` 双分支全覆盖）。
  - 修复重命名已打开 `.xlsx` 标签为非 `.xlsx`（如 `.csv`）后残留 `xlsxWorkbook` 导致保存后永久卡在脏状态的问题；修复非 Markdown 分屏对比/Diff 模式下查找栏显示虚假 `1 / N` 计数、`openProjectSearchModal` 按钮漏清 `.csv-search-hit` 高亮，以及 `Ctrl+W`/`Ctrl+1..9`/`Ctrl+Tab` 未关闭浮动菜单的问题。
- **YAML / Godot 本地化 / JSON Schema**：
  - 修复 `yamlToJson` 未剥离 UTF-8 BOM 导致第 1 行后整篇内容被静默丢弃，以及非引号普通标量词中出现 `'`/`"`（如 `don't_delete: true`、`note: Don't stop # comment`、`items: [don't, stop]`）导致键值截断与注释/流式数组损坏的问题。
  - 修复 Godot `buildDialogueNodeGraph` 在对话节点内部数组（如 `events`/`commands`）误注册孤立节点或跨章节劫持真实节点 ID、字典模式 `isNodeDict` 分母计入章节容器漏注册同级共享叶节点，以及深层嵌套 `entry` 覆盖根节点 `start_node` 的问题；修复 `jsonSchema.ts` `analyzeCursorContext` 主循环缺少换行符终止字符串守卫导致前文未闭合字符串破坏后续全篇补全的问题。
- **Excel (.xlsx) / CSV 筛选 / 纯文本书签与工具**：
  - 修复 `excelWorkbook.ts` 条件零值/负值隐藏日期格式（如 `[=0]"";yyyy-mm-dd`、`[<=0]"N/A";yyyy/mm/dd`、`[>0]yyyy-mm-dd;""`）丢失条件守卫将 `0`/负数篡改为 `1899-12-30` 的回归，现按条件段精确还原空值或字面占位符。
  - 在 `plainTextBookmarks.ts` 注册 `@codemirror/commands` 的 `invertedEffects` 与 `isolateHistory`，修复整篇行操作按 `Ctrl+Z` 撤销 / `Ctrl+Y` 重做时销毁第 2..N 行书签或无法恢复操作前书签的问题；修复 `joinLinesWithSeparator` 含 `\n`/`\r\n` 分隔符时破坏 CRLF 文档换行符与误清书签的问题。
  - 将 `CsvEditor` 的去空白 `filterValueGetter` 严格限定在分组统计精确筛选列（`exactFilterCols`），恢复普通手动列筛选对前后空格与纯空格单元格的精确匹配。
- **Markdown CommonMark 块状态机、盘古之白、导出与 Alert**：
  - 修复 `stripBlockquotePrefixes` 在 `endCol` 重复计入 `virtualSpaces`、`HTML_BLOCK_TYPE7_START_RE` 吞掉 `<a + b>` 后续标题、`PANGU_BARE_URL_STOP` 吞掉 URL 后引号/强调/行内代码，以及 `isInlineCommentBlockInterrupt` 把 `2. ...` 与空 `*` 误判为段落中断的 4 项回归。
  - 全面补齐 CommonMark §4.6 HTML 块（`<pre>`/`<script>`/`<style>`/`<div>`）与引用块/嵌套列表展示公式块（`> $$`、4+ 空格 `$$`）在 Pangu、WikiLink、链接提取、TOC、表格与任务切换中的统一跳过保护；修复 `maskInlineCodeAndMath` 单 `$` 误闭合于 `$$`、同行嵌套列表围栏缩进栈（`- - ```js`）、`- > - l1` 引用子列表围栏、列表嵌套引用换行拆分任务切换，以及 `stripMarkdownHeadingInline` 保留泛型（`Map<K, V>`）/不等式/公式与代码标签引用（``[`foo`]``）。
  - 修复转义 `\$$...$$` 误匹配内层公式、链接目标转义括号 `\)` 与尖括号 `)`、`preprocessWikiLinks` 保护已定义引用链接标签内 `[[...]]`、重复未闭合 `<!--` 与标题 `~~` 的 $O(n^2)$ 扫描及 `\~~` 转义、导出 HTML 跳过 Mermaid `<svg>` 伪标题与 `<img>` 属性 `>`，以及 `rehypeGithubAlerts` 拦截反斜杠转义 `> \[!NOTE]`。

---

## v0.13.8 (2026-12-14)

### 🐛 Bug 修复
- **紧急稳定性热修（P0 崩溃 / 数据丢失 / 主线程卡死）与 CI 链路修复**：
  - 修复 Rust `strip_verbatim_prefix` 对中文/非 ASCII 顶层路径执行 `&str` 字节索引切片导致的 UTF-8 字符边界 panic（如 `\\?\D:\文档\notes.md`、`D:\文档\notes.md`），改为安全字节切片比较，彻底消除桌面监听线程与工作区命令崩溃。
  - 修复 `CsvEditor` 将原始 `table.rows` 行引用直接传给 AG Grid 导致内联双击编辑原地修改后被 `isNoOp` 误判跳过、所有 CSV/TSV/XLSX 表格内联修改静默丢失的回归问题（改用浅拷贝行快照、显式规范清空 `null -> ""` 并保留非空 `cellPatches` 变更），同时补齐模拟 AG Grid 原地修改语义的组件回归测试。
  - 消除 Markdown 链接标题正则（`markdownCore.ts`、`markdownKnowledge.ts`、`pangu.ts` 共 4 处）因否定字符类遗漏 `\\` 引发的指数级 Fibonacci ReDoS（45 个反斜杠可冻结主线程 2 分钟以上），并补齐 64 个连续反斜杠线性耗时断言。
  - 修复 GitHub Actions `Test Folio` 两条 CI 失败：在 `frontend` 任务运行 `npm run docs:build` 前补齐 `npm --prefix docs-site ci`；将 `src-tauri/src/workspace.rs` 的 `cleaned.chunks_exact(4)` 升级为 `cleaned.as_chunks::<4>().0` 以通过 Rust 1.100.0 Clippy `-D warnings`。
- **Rust 工作区安全、路径规范化、搜索与沙盒**：
  - 修复 `delete_workspace_entry` / `rename_workspace_entry` 在目录符号链接或 Windows 联接点带尾随分隔符或 `/.` 时绕过软链拒绝校验的问题；为 `copy_image_to_workspace_assets_in_workspace` 补齐 `valid_entry_name` 校验以阻断 NTFS ADS 与 DOS 保留名；修复 Rust `.gitignore` 字符类 `--` 及区间后 `-`（如 `[a--b].md`、`[a-z-0]`）误生成 ASCII 范围的匹配缺陷。
  - 修复选区查找/替换在 `rangeTo` 处零长度正则缺少右侧整词边界检查，以及选区边界前瞻正则替换（`replaceSingleOccurrence`）传入 `rangeTo` 正确展开 `$1` 捕获组；统一 `relativePath`、`resolvePathFromBase`、`relativePosixPath` 对扩展 UNC（`\\?\UNC\server\share`）、跨 UNC 共享与 `İ` 变长大小写的处理；加固沙盒/演示工作区拒绝重命名根目录与在普通文件下创建子项。
- **文件监听状态机、更新器资源安全与全应用交互**：
  - 修复干净标签页被外部删除并点「保留内容」后磁盘重建新内容时 `isTabDirty` 误翻为 `false`、禁用保存且下次聚焦静默覆盖用户内容的回归问题；修复 `dismissedExternalChange` 命中后直接跳过导致陈旧外部修改横幅或红色「已删除」横幅永久卡死的问题（文本与 `.xlsx` 双分支同步修复）。
  - 修复 `useUpdater` 超时/取消/卸载后延迟返回的 Tauri `Update` 句柄未关闭泄漏、`statusRef` 滞后与静默检查竞态卡死在 `"checking"` 及安装中重入校验缺失。
  - 修复 `Ctrl+B` 与弹窗/查找快捷键未关闭右键菜单及 `ImageLightbox`（`z-index`）遮挡 `ConfirmDialog`/`ErrorDialog` 的层级倒置问题；修复全局快捷键缺少 IME 组合态守卫、替换框选区覆盖查找词、Markdown 分屏预览多行选区错锁左侧 CodeMirror 选区；修复 JSON 树/表视图触发替换自动切回源码视图、关闭查找与表结构变更时残留 `.csv-search-hit` 高亮，以及标签栏切换/切源码/开启对比前统一刷新未提交的 CSV 单元格草稿。
- **JSON / YAML / Schema / 代码生成 / Godot 本地化**：
  - 修复 Godot 对话图谱遗漏 `dialogue`/`lines` 容器键、章节包装字典误判为节点字典及叶节点内部 `branches` 选项误注册为孤立对话节点的问题。
  - 修复 Java 保留类型名遗漏 `"BigInteger"` 冲突，以及科学计数法超 64 位整数（`1e20`、`1e30`）在 Java/SQL 生成中误降级为 `Long`/`BIGINT` 的问题；修复 YAML 1.2 八进制字符串（`0o755`）往返被篡改为数字及超 53 位八进制缺少 BigInt 精度保护；隔离 `jsonTable` 中的 `"__proto__"` 列防止原型 setter 吞噬编辑；修复 JSON Schema 行尾孤立 `\` 吞换行与 JSONPath 过滤表达式不平衡括号漏检。
- **CSV / Excel (.xlsx) / 纯文本 / 双栏对比**：
  - 修复 `CsvEditor` 隐藏列后删除可见列或切换分隔符导致 100% 列被隐藏（白屏、导出空串、粘贴丢失）的问题，强制保持至少 1 列可见；切换「首行表头」时清空 AG Grid 行勾选，防止原表头行继承选中态；为 CSV 文本筛选增加去首尾空白 `filterValueGetter`，使分组统计点击含空格或空白/NULL 单元格精准匹配。
  - 修复 `classifyExcelTemporalFormat` 在条件零值日期格式（如 `[=0]"";yyyy-mm-dd`、`[<=0]"N/A";yyyy/mm/dd`）与反斜杠转义引号（`\"yyyy-mm-dd\"`）下退化为原始序列号的问题。
  - 修复纯文本 `parseConfigValue` 对紧贴闭合引号的 `;`/`#`（如 `PATH="C:\App";C:\Tools`）误截断、`splitTextBySeparator` 含 `\r\n` 分隔符拆分失效、整篇行操作误清第 2..N 行书签却残留第 1 行错误书签，以及 Markdown 双栏对比已处于 Diff 模式时再按 `Ctrl+F` 显示虚假 `1 / N` 计数的问题。
- **Markdown CommonMark 解析、表格、盘古之白与任务列表**：
  - 修复 `stripMarkdownHeadingInline` 保留自动链接、剥除内联 HTML 注释与空标签链接 `[](url)`，并同步大纲/WikiLink `#` 补全的 `definedRefLabels` 与快捷引用标题解析；禁止紧跟 `---`/`===` 的 GFM 表格与 HTML 块误提为 Setext 标题。
  - 修复 `updateFenceState` 引用嵌套列表围栏、`> 100. > ```js` 过早关闭与 4 空格嵌套列表行内围栏缩进；实现 CommonMark §2.2 引用块前导 Tab 虚拟空格展开；禁止引用段落后接 `[bar]: ./x.md` 误判为链接定义（§4.7）；修复 `advanceIndentedCodeState` 与宽嵌套列表间隙 5 处块级状态误判，以及内联 HTML 注释 6 处联动缺陷（引用定义标题含 `"<!--"`、引用块多行注释、`\<!--`/公式内注释、未闭合 `<!--`、`<!-->` 短注释与 `[[TOC]]` 保护）。
  - 修复换行拆分任务项的缩进/引用层级/缩进代码校验与外层列表含 `>` 嵌套任务切换、任务复选框内按 `Enter` 错拆、盘古之白中文 URL（`PANGU_BARE_URL_STOP`）与双反斜杠公式（`\\$...$`）、`preprocessWikiLinks` 跳过原始 HTML 属性与自动链接、嵌套列表懒续行表格误格式化，以及 `> [!NOTE]**bold**` 误转 GitHub Alert。

---

## v0.13.7 (2026-12-14)

### 🎨 体验与视觉优化
- **选区查找安全护栏、禅模式收口与全屏图表体验提升**：
  - 「仅在选区中查找/替换」在编辑器发生外部修改、撤销或切换至非源码视图（Markdown 阅读、JSON 树/表、CSV 表格、纯文本分析、双栏对比）时自动安全失效并重置；开启选区查找时按上/下一个匹配自动平滑滚动至视野内，避免字符偏移漂移误替换选区外正文。
  - 进入禅模式（`F11`）或收起侧边栏（`Ctrl+B`）时同步关闭根级挂载的主菜单与右键浮层；应用内重命名已打开文件或文件夹时自动保持目录展开态并登记自写保护，消除误弹「文件已被删除」冲突横幅。
  - Mermaid 全屏灯箱内导出 PNG 失败时在灯箱内部直接展示错误提示，并在代码清空、语法错误或主题切换时自动清理错误提示与灯箱状态，避免残留键盘监听劫持全局快捷键。
  - 本地历史弹窗支持仅换行符差异（`CRLF / LF`）快照一键恢复与提示，并修复删除快照按钮的键盘操作可达性；「版本更新说明」弹窗补齐无小节标题时的四语本地化翻译。

### 🐛 Bug 修复
- **Rust 后端安全、路径解析与工程链路**：
  - 强化桌面端文件安全：`delete_workspace_entry` 与 `rename_workspace_entry` 删除/改名前拒绝符号链接，防止误伤软链指向的原文件/原目录；`startup_file` 改为在 `canonicalize()` 解析后校验扩展名与软链，拦截伪装后缀软链打开非白名单文件；文本与二进制导出接口补齐 `valid_entry_name` 校验，阻断 Windows NTFS 备用数据流（如 `evil.exe:x.txt`）与 DOS 保留设备名（`NUL.txt`、`CON.png`）。
  - 统一 `resolveWorkspaceLink`、`resolveWorkspaceAssetPath`、`isPathInsideWorkspace` 与 `parentDir` 对 `file://`（含 `file://localhost/` 与 `file://server/share/`）、Windows 逐字前缀（含小写 `\\?\unc\`）、UNC 路径及 `..` 折叠的规范化逻辑；`rewriteMovedPath` 改按路径段遍历，修复土耳其语 `İ` 等变长大小写下的路径切片错位。
  - 修复 Rust `.gitignore` 字符类内 `&&`/`~~`/`--` 触发正则集合运算导致匹配异常的问题；修复 `scripts/extract-release-notes.mjs` 围栏检测、BOM 剥离与 Keep-a-Changelog 标题兼容；在 CI 工作流补齐 `cargo clippy -D warnings` 与 `npm run docs:build`。
  - 修复搜索选区正则右边界 `rangeTo` 截断与右词界校验、空选区查找/替换一致性及 `regex + wholeWord` 非 `/u` 转义回退；修复沙盒/演示工作区隐式目录重命名与 500 条搜索上限、本地历史同毫秒排序与降级内存清理、偏好设置异常值范围校验、快捷键 `Shift+F1..F24` 录制、快速打开 `İ`/Emoji 高亮与孤立代理项 UTF-8 字节估算。
- **文件监听竞态、并发更新与全应用生命周期**：
  - 修复 OS watcher 与窗口 `focus` 并发触发外部读取时因返回乱序将干净标签页覆盖回旧快照（V1）的竞态问题（引入按路径单调递增读取序号与工作区切换校验）。
  - 修复外部删除并忽略后文件在磁盘重建、再次修改并二次删除时因残留 `missingOnDisk` / `dismissedExternalChange` 导致二次删除提示被吞掉的问题；补齐 `.xlsx` 重载、全局替换、Godot 外部回写与重置沙盒对 `dismissedExternalChange` 的清理；修复 ASCII 文件切编码保存后误触发重载提示、CSV 查找命中表头未清除高亮单元格、以及 `installUpdate` 缺少同步防重入锁的问题。
- **JSON / YAML / Schema / 代码生成 / Godot 本地化**：
  - 修复 Godot 对话图谱中章节包装节点带 `branches`/`items` 被误剪枝以及选项自身 `id` 被误判为跳转引用的问题；修复空 CSV 下 `updateCsvLocalizationCell` 无视 `createIfMissing: false` 的问题。
  - 修复 JSONL `indexJsonSourceLocations` 未限制行尾导致编辑中半截行跨行吞噬后续行指针的问题、CRLF/转义引号 `\"` 处 Schema 补全破坏语法的问题，以及 `resolveSchemaAtPath` 命中 `properties` 后跳过 `patternProperties` 的问题。
  - 隔离 `JsonTableView` 内部元数据键（`__rowId`/`__rowKey`/`__key` 等）与用户字段命名空间，防止编辑字典内用户 `"__key"` 字段误重命名外层字典键。
  - 修复 Java/SQL/GDScript/TypeScript 代码生成：超 64 位整数自动升级 `BigInteger` / `NUMERIC`、Lombok 大小写碰撞字段自动消歧、`JavaCodegenModal` 导出文件名与修正后 `public class` 同步、GDScript 保留内置方法与常量（`from_dict`/`to_dict`/`PI`/`TAU`/`INF`/`NAN`）、超 13 万元素 TS 数组防栈溢出。
  - 修复压缩单行 JSON 带尾换行被展开、`jsonToCsv` 静默忽略 JSONL 损坏行、JSONL `minifyEscape`/CRLF 保持、YAML 1.2 Core Schema 标量（`True`/`FALSE`/`NULL`/`0x10`/`0o10`/`+42`/`.5`）、含前后空格键名失焦无改被裁剪、以及 JSON 后台 Worker 增加 10s 超时回退。
- **CSV / Excel (.xlsx) / 纯文本 / 双栏对比**：
  - 修复 CSV 删列后 AG Grid `onFilterChanged` 早于重映射清空 `exactFilterCols` 导致精确区分大小写筛选退化的问题；修复交换同内容列与无表头空表新增列未识别为无操作导致撤销栈/重映射卡死的问题；修复溢出 2D 粘贴同毫秒生成重复行 ID、删除选中行残留焦点选区及跨标签切换未提交公式栏草稿的问题。
  - 修复 Excel XML 属性解析被前序属性值内伪属性串干扰、多段与小数秒时间格式（如 `m"分"s.0"秒";0`）误判及 `sanitizeWorksheetTitle("'   '")` 产出纯空格工作表名的问题。
  - 修复 `splitTextBySeparator` 在 CRLF 文档 0 匹配时篡改换行符与误清书签、全选书签执行「仅保留书签行」误清书签、Java `.properties` `!` 注释与词内撇号（`Bob's Cafe # prod`）解析错误、多行引号表头彩虹列截断，以及对比中的 JSON 变为非法时 `diffMode` 卡在 `"json"` 的问题。
- **Markdown CommonMark 解析、表格、盘古之白、Mermaid 与导出**：
  - 全面修复 CommonMark 容器与块状态机：深层嵌套列表围栏缩进栈与退缩重开、`> <!--` 退出直连围栏或新注释不反转围栏奇偶、列表与行中多行 HTML 注释（`- <!--`、退缩终止、`Text <!--\n...\n-->`）、宽列表项后 4 空格顶层代码、列表代码后直连顶层段落、`-     code` / 空 `-` 后 6 空格缩进代码、`===` Setext 标题后缩进代码，以及引用定义禁止打断段落（CommonMark §4.7）、含括号 `<...>` 路径次行标题与列表内引用多行定义。
  - 修复 Markdown 表格光标停在任意行第 0 列被误判为上一行末列导致删错行/列、表格体吞入紧随的 4 空格缩进代码、列数不匹配伪表格吞掉合法表、`| Col |\n---` 误判为单列表格及二级列表 4 空格表格被跳过的问题。
  - 修复 TOC 更新用无锚点 `includes` 导致行内代码 `<!-- FOLIO-TOC-START -->` 误触发跨章节截断；修复标题提取与 `stripMarkdownHeadingInline` 误裁 `matrix[i][j]`、多行引用定义催生假 Setext 标题、空 ATX `## ###`、4 空格续行 Setext、HTML 标签/转义符标题 slug 与预览对齐及 TOC 二次转义问题。
  - 修复 GFM 任务列表在列表内 6 空格懒续行误判、三层引用嵌套任务点击失效、空任务后接 `>`/`$$`/子列表误判、换行拆分任务（`-\n  [ ] task`）点击回退与线性防 ReDoS；修复 `**bold**` 上按 `Ctrl+I` 误剥粗体星号，以及回车续行支持 `1)`、限制 1–9 位数字与退出无尾空格空 `- [ ]`。
  - 修复盘古之白裸 URL 吞掉中文标点、`<...>` 含未配对括号路径与未定义全引用 `[中文1][未定义v2]`；修复 `markdownKnowledge` 忽略转义 `\[`/`\!`/`\[[`、引用定义内 `[[...]]` 与 `(...)`/`\"` 链接标题；修复富文本复制（微信/飞书/技术预设）覆盖 Mermaid `<svg><foreignObject><p>` 样式、Mermaid `loadMermaid` 失败缓存与 `classDiagram` `htmlLabels`、非首元素 `[!NOTE]` 误转 Alert 与异步贴图容错。

---

## v0.13.6 (2026-12-14)

### 🎨 体验与视觉优化
- **全编辑器交互稳定性与搜索跳转体验提升**：
  - 优化 Markdown 分栏实时预览的查找高亮滚动逻辑：仅在查询条件、命中序号或显式导航变化时滚动定位，彻底消除分栏打字期间视口反复跳回匹配项的问题，并防止双击复选框、按钮、链接等交互控件时误切入分栏模式。
  - 统一 `Ctrl+F`、关闭搜索栏与项目搜索跳转后的查找/替换状态重置，确保不会把上次遗留的替换行带入纯查找或 Markdown 阅读模式；从全局搜索跳转至 CSV 表格或 Markdown 阅读模式时自动退出双栏对比，并对 CSV 表格启用多帧挂载等待以确保稳定聚焦目标单元格。
  - 修复双栏对比模式下的 JSON 树视图同步滚动（捕获 `.json-tree-scroll` 容器滚动）；在 CSV 数据清洗弹窗的「清洗与列变换」标签页显式提供独立的「仅作用于当前筛选行」勾选框，避免标签页间隐式状态串扰。

### 🐛 Bug 修复
- **Rust 后端、路径安全与工作区核心**：
  - 重构前后端文件类型判定顺序为「已知文档扩展名优先 + 44 项 `.env.*` 环境分段白名单」，彻底拦截 `.env.bat`/`.env.exe`/`.env.ps1` 等伪装可执行文件，同时正确将 `.env.json`/`.env.md`/`.env.csv`/`.env.xlsx` 归入对应编辑器。
  - 修复新建文件仅输入纯扩展名（如 `.md`/`.json`/`.csv`/`.txt`）时未自动补齐后缀导致后端校验失败的问题；修复图片保存 `save_workspace_image_in_workspace` 在 Base64 解码与 20 MB 体积校验前就创建空目录的问题，以及 Windows 资源管理器定位目录未加引号导致含空格/特殊字符路径打开异常的问题。
  - 修复状态栏编码切换菜单在切至 `.xlsx` 或无编码权限标签页时未重置导致菜单残留与劫持 `Escape` 键的问题。
- **JSON、Java 代码生成、JSONL 与 Schema**：
  - 修复 Java 实体类生成（Lombok / Jackson / Fastjson / Record）遇到 `data`、`list`、`string`、`object`、`bigDecimal` 等保留类型或注解名时直接生成同名内部类导致遮蔽 `@Data` 与 `java.util.List` 的问题（自动消歧为 `DataDto`/`ListDto` 等）。
  - 修复 JSON 表格视图单元格编辑后经类型转换值未变化（如布尔 `true` 输入 `"1"` 或 `100` 输入 `"100.0"`）时未回滚 AG Grid 单元格导致原始字符串残留破坏样式与排序的问题；修复 JSON 树视图克隆节点未清空内联编辑态，以及中文输入法（IME）组合键回车提前提交的问题。
  - 修复 JSONL 多行记录 Schema 校验将所有错误定位到第 1 行的问题（现逐行精确定位记录行号与偏移，并在存在语法错误行时暂停误报）；修复本地 `.schema.jsonc` 含注释或尾逗号时加载解析失败的问题。
  - 修复 `repairDirtyJson` 遇到未闭合单引号字符串或未闭合 `/*` 块注释时静默吞并至文件末尾并误推自动修复建议的问题；对齐状态栏 `isValidJson` 与编辑器对无 `.jsonl` 后缀内容识别 JSONL 的合法性判定。
- **CSV / Excel 表格与清洗导出**：
  - 修复 AG Grid v36 下取消冻结 CSV 列与拖拽/保存列宽后被默认权重覆盖无法生效的问题；严格限定千分位逗号数值解析（`/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/`），避免 `"1,2"`、`"10,20,30"` 等逗号标签被误算入数值统计。
  - 修复 TSV / 分号 / 竖线分隔文件在多格式导出中选择「Excel CSV」时仍沿用原分隔符而非强制输出标准逗号分隔 `.csv` 的问题；重构 `cloneCsvRowAt` 主键递增冲突检测为 O(N) 跨最大值直跳，彻底消除超过 100 行顺序表克隆行主键碰撞的问题。
- **Markdown CommonMark 解析、盘古之白与编辑辅助**：
  - 修复列表项内嵌围栏代码块的退缩闭合语义（未闭合列表围栏后遇到退缩至顶层的 ```` ``` ```` 不再被误吞为闭合围栏，而是正确关闭列表并开启新顶层围栏）、`- ````js` 首行列表围栏向后续行传递列表上下文、3 层以上深层嵌套列表围栏、列表内嵌引用（`  > quote`）后保持列表态，以及 `- > ````js` 列表嵌套引用围栏解析。
  - 在标题大纲提取、`[[WikiLink]]` 预处理、链接/图片提取、Markdown 表格识别与盘古之白中统一跳过 CommonMark §4.6 HTML 注释块（`<!-- ... -->`）；统一 `isLineIndexInsideFence` 围栏判定并接入列表回车续行、自动补全与 TOC 占位符扫描（完整尊重 Frontmatter、缩进代码块与列表围栏）。
  - 修复盘古之白格式化误给已定义的快捷引用链接/图片（`[文档v2]`、`![图标v2]`）插入空格导致链接失效的问题（未定义的普通方括号如 `[第1章]` 仍正常排版）。
  - 修复标题 `createSlugAllocator` 在重复标题与显式编号标题（如 `Setup`、`Setup`、`Setup 1`）并存时产生重复 `id` 的问题；修复 GFM 任务列表匹配未过滤引用内缩进代码、列表 5+ 空格缩进代码及超 9 位数字有序列表的问题；修复 `Shift+Down` 选区停在下一行第 0 列时缩进与切换行前缀误改下一行的问题。

---

## v0.13.5 (2026-12-13)

### 🎨 体验与视觉优化
- **全编辑器大文件「极速模式」真落地与光标零跳动**：将 `PlainTextEditor` 与 `MarkdownEditor` 接入大文件 `fastMode` 开关（极速模式下自动跳过重型语法高亮与反向链接全盘扫描，并在 Markdown 分栏预览中启用 350ms 防抖）；将 `JsonEditor` 迁移至非受控增量最小差异同步（`computeMinimalTextDiff`），彻底消除快速打字或外部同步时的光标与代码折叠重置。
- **侧边栏筛选与全工作区索引解耦**：工作区始终在内存中维护完整文件树，侧边栏类型筛选改为纯视图层派生（`filterFileTreeByKinds`），确保关闭某类文件筛选后，Markdown 健康体检、反向链接、`[[WikiLink]]` 补全、Godot CSV 绑定、Schema 发现与 CSV 反向引用扫描依然完整准确。

### 🐛 Bug 修复
- **Godot 本地化、JSON 树/表/代码编辑器与 Schema**：
  - 修复 Godot 多 CSV 绑定不同主键列名或大小写（如 `keys` 与 `code`/`KEYS`）时，树视图内联编辑台词并保存回写 CSV 会误将目标文件主键单元格写空的问题，并在 `updateCsvLocalizationCell` 增加主键列不可覆写保护。
  - 修复 Godot BBCode 解析与渲染漏掉自闭合 `[hr]`（含属性）与 `[tab]` 标签导致原文直接泄露的问题。
  - 修复 JSON 树视图跨越 260 行虚拟滚动阈值时因未同步 `scrollTop` 导致整屏空白、数组元素上移/下移或删节点未清空内联编辑态导致误覆盖错元素，以及顶部 JSONPath 结果预览未截断在超大文件下滚动卡顿的问题。
  - 修复 JSON 表格视图在字典末尾含标量元数据或对象数组末尾含 `null` 时点击「添加行」误克隆非对象并导致表格退化的问题；修复 `smartUnescapeJson` 把含 `\"` 的残缺文本包装为合法字符串字面量并误推修复建议的问题；修复 JSON Schema 悬停提示对 `"01"`、`"200"` 及 19 位数字字符串对象键误转为数组下标导致提示失效或丢失「必填」徽章的问题。
- **CSV、Excel (.xlsx) 与 Rainbow CSV**：
  - 修复所有 `.xlsx` Excel 工作簿工具栏误显「转换为当前分隔符」按钮的问题；修复 CSV/Excel 弹窗（多格式导出、分组聚合、清洗等）打开期间，按 `Ctrl+V` / `Ctrl+D` / `Ctrl+Z` / `Ctrl+Y` 会穿透篡改后台表格的问题。
  - 修复 CSV「分组统计」点击已隐藏列的分组项时静默不筛选的问题（点击时自动恢复该列可见并立即应用筛选）；修复切换 Excel 工作表时反向引用扫描缺少取消守卫导致旧表结果回填到新表的问题。
  - 对齐 Rainbow CSV 行扫描与光标列定位至严格 RFC 4180 规范，修复逗号后带空格再遇引号（如 `a, "hello, world"`）错误进入引号态的问题。
- **工作区核心、Markdown、本地历史、Rust `.gitignore` 与工具链**：
  - 修复 `.xlsx` 与虚拟沙盒（`Folio-Playground`）文档误显「本地修改历史」菜单及极端切 tab / 目录删除下弹窗状态残留导致全局快捷键锁死的问题；修复 Godot 外部回写未打开 CSV 时本地历史快照记录的是新内容而非改前原文的问题。
  - 修复 Markdown 预览带查找高亮时切换「极速模式」丢失 `.is-active` 当前命中标记的问题；修复 `SplitCompareView` 与 `JsonEditor` 剪贴板写入缺少可用性检查与失败提示的问题。
  - 修复 Rust `.gitignore` 解析末尾空格转义未按反斜杠奇偶性判断及 `[...]` 字符类对首字符 `]`、否定 `!`/`^`（排除 `/`）、边界 `-` 与转义处理不完整的问题；修复 `demoWorkspace.ts` 浏览器 `?demo=1` 预览模式对扩展格式支持、重名防覆盖与路径大小写一致性的问题；支持 `scripts/extract-release-notes.mjs` 按命令行参数指定版本号提取发布说明。

---

## v0.13.4 (2026-12-13)

### 🎨 体验与视觉优化
- **高可靠数据安全与状态一致性**：外部删除后点击「保留内容」的标签页自动标记待回存并支持 `Ctrl+S` 安全重建原文件（含已删除父目录），磁盘重新出现、重载或外部同步时自动清除缺失状态；在窗口关闭、切工作区、更新重启、标签切换及 CSV 规范化前统一安全提交挂起编辑，避免 AG Grid 行内编辑与公式栏草稿互相覆盖。
- **跨格式解析与搜索精度升级**：全面升级 Unicode 整词搜索、纯空白串查找高亮与命名捕获组 `$<name>` 替换；实现基于 O(log n) 模幂的任意精度 JSON Schema `multipleOf` 校验，以及 CommonMark §4.5/§5.2/§6.1 规范级反引号代码跨度、引用/列表嵌套围栏与前导 YAML Frontmatter 严格校验。

### 🐛 Bug 修复
- **Rust 后端、安全边界与工作区核心**：
  - 修复外部删除文件选择「保留内容」后无法按 `Ctrl+S` 重建落盘的问题，并确保编码/Base64/体积校验先于父目录创建执行，避免保存失败遗留空目录；修复 `save_workspace_image_in_workspace` 与拖放/单实例路径解析在 Windows `subst`/Junction 映射盘下返回物理规范路径而非逻辑工作区路径的问题。
  - 加固读取、图片复制与导出命令对符号链接指向非允许扩展名的拦截校验；修复 `saveTabByPath` 遗漏 `rescan` 依赖、纯文本「分析阅读」模式下 `Ctrl+F`/`Ctrl+H`/单步替换未自动切回编辑模式、沙盒重置未复位 CSV 表头与分隔符状态，以及 `onCloseRequested`/切工作区/关闭标签前的未提交编辑检查竞态。
- **JSON、JSONPath、YAML、Schema 与 Godot 对话工具**：
  - 全链路加固 `"__proto__"` 与 `Object.prototype` 键安全（覆盖 JSON 排序/增删改重命名/克隆、YAML、QueryString、逆向 Schema、CSV 导 JSON 及 Godot 翻译列字典），彻底避免原型污染或 `toString` 列冲突崩溃。
  - 修复非 `.jsonl` 文件损坏的多行 JSON 数组/对象误判为 JSONL、0 字段空对象生成非法 SQL DDL、JSONPath 科学计数法字面量过滤及 15 万+ 大数组 `$[*]`/`$..*` 栈溢出；修复 `JsonTableView` 64 位长整型列按字符串字典序排序、`JsonEditor` 每次击键重跑诊断装饰以及 Godot 试玩器字段大小写与别名对齐问题。
  - 修复 YAML 含冒号行内 `#` 注释、含控制字符多行字符串往返、折叠块标量（`>`）前导/段间空行与超缩进空白行、无显式缩进空块标量、嵌套行内序列 `- - a` 及流式映射 plain key 含冒号（如 `{foo:bar: 1}`）解析。
  - 修复 JSON Schema 空键指针 `"/"` 丢失、循环 `$ref` 栈溢出与同级关键字被覆盖、`oneOf`/`anyOf` 下 `allOf` 补全展开、悬停提示跨 `$ref` 继承与覆盖、大指数差 `multipleOf` 浮点上下溢、`#anchor` 非指针切片、引号内非法转义中断 `$schema` 扫描、冒号/逗号/字面量后误弹补全以及特殊字符键名未转义问题。
- **CSV、Excel (.xlsx)、纯文本分析与搜索替换**：
  - 修复 CSV 多行带引号单元格键盘直接编辑覆盖换行、外部修改后残留旧 Undo/Redo 栈、隐藏列/排序视图粘贴越界截断、公式栏与 Excel 工作表重命名 IME 组合键误提交及双提交、`Ctrl+F`/项目搜索/`Ctrl+G` 在排序或 QA 筛选下单元格行列定位偏移、纯 `\r` 换行解析，以及 Group By 点击 `∅ (NULL / Empty)` 筛选未区分大小写问题。
  - 修复 Excel `.xlsx` 的 1904（Mac）日期体系与 1900 年 3 月 1 日前序列号偏差、CJK 内置日期/时间格式 ID（`27`–`36`/`50`–`58`/`45`–`47`）、自定义格式引号剥离拼接及 `Standard`/`0.0s` 误判时间、百分比编码工作表路径、非 `r:` 命名空间关系属性与单列末尾空行丢失问题。
  - 修复 Godot 翻译 QA 占位符去重漏报重复 `%s` 缺失与双花括号/`%%` 转义误报、批量填补空单元格空替换误计数、Markdown 表格导出 `\|` 转义以及 Group By 非标准数字过滤。
  - 修复搜索替换在 `wholeWord`（`/u` 模式）下遇到 Emoji 等代理对字符的零宽正则死循环、纯空白查询在预览与编辑器间不一致、结构化小写日志级别误判（如 `last_error: none`）、折叠堆栈匹配标记、偶反斜杠 `\\u` 误解码，以及配置文件 `[section] # comment` 与含 `=` URL/Base64 值分割错误。
- **Markdown、盘古之白、健康检查、表格与预览**：
  - 统一严格 YAML Frontmatter 校验（防止正文分隔线 `---` 误吞任务列表或 URL，同时保留块标量缩进 `##` 与 `""` 空值一致）；修复 `GFM_TASK_LINE_PATTERN` 嵌套引用指数级 ReDoS、任务复选框跳过 HTML 注释/引用围栏/缩进代码及基于 DOM `data-source-line` 精确切换。
  - 实现 CommonMark §6.1 精确 N 反引号代码跨度扫描与引用/列表嵌套围栏及续行状态追踪；修复健康检查与反向链接对参考式链接/图片、内联数学 `$f[x](y)$`、`//` 与 `asset:` 外部地址、未解析方括号内嵌套 `<img>` 及同名文件规范排序的一致性；修复 `preprocessWikiLinks` 在 Windows CRLF 下的 Frontmatter 保护与代码哨兵防泄露。
  - 修复盘古之白跳过 4 空格缩进代码、多段 `$$...$$`、转义 `\$`、平衡方括号链接标签与嵌套链接图片 URL 保护；修复标题锚点双次剥离代码跨度与 Tab 缩进误提取、多行反缩进/前缀切换选区倒挂、GFM 表格跳过 `$$` 展示公式且保留行内 `$$` 表格单元格、预览 `urlTransform` 保留本地 `file://` 与 Windows 盘符路径，以及去除向 `<a>`/`<input>` DOM 节点泄露 `node` 属性。

---

## v0.13.3 (2026-12-13)

### 🎨 体验与视觉优化
- **全链路 64 位长整型无损编辑与计算**：在零外部依赖下引入无损 64 位整数透传机制，确保 Java Snowflake ID / 长整型字段在 JSON 格式化、压缩、递归键排序、脏 JSON 自动修复、树形视图内联编辑与摘要芯片、表格视图编辑与防重入回滚、JSONPath 条件筛选与导出、JSON Schema 数值/枚举/常量/科学计数法 `multipleOf` 校验、结构化 JSON Diff、YAML/CSV 互转、Java/GDScript/TypeScript/SQL 逆向代码生成以及 Godot 对话节点图谱全链路零精度丢失、零哨兵泄露。
- **状态栏精确虚拟选区与大文件交互打磨**：状态栏选区统计直连 CodeMirror `EditorView.findFromDOM`，对超大文档全选（`Ctrl+A`）与多光标选区精确统计真实字符数、词数与去重行数；优化 `SplitCompareView` 互斥差异视图切换与空筛选提示，大 JSON（≥400 KB）树形视图原地编辑采用乐观更新消除滚动重置与连续编辑覆盖，并将 Java 实体默认导出扩展名修正为 `.java`。

### 🐛 Bug 修复
- **Excel (.xlsx) 与 CSV 编辑引擎**：
  - 修复 `.xlsx` 解析中自闭合 `<xf .../>` 样式标签跨节点匹配导致日期/数字格式索引全盘错位、自闭合 `<si/>` 空共享字符串错位以及 `<rPh>` 注音标签贪婪吞掉日语/中文正文的问题。
  - 修复 CSV 单列/多列末尾空白行及 `.xlsx` 写回时空白行被裁切导致“添加行 / 下方插入行 / 新建空白表”消失的问题；修复 CSV 分隔符转换在多列 `.tsv` / `;`-CSV 下的源分隔符追踪与还原策略、切换表头/分隔符或规范化后残留旧撤销栈，以及单元格多行编辑器未改内容误标脏的问题。
- **JSON、JSONPath、Schema、Godot 与分页对比**：
  - 修复严格 `.json` 文件尾逗号在校验模式下误判通过、JSONPath 转义引号/反斜杠/方括号及联合键内逗号解析失败、JSON Schema `const` 在字符串引号内误推非字符串候选与未转义特殊字符、表格视图“复制/删除选中行”误删筛选隐藏行、树形/表格内嵌 JSON 弹窗未对 JSONC 去注释引发异常、树形视图首次挂载丢失外部搜索词以及大 JSON 异步解析卸载滚动容器的问题。
  - 修复 Godot 翻译表绑定列表误含二进制 `.xlsx`、死链点击无法逐层展开或循环跳转，以及试玩器点击 `END` 结束选项误判为断链的问题；修复分页对比切换文件后残留旧差异筛选与索引的问题。
- **工作区核心、搜索跳转、Markdown 与 Rust 后端**：
  - 修复开启自动保存时静默覆盖磁盘外部冲突改动、切换工作区或返回欢迎页后项目搜索与批量替换残留跨工作区结果、`Ctrl+F` 替换框禁用态按回车仍触发替换、正则替换 `$10`–`$99` 捕获组越界未按 JS 规范回退单数字组、Markdown 预览模式项目搜索跳转重置命中序号及无词按行跳转无响应、大 CSV（≥200 KB）搜索跳转提前清空目标、新建/重命名弹窗吞掉异步提交 Promise 导致提交中仍可关闭、关闭已外部删除标签页污染 `Ctrl+Shift+T` 以及工作区被删时困在专注模式的问题。
  - 修复子弹窗与 Mermaid 灯箱打开时全局快捷键与 `Ctrl+滚轮` 缩放穿透、IME 组合输入态下按 `Escape`/`Enter` 误关弹窗或搜索栏、图片/Mermaid 灯箱在叠加弹窗下误截获按键或修饰键缩放冲突。
  - 修复外部打开 Markdown 文件的本地相对图片无法读取、安全栅格 `data:image/*;base64,` 内联图片被拦截与空源永久显示“加载图片…”、多图拖拽单张失败中断剩余图片及 `.ico` 后缀映射、根相对路径 Markdown 链接（如 `/README.md`）在预览跳转/健康度体检/反向链接三处解析一致；完善盘古之白对引用链接定义、嵌套徽章图片、含平衡括号 URL（含裸 URL）及链接内代码/公式的保护，以及 GFM 表格行内代码管道符转义、尾部转义 `\|`、多反引号代码跨度与表格内 `[[Doc\|Alias]]` 双链解析。
  - 修复 Rust 文件监听切换工作区时的并发代次竞态、Windows `subst`/映射盘/Junction 下监听事件与重命名返回物理规范路径而非逻辑路径、以及 `list_workspace_assets_in_workspace` 扫描子目录时未继承工作区根 `.gitignore` 规则的问题。

---

## v0.13.2 (2026-12-12)

### 🎨 体验与视觉优化
- **前后端跨层契约测试护栏**：新增 `contracts.test.ts` 自动化契约测试套件，持续校验前端全部导出扩展名（含动态变量与映射表）与 Rust 后端白名单 100% 对齐、所有导出异步调用均已捕获异常、`chooseDocumentFile` 与后端支持格式一致、Tauri CSP 与远程 JSON Schema 策略一致以及文档站共享模块 CI 监听路径完整。
- **主菜单子菜单与弹窗交互打磨**：为「最近的工作区」子菜单增加零间隙悬停锚点桥接，鼠标横向滑入子菜单不再意外关闭；`CsvColumnsModal` 在无表头模式下禁用列名重命名并明确提示，在列名输入框按 `Escape` 仅撤销草稿不再误关整个弹窗。

### 🐛 Bug 修复
- **安全边界与 Rust 后端加固**：
  - 加固本地 JSON `$schema` 路径解析（禁止 UNC 网络共享、绝对路径、`file://` 与目录穿越）并在 Rust `read_text_file` 层强制校验受支持文本扩展名，彻底堵死恶意 JSON 触发任意文件读取与 Windows NTLMv2 凭据外泄风险。
  - 修复 Tauri CSP `connect-src` 阻断用户显式开启的远程 HTTPS `$schema` 拉取；在 Rust `export_text_file` 白名单补齐 `.yaml` / `.yml` / `.java`，并在 `JsonEditor` 与 `JsonTreeView` 的全部导出动作补齐 `.catch()` 失败提醒。
  - 修复 `save_workspace_image`、`create_workspace_entry`、`resolve_workspace_path`、`copy_image_to_workspace_assets` 与 `rename_workspace_entry` 面对符号链接及悬空符号链接的逃逸与覆写漏洞；修复 `valid_entry_name` 拒绝尾部句点与 Windows 保留设备名（`CON`/`NUL`/`COM1`–`COM9`/`LPT1`–`LPT9`），并支持 Unicode 仅改大小写重命名（如 `café.md` → `CAFÉ.md`）。
  - 修复外部链接打开对 IDN 国际域名与非 ASCII 路径的编码处理（WHATWG Punycode + UTF-8 百分号编码，避免 Windows ANSI `rundll32` 乱码）；修复 UTF-16LE/BE 文本解码二次 BOM 嗅探损坏内容（`decode_without_bom_handling`）、原子写入在 `rename` 前关闭句柄并使用 PID+序号唯一临时名、`.gitignore` UTF-8 BOM 破坏首条规则，以及文件监听忽略 `node_modules/*/.gitignore` 并在释放监听时通过 `stop_flag` 立即退出且在锁外释放避免卡顿。
- **前端核心状态与 CSV / JSON / YAML / Demo 修复**：
  - 修复 React 18 延迟批处理导致的 `tabsRef.current` 滞后问题（保障 `Ctrl+S` 保存 CSV 编辑栏、并发保存去重与 Windows 大小写路径切页同步一致）；修复 ≥200 KB 自动检测分隔符 CSV 的乐观缓存键错配导致的 0% 命中率。
  - 修复已排序 CSV 网格多行粘贴覆写错误行、Excel 工作表切换残留筛选/排序/选区、Group By `∅ (NULL / Empty)` 筛选丢失 `\N` 行（补齐 `maxNumConditions: 3`），以及删除/移动/拆分/合并列及 Undo/Redo 时的隐藏列键位错乱。
  - 修复 YAML 键/数组项后行内 `#` 注释吃掉嵌套结构及数组多行首行空格缩进往返偏移、JSON Schema 自动补全在引号内及未闭合换行引号时的前瞻状态反转、`generateJsonSchemaFromSample` 合并可空嵌套对象/数组时丢失 `properties`/`items` 与误判 `required`、`demoWorkspace` 目录重命名与非空目录删除复活、以及 `rewriteMovedPath` 混合 Windows `\\?\` 前缀切片偏差；同步补齐 `docs.yml` 监听 `src/lib/jsonPath.ts` / `jsonShared.ts` 并固定 `ThemeWidthPreview` SSR 数字格式化区域。

---

## v0.13.1 (2026-12-12)

### 🎨 体验与视觉优化
- **桌面安全边界与启动体验加固**：在 Tauri 生产包配置严格 Content Security Policy（CSP）；支持冷启动直接传入文件夹或多文件参数，并修复关闭主窗口仅剩新窗口时的单实例定向打开链路；全新桌面安装不再误弹“版本已更新”公告。
- **弹窗焦点管理、输入体验与短屏适配**：打开模态框时自动将焦点移入弹窗避免误操作背景文件树或编辑器；设置页字号/行高输入支持自由键入并在失焦/回车时校准；文档 `⋯` 菜单在 540px–740px 较矮窗口下自动滚动不再被截断；修复 `WhatsNewModal` 粗体内行内代码渲染与多处未定义样式变量/按钮类名。
- **操作手册交互组件同步升级**：手册 `JsonPathPlayground` 改为直接复用 Folio 同源零依赖 JSONPath 引擎（全面支持 `$..field`、`[0:2]`、`[?(...)]` 与多语种键名）；修复 `ThemeWidthPreview` 模拟预览 JSON 语法在跨明暗主题下的低对比度问题。

### 🐛 Bug 修复
- **数据安全与编辑引擎**：
  - 移除 JSON 打开、会话恢复与外部热重载时的自动 `JSON.parse/stringify`，彻底杜绝 64 位 Snowflake 长整型 ID 精度丢失与 CRLF 行尾改写；同步在 JSON 表格与树形视图数字列拦截超 15 位不安全整数。
  - 修复 CodeMirror（Markdown / 纯文本）快速输入与外部状态同步冲突导致的丢字/光标回跳，并将 Markdown `Ctrl+I`、`Tab` 与列表续行提升至 `Prec.high` 优先级。
  - 修复大 CSV（≥13 万行）因 `Math.max(...rows)` 导致 Worker 与主线程双重 `RangeError` 栈溢出卡死、≥200 KB CSV 快速连续编辑与源码视图切回的缓存竞态，以及 CSV 编辑栏失焦覆盖新选中单元格与多行展开提前提交问题。
  - 修复 `saveTabByPath` 3+ 并发保存队列竞态与 `Ctrl+S` 搭车静默自动保存吞报错、异步会话恢复覆盖新编辑脏标签、启动 3 秒静默更新检查破坏手动检查或清空待装更新包、以及 JSON 1,000+ 顺序键克隆覆盖已有键值等问题。
- **Rust 后端、编码与跨平台路径**：
  - 工作区目录扫描、全局搜索与图片收集增加最大深度（64 层）、规范路径环路去重、工作区边界校验与符号链接跳过，杜绝死循环与越界访问。
  - 遗留编码（GB18030 / Shift_JIS / EUC-KR）遇到不可映射字符时明确报错提醒切换 UTF-8，不再静默破坏为 `&#NNNNN;`；状态栏补全 `UTF-16BE` 选项。
  - 修复 Windows 文件监听路径遇到大小写字节长度变化 Unicode 字符（`İ` / `K`）触发切片 Panic、`.gitignore` 转义规则 `\#` / `\!` 解析异常，以及 Windows UNC（`\\server\share`、`\\?\UNC\`）与 POSIX 绝对路径前缀丢失和大小写去重问题。
- **搜索、Diff、四大格式与浮层交互**：
  - 全面支持 `^` / `$` / `^$` 等零宽正则并跳过 `\r|\n` 伪空行匹配；修复选区替换边界语义、跨文件替换保护脏标签内存不误刷磁盘、防抖陈旧状态校验遗漏选项/类型切换。
  - 大文件（≥1,227 行）文本 Diff 引入 Patience 唯一行锚点算法，消除中间数千行相同内容被误标为“已修改”的问题。
  - 修复 YAML 块标量（`|` / `|-` / `|+` / `>` / `- |-` / 首行缩进指示符）往返、JSONC 未闭合块注释与 `tsconfig.json` 状态栏校验一致、Rainbow CSV 跨行多行引号与字段内引号、Markdown 4 反引号围栏 / 表格 / 盘古空格 / TOC / Mermaid `<style>` 命名空间、OOXML 命名空间前缀与 SQL 反斜杠 / `IS NULL` 转义、Godot BBCode 校验与翻译弹窗写回失败保护、IndexedDB `tx.onabort` 与内存合并、Windows 顶栏双击最大化抵消、背景弹出层 Capture `Escape` 劫持前台弹窗、`Ctrl+P` 输入法合成态拦截与快捷键录制器过滤 `AltGraph`/`Process`/`Dead`。

---

## v0.13.0 (2026-12-11)

### ✨ 新增功能
- **纯文本 / 日志 / 配置文件专业工作台（Notepad++ 级能力 + 双视图分析）**：
  - **CodeMirror 6 引擎与多格式语法高亮**：全面支持 `.txt` / `.log` / `.ini` / `.cfg` / `.conf` / `.properties` / `.env` / `.env.*` / `.sql` 实时着色，内置 `Ctrl+D` 多光标逐个选中与 `Alt+拖拽` 列块选择。
  - **Notepad++ 级行操作工具箱、行书签与全局跳转行**：一键移除空行、合并连续空行、首尾空白清理、行去重（保留首次 / 仅保留重复行）、字典序/自然数字/行长/倒序排序、批量加前后缀（SQL/JSON/List 预设）、合并/拆行与大小写转换；内置行号槽书签（`Ctrl+F2` / `F2` / `Shift+F2` 及复制/删除/仅保留书签行）与全格式 `Ctrl+G` 跳转行/列（支持 `行号:列号`）。
  - **第二视图「分析阅读」**：内置 **日志分析器**（包含/排除过滤、正则、上下文行数、日志级别徽章筛选、Java 异常堆栈一键折叠与 `Tail -f` 实时追加追踪）、**长文阅读器**（自动提取中英文章节目录大纲）与 **KV 配置检查器**（自动解码 Java `.properties` `\uXXXX` Unicode 转义并点击回跳源码行）。
- **跨格式编辑底座与统一查找替换升级**：
  - **状态栏行列定位 & 换行符转换**：底部状态栏新增实时 `Ln X, Col Y`（点击直达 `Ctrl+G`）与 `CRLF / LF` 一键转换按钮；设置中心新增全局源码偏好（默认自动换行 `Alt+Z`、显示空白字符、2/4 空格缩进宽度）。
  - **统一 `Ctrl+F` 持久高亮 & 工作区跨文件批量替换**：新增全词匹配（`ab`）、仅选区查找替换、CodeMirror 全匹配高亮与 JSON 树/表视图 `Ctrl+F` 联动；`Ctrl+Shift+F` 项目搜索面板新增跨文件批量替换（自动保留多编码与本地历史快照）。
- **Markdown / JSON / CSV 深度进阶**：
  - **Markdown**：块级 `data-source-line` 精准双向同步滚动与预览双击反跳源码行、`/` 斜杠命令补全（表格 / Mermaid / 公式 / 警示块 / 代码块 / 任务 / 目录）、选区浮动格式条（Bubble Menu）、打字机居中滚动模式与自定义图片保存子目录（支持嵌套路径）。
  - **JSON**：树视图数组元素上移/下移排序、≥ 400 KB 大文件 Web Worker 后台异步解析、仅格式化选中片段、**JSON ⇄ YAML 与 JSON ⇄ URL QueryString** 互转导出弹窗，以及导出 JSONPath 筛选结果为 JSON 文件。
  - **CSV / Excel**：**8 色 Rainbow CSV 彩虹文本视图**（符合 RFC 4180 引号规范并实时显示当前光标列名）、Excel 风格顶部单元格公式栏（自动展开多行保护换行符）、**按列分组聚合统计（Group By）** 弹窗（计数/占比/求和/均值，点击分组精确筛选主表）以及 `.xlsx` 工作表新建、双击重命名、复制与删除。
- **开始页四语交互示例沙盒**：
  - 开始页四张格式卡片升级为可点击的「**体验示例**」入口，点击直达纯内存虚拟沙盒（不修改硬盘、不污染最近记录与会话），内置随中/英/日/韩四语实时切换的 Markdown、JSON、CSV、Log 与 Properties 精选示例并支持一键重置。

### 🎨 体验与视觉优化
- **首屏分包与交互打磨**：将 CodeMirror 公共搜索高亮模块按需动态加载以压缩首屏入口体积；完善快捷键速查面板、四语界面词条（100% 键与占位符对齐）以及四语操作手册与仓库 README。

### 🐛 Bug 修复
- **全面审计与边界加固**：修复 CRLF 文件在 CodeMirror 下的搜索高亮/选区偏移与行尾还原、跨文件替换保留原编码与监听防抖、`only-duplicates` 无重复行误清空文档、大 JSON 异步解析期间的只读保护、CSV 分组弹窗样式与精确列筛选、多行单元格公式栏换行保护、React 18 下 `.xlsx` 工作表操作提示与仅大小写重命名、Markdown 嵌套图片目录创建、以及 `ViewPlugin` 构造期同步重渲染等问题。

---

## v0.12.0 (2026-12-11)

### ✨ 新增功能
- **跨格式核心基础设施升级（本地历史、大文件保护与多格式扩容）**：
  - **本地历史快照（Local History）**：基于 IndexedDB 自动留存文档历史快照（单文件保留最近 30 份），顶栏 `⋯` 菜单一键打开时间线查看任意历史版本与当前版本的行级 Diff 并一键回滚。
  - **大文件分级保护与 CSV Web Worker 异步引擎**：≥ 200 KB CSV 交由独立 Web Worker 解析不阻塞界面，超过 5 万行自动启用极速模式（增量补丁撤销栈与按需统计）。
  - **新增原生多格式支持**：正式支持 `.xlsx`（原生多 Sheet Excel 读写）、`.tsv`（自动 Tab 分隔）、`.jsonc`（带注释/尾逗号 JSON）与 `.jsonl / .ndjson`（逐行 JSON 流）。
- **CSV / Excel 深度升级**：
  - **原生多工作表 `.xlsx` 读写与导出**：零外部重依赖实现多 Sheet 切换、原地编辑、跨工作表独立脏状态追踪与保存，以及任意 CSV 一键导出 `.xlsx`。
  - **Excel 级效率增强**：新增选区向下填充（`Ctrl+D`）、列宽按工作表自动记忆、一键生成 SQL `IN (...)` 子句及选中多单元格实时求和/均值。
- **JSON 逆向生成与远程 Schema**：
  - **五合一逆向代码与 Schema 生成**：在代码生成弹窗新增从当前 JSON 一键推断生成 **JSON Schema**、**TypeScript `interface`** 与 **Godot GDScript `class`**（与 Java 17 `record` / Lombok `@Data` 同台切换）。
  - **可选远程 HTTPS `$schema` 自动拉取与缓存**：可在设置中启用远程 `$schema` 加载（支持自动升级标准 `http://json-schema.org/` 并本地缓存复用），并全面兼容 `.jsonc` / `.jsonl` 的语法诊断、折叠、树形与表格视图。
- **Markdown 知识网络、表格工作台与多平台富文本**：
  - **Wiki 双链（`[[Note]]` / `[[Note#Heading]]`）、相对路径补全与反链（Backlinks）**：源码输入 `[[` 或 `](` 实时补全工作区笔记、标题锚点与图片路径，预览底部自动汇总并一键跳转反向引用文档。
  - **一键目录（`[[TOC]]`）与文档健康体检**：支持插入/原地更新多级目录；新增「文档健康体检」弹窗，跨全工作区扫描断链、失效标题锚点、缺失图片与孤立图片资源。
  - **可视化 GFM 表格工具箱**：光标位于表格内时自动浮现增删行列、对齐切换与一键美化工具栏，并支持网格弹窗快速插入新表格。
  - **多平台富文本复制与 Mermaid 灯箱导出**：新增「技术文档 / 微信公众号 / 飞书」三档富文本复制预设；Mermaid 图表支持独立全屏缩放灯箱及一键导出 SVG / 高清 PNG。

### 🎨 体验与视觉优化
- **操作手册版本号自动同步与四语门面翻新**：`docs-site` 构建时自动读取根目录 `package.json` 版本号彻底消除硬编码滞后，同步翻新中/英/日/韩首页亮点、交互式快捷键中心（新增 JSON & CSV 工作台分类）与四语格式指南。
- **代码架构整理与打包体积优化**：抽离公共核心模块（`agGridTheme`、`jsonShared`、`bbcode`、`markdownCore`）、拆分 App Hooks 与 5 份独立编辑器样式表，并解耦状态栏静态依赖，**前端首屏主包进一步压缩至 `490.37 kB`（零 Vite 警告）**。

### 🐛 Bug 修复
- **应用状态与后端加固**：修复多 Sheet `.xlsx` 切换工作表误清脏标记、外部重载与并发保存竞态；修复 Windows 盘符根目录路径解析、仅大小写变更重命名与多编码全文搜索；为 Rust 后端加入文本大小上限与 `.xlsx` 写入保护并实现 `cargo clippy --all-targets` 零警告。
- **CSV / Excel / JSON 边界修复**：修复 OOXML 自闭合标签/日文 `<rPh>` 音标/带颜色数字格式误判日期、CSV 筛选态下编辑/向下填充/二维粘贴对齐错位、JSON 树形编辑误触发工作区 CSV 磁盘读取、递归 `$ref` 死循环与 64 位 Snowflake ID 精度丢失等问题。
- **Markdown / Mermaid / 导出修复**：修复 Windows CRLF 换行打开即脏、`## C#` 标题 slug 误削 `#`、Mermaid `<foreignObject>` 导出 PNG 触发 Canvas 污染、以及导出 HTML/富文本残留代码头与表格列对齐丢失等问题。

---

## v0.11.0 (2026-12-11)

### ✨ 新增功能
- **SQL / Godot / Excel 六大模块 CSV 专业工作台全面上线**：
  - **多编码原生引擎（`encoding_rs`）与分隔符自由切换**：Rust 后端原生自动识别与读写 `UTF-8`、`UTF-8 BOM (Excel)`、`GB18030 / GBK`、`Shift-JIS`、`EUC-KR` 与 `UTF-16 LE`（基于中日韩常用字频打分精准区分中文 GBK 与韩文 EUC-KR），告别 Excel/Navicat 打开乱码；底部状态栏新增可点击编码胶囊支持一键切换保存编码；CSV 顶栏支持 `,` / `\t` / `;` / `|` 分隔符即时重解析与一键转换写回。
  - **Excel 级结构编辑与二维剪贴板互通**：新增「列管理」弹窗（新增列、重命名、删除、上下移重排、按列显隐及冻结左侧 0–3 列）、固定 `#` 行号列、在上方插入行、智能克隆行（自动递增如 `1001 → 1002`、`DLG_010 → DLG_020` 并避让冲突）、长文本/多行单元格编辑弹窗（实时统计行数/字数/占位符并支持 **Godot BBCode 实时渲染预览**）、表内独立 `Ctrl+Z / Ctrl+Y` 撤销重做栈，以及 **从 Excel / WPS 直接 `Ctrl+V` 二维区域粘贴（按当前选中单元格定位并自动补齐行列）** 与「复制 TSV」一键贴回 Excel。
  - **Godot 翻译表审校（L10n QA）仪表盘**：自动识别首列 `keys / id / code` 与 `zh / en / ja / ko` 等语种列（也可随时手动开启），顶栏可视化展示各语种翻译完成率进度条；支持一键筛选 **「全部行 / 仅看漏翻 / 仅看异常」**，自动高亮并悬浮提示重复 `keys`、占位符失配（`{0}` / `%s` / `{player}`）、未闭合 Godot BBCode 标签与自定义字符数上限超长告警。
  - **SQL 批量导出与数据清洗工具箱**：表格内置 `NULL / \N / ∅` 语义视觉胶囊、纯数值列自动右对齐并智能识别 16–20 位 Java Snowflake 长 ID 防精度丢失、活动列一键「高亮重复值 / 高亮空值」；新增「清洗」弹窗支持按全表/仅筛选行/指定列执行正则查找替换、仅填充空值、按列去重、去除首尾空白、删除全空行、大小写转换、加前后缀以及按分隔符拆分列与多列合并。
  - **多格式一键转写导出（SQL / JSON / Markdown / Excel BOM）**：新增「导出」弹窗，支持实时预览、一键复制或直接保存为 **SQL `INSERT`（自动识别数值/Snowflake ID/`NULL` 与批量值组）**、**SQL `UPDATE`（按主键列匹配生成）**、**JSON（对象数组或按主键键值字典，自动保护 16–20 位长 ID 为字符串）**、**Markdown 表格** 以及 **Excel 防乱码 UTF-8 BOM CSV**（均可切换导出全表或仅当前筛选行）。
  - **分页对比新增「表格 Diff」按主键/行号单元格级比对**：在双栏分页对比两个 `.csv` 文件时，自动识别 `keys / id / code` 主键列（支持下拉手动切换任意列或按行号对齐），精准高亮新增/删除列、新增/删除行与单元格内 `旧值 → 新值` 变更，并提供「仅看差异」与「上一处 / 下一处差异」快捷跳转。

### 🎨 体验与视觉优化
- **四语词条与操作手册 100% 同步**：全量新增 104 条 CSV 工作台词条已 100% 对齐简体中文、English、日本語、한국어四国语言；同步重写四语在线操作手册的 CSV 指南与四语仓库 README。
- **前端主包持续保持 500 KB 以内**：新增 CSV 工作台弹窗与核心引擎继续随 AG Grid 懒加载分包，不影响首屏冷启动速度。

---

## v0.10.0 (2026-12-11)

### ✨ 新增功能
- **Markdown 源码编辑区正式升级为 CodeMirror 6**：
  - 支持完整的 **GFM Markdown 实时语法着色**（标题层级着色加粗、粗体/斜体/删除线、行内代码、链接、列表与引用语义样式，无缝适配纯净白 / 暖纸白 / 深邃暗三套主题）。
  - 支持 **按标题章节、围栏代码块、引用与 GFM 表格自由折叠/展开**，并在工具栏新增「全部折叠 / 全部展开」快捷按钮与可开关行号槽、自动换行开关。
  - 所有格式工具栏按钮、写作快捷键（`Ctrl+B / I / K / Shift+X / Tab / Enter` 列表续写）与剪贴板截图粘贴均通过最小差分 CodeMirror 事务写入，原生融入 `Ctrl+Z / Ctrl+Y` 撤销重做历史，且不增加首屏主包体积（独立懒加载）。
- **JSON 外部 `$schema` 完整校验、悬停文档与智能自动补全**：
  - 自动解析文档根部声明的本地 `"$schema"`（相对或工作区路径），并在 JSON 源码顶栏新增 **`Schema`** 状态胶囊与下拉面板，支持一键绑定工作区内的 `.schema.json` 文件或选择任意本地 Schema 文件（按文件自动记忆绑定）。
  - 内置轻量级 JSON Schema Draft-07 / 2020-12 校验引擎（支持 `$defs / definitions` 内部 `$ref`、`type`、`required`、`properties`、`patternProperties`、`additionalProperties`、`enum`、`const`、数值边界/`multipleOf`、字符串长度/正则、数组长度/元组/唯一性以及 `allOf / anyOf / oneOf / not`），将所有违例精确映射至源码字符区间，呈现波浪下划线与顶部可切换的「上一个 / 下一个问题」定位条。
  - 新增基于 Schema 的 **实时自动补全**（对象属性键名与必填优先提示、默认值代码段、`enum / const / boolean / null` 取值补全）与 **鼠标悬停字段文档浮窗**（展示 `title`、类型、必填标识、枚举项、默认值与 `description`）。

### 🎨 体验与视觉优化
- **固定标签页（Pin Tab）重启持久化**：保存与恢复工作区会话时完整持久化 `pinnedPaths`，重启 Folio 后固定标签自动归组至左侧并保留防误关锁定状态。
- **修复会话恢复潜在竞态与外部变更即时同步**：同步修正快速磁盘下启动恢复会话时 `rootRef` 更新时序问题，并确保盘古之白、外部重载与任务复选框点击即时刷新 CodeMirror 文档无延迟。
- **四国语言 README 全面同步更新**：同步更新 `README.md`、`README.en.md`、`README.ja.md`、`README.ko.md` 的核心特性总览与最新安装包直链，全量新增 34 条 Schema 词条已 100% 对齐中 / 英 / 日 / 韩四语。

---

## v0.9.0 (2026-12-10)

### ✨ 新增功能
- **Windows 单实例防多开 & 关联文件直进新标签页**：接入 `tauri-plugin-single-instance`，在系统资源管理器中双击任意已关联的 `.md / .json / .csv / .txt` 文件时，自动唤醒并聚焦现有 Folio 主窗口，将目标文档直接作为新标签页打开（支持工作区外跨目录文件安全保存，不再重复启动多个窗口）。
- **Markdown 源码编辑区全面升级**：
  - 新增精致的源码格式化工具栏，一键插入标题、加粗、斜体、删除线、行内代码、引用、无序列表、任务列表、链接、代码块与表格。
  - 新增可开关的同步滚动行号槽与自动换行（Word Wrap）切换开关。
  - 重构快捷格式化写入链路，采用最小差分 `execCommand("insertText")` 并内置独立撤销/重做栈（`Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z`），彻底保留写作撤销历史。
- **分页对比新增全格式「文本 Diff」行级高亮模式**：
  - 双栏对比视图新增 **「文本 Diff」** 按钮（支持 `.md / .json / .csv / .txt` 所有格式），并排高亮展示新增、删除与修改行。
  - 内置 **「上一处差异 / 下一处差异」** 差异块快速跳转（带 `1 / N` 计数）与 **「仅看差异」** 筛选开关；同步放开非 Markdown 标签页的右键直接发起分页对比入口。
- **标签页拖拽排序与固定标签页（Pin Tab）**：支持鼠标拖拽标签页自由调整顺序（带插入定位指示线），支持在标签右键菜单或固定图标一键固定/取消固定标签页；固定标签自动归组至左侧且免受中键关闭与「关闭其他标签页」误关。
- **欢迎页「打开单个文件」与「最近文档」双视角**：欢迎页与左上角主菜单新增 **「打开文件…」** 入口，支持不加载整目录直接打开单篇文档；欢迎页最近记录卡片升级为 **「文件夹 / 文档」** 双分段切换，自动记录并支持逐项移除或一键清空。
- **沉浸专注模式（Zen `F11`）与选中文本实时字数统计**：
  - 按 `F11` 或在顶栏 `⋯` 文档菜单开启专注模式，一键隐藏侧边栏、顶栏、标签栏与状态栏并切换全屏沉浸视野；按 `F11`、`Esc` 或点击右上角轻悬浮胶囊随时退出。
  - 在任意编辑器或阅读视图中拖选文本时，底部状态栏实时弹出选中统计胶囊，展示已选行数、字符数与中英日韩混合词数。
- **首次启动自动匹配系统语言 & Markdown 警示块/脚注扩展**：
  - 全新安装首次启动时自动识别操作系统语言（中 / 英 / 日 / 韩），免手动配置开箱即用。
  - Markdown 预览完整支持 GitHub 风格警示块（`> [!NOTE]` / `[!TIP]` / `[!IMPORTANT]` / `[!WARNING]` / `[!CAUTION]`，适配三套主题与四语标题）以及 GFM 脚注（`[^1]`，含编号角标、本地化脚注区与平滑往返锚点跳转）。

### ⚡ 性能与体验优化
- **前端首屏主包瘦身 69%（压至 500 KB 以内）**：移除入口文件的 CodeMirror 静态依赖、将 `MarkdownEditor` / `SplitCompareView` / `JsonTreeView` / `QuickOpenModal` 转为按需懒加载，并将 `highlight.js` 精简为 22 种精选常用语言子集，主入口产物从 `1,561 KB` 骤降至 `484 KB`（gzip `175 KB`），冷启动更轻快。
- 全量新增界面文案同步覆盖中 / 英 / 日 / 韩四国语言，保持 100% 键名与占位符对齐。

---

## v0.8.0 (2026-12-10)

### ✨ 新增功能
- **Java & Godot 双栖 JSON 专业工作台（源码 / 树形 / 表格三视图协同）**：
  - **源码模式专业化**：新增实时语法红线诊断与精确 `第 X 行，第 Y 列` 点击跳行报错条、顶部 Sticky JSONPath 面包屑（点击任意层级跳转 + 一键复制路径）、2 空格垂直缩进参考线、按层级折叠胶囊（`1 / 2 / 3 / 展开`），以及「智能处理 ▾」下拉菜单（按 Key 递归排序、Redis 1–5 层智能去转义并格式化、压缩并转义回 Redis、JSON5/日志脏串自动修复）。
  - **树形视图「智能摘要 + 语义值芯片」**：折叠容器自动提取 `id / code / speaker / name / title / type` 与 ES `{ _id, _source }` 摘要预览；自动识别 10/13 位合理区间时间戳（单击复制本地时间、`Shift+单击` 复制 ISO-8601）、`#RGB / #RGBA / #RRGGBB / #RRGGBBAA` 色块预览与保留透明度原地取色，以及内嵌转义 JSON 字符串检查器弹窗（支持保存并按原层数重转义回写或展开为原生对象）。
  - **Godot 对话树 JSON ↔ 翻译 CSV 实时映射 & 节点跳转**：支持按工作区记忆绑定单表、多表或整个目录聚合 `.csv`，自动检测跨表重复 `code` 冲突；JSON 节点旁实时展示 Godot **BBCode 双态台词气泡**（渲染态支持样式、动效微标与变量芯片，源码态校验未闭合标签），支持顶栏切换语种列、漏翻/死码检查、点击气泡同屏编辑多语种并精准写回来源 CSV（自动同步已打开的 CSV 标签页）或直跳 CSV 行；内置同文件对话节点 ID 交叉引用 **`↗ 跳转`**、返回上级足迹、死链/孤立节点告警与交互式「试读对话」走查弹窗。
  - **树形视图升级为原地可视化编辑器**：支持布尔单击切换、字符串/数字/`null` 双击原地编辑（内置类型切换器与数字校验）、双击重命名键、添加字段、按前项骨架追加数组元素、智能克隆节点（自动递增数字 `id` 与零填充编号如 `DLG_010 → DLG_020`）、删除节点及独立 `Ctrl+Z / Ctrl+Y` 撤销重做栈。
  - **全新第三视图「表格视图（Table View）」**：基于 AG Grid 按需懒加载，自动识别 Elasticsearch `hits.hits[*]._source`（一键解壳）、对象数组与同构键值字典表（外层键作可编辑置顶首列 `Key`），支持嵌套子表切换、严格保类型编辑、嵌套单元格迷你 JSON 弹窗、添加/克隆/批量删除行与列统计。
  - **Java 实体类生成器 & 结构化 JSON Diff**：源码视图一键从 JSON 生成 Lombok `@Data` / Java 17 `record` / Plain POJO（支持 Fastjson2/Fastjson `@JSONField`、Jackson `@JsonProperty`、蛇形转驼峰、`Long` / `BigDecimal` 智能推断与嵌套静态内部类）；分页对比视图新增「结构 Diff」模式，彻底忽略键顺序与空白，按新增/删除/变更/类型变更精准展示字段差异。
  - **零配置结构异常自动检测**：无需 JSON Schema 即可在对象数组与同构字典中自动识别少数派字段类型偏离与疑似拼写错误键名（支持一键更正键名）。

### 🎨 体验与视觉优化
- 全量 142 条新增工作台文案已同步覆盖中 / 英 / 日 / 韩四语并保持 100% 键名与占位符一致；同步更新四语在线操作手册的 JSON 工作台完整指南。
- 树形视图与表格视图均继承 `--content-zoom` 正文缩放与三套主题视觉体系，并修复了异常 JSON 切换回树形视图时潜在的 Hook 调用顺序隐患。

---

## v0.7.1 (2026-12-10)

### ✨ 新增功能
- **中 / 英 / 日 / 韩四国语言完整本地化**：
  - Folio 客户端全面新增 **日本語（`ja-JP`）** 与 **한국어（`ko-KR`）** 原生界面词典（全部 418 条词条与占位符通过自动化 100% 校验对齐）；在「设置 → 通用 → 界面语言」支持四语分段一键切换，侧边栏与状态栏同步支持四语快捷轮换。
  - CSV 无表头默认列名、导出离线 HTML 的 `<html lang>` 属性以及 Markdown 预估阅读时长（扩展支持日文假名与韩文谚文）同步适配四国语言。
- **阅读正文滑块缩放与 `Ctrl + 鼠标滚轮` 手势**：
  - 正文独立缩放范围扩展至 **`60%–200%`**；新增原生 `Ctrl + 鼠标滚轮` 与触控板双指捏合缩放支持（内置方向重置与增量防过冲累加器，自动拦截 WebView2 整页缩放并在图片灯箱或弹窗打开时智能让位）。
  - 底部状态栏右侧常驻当前缩放百分比胶囊，**单击**向上弹出精细缩放气泡（带 `100%` 中心刻度与磁吸吸附、`5%` 步进滑块、`80% / 100% / 125% / 150%` 快捷档位与提示文案），**双击**一键复位 `100%`；顶栏 `⋯` 文档菜单同步升级内置滑块。
  - 全格式正文缩放无死角联动：同步增强 JSON 树形视图行高与 CSV AG Grid 行高/表头高度随 `--content-zoom` 自适应。
- **在线交互式多语操作手册与客户端直达入口**：
  - 在客户端左上角主菜单、文档顶栏 `⋯` 菜单与 `Ctrl+/` 快捷键速查弹窗均新增 **「使用手册」** 入口，按当前界面语言自动在系统浏览器打开对应语种的操作手册（https://silen2.github.io/folio/）。
  - 仓库上线四语互链 README（`README.md` / `README.en.md` / `README.ja.md` / `README.ko.md`）及基于 VitePress 打造的现代化四语交互式操作手册站（含桌面窗口模拟器、32 项快捷键检索器与 JSONPath 在线试算演练场）。

---

## v0.7.0 (2026-12-09)

### ✨ 新增功能
- **静默自动更新、后台检查与更新后「新版本变化」弹窗**：
  - Windows 更新器升级为 `quiet` 静默安装模式并锁定 `currentUser` 安装，更新过程无需手动点选安装向导；安装重启前自动校验未保存标签页，避免草稿丢失。
  - 桌面端启动 3 秒后静默检查新版本（可在「设置 → 常规」开关），发现新版本时在顶栏与欢迎页展示 `↑ vX.Y.Z` 轻提示徽标，并在设置页支持查看下载进度、预览新版本说明及随时点击「查看更新日志」。
  - 升级完成后首次启动自动弹出「新版本变化」卡片弹窗（展示 `v旧 → v新` 徽标与分类更新清单）；同步新增「启动时恢复上次会话」选项，自动恢复工作区与标签页。
- **本地 Markdown 图片预览与全屏缩放灯箱**：Rust 后端新增工作区隔离的安全图片读取（上限 20MB），Markdown 阅读视图与分页对比视图自动解析本地相对/绝对图片路径；点击任意图片可打开全屏灯箱，支持滚轮、`+/-`、`0` 与双击在 `50%–400%` 间流畅缩放。
- **多格式文档导出与富文本复制**：顶栏 `⋯` 文档菜单新增「导出 / 分享」分组，支持打印/导出 PDF（附带专属 `@media print` 干净排版样式）、导出独立离线 HTML 文件（自动嵌入主题与图片），以及一键复制富文本便于直接粘贴至飞书、Notion 或邮件客户端。
- **Markdown 交互式任务列表与 YAML Frontmatter 卡片**：阅读模式可直接点击勾选/取消 `- [ ]` / `- [x]` 任务复选框并精准写回源码；文档顶部 YAML Frontmatter 自动渲染为可折叠元数据卡片且不干扰目录大纲提取。
- **Markdown 写作快捷键与剪贴板截图自动保存**：源码编辑器新增 `Ctrl+B`（加粗）、`Ctrl+I`（斜体）、`Ctrl+K`（链接）、`Ctrl+Shift+X`（删除线）、`` Ctrl+` ``（行内代码）、`Tab / Shift+Tab` 多行缩进与回车自动续写有序/无序/任务列表；按 `Ctrl+V` 粘贴剪贴板截图时自动保存至 `./assets/image-*.png` 并插入对应 Markdown 图片语法。
- **Windows 系统文件关联**：安装包自动注册 `.md`、`.json`、`.csv`、`.txt` 文件关联，支持在系统资源管理器中通过「打开方式」或双击直接用 Folio 打开。
- **收藏文档、资源管理器定位与路径复制**：文件树右键菜单与标签页右键菜单新增「在资源管理器中显示」「复制完整路径」「复制相对路径」与「收藏/取消收藏」；侧边栏顶部新增可折叠「收藏文档」分区，重命名或删除文件时自动同步收藏列表。
- **JSON / CSV 轻量数据分析与导出**：
  - CSV 表格新增实时列统计条（过滤后行数、非空数、唯一值及数值列的求和 / 均值 / 最小 / 最大值）与导出当前筛选结果为 CSV。
  - JSON 树形视图支持实时 **JSONPath 查询**（如 `$.items[*].name`）并展示命中结果条，同时支持将 JSON 对象数组一键导出为 CSV。

### 🎨 体验与视觉优化
- **侧边栏与 Markdown 目录大纲顺滑抽屉动画**：收起/展开采用双层固定内宽抽屉平滑推拉，全程无文字重排；拖拽调宽时自动切换零延迟响应，并完整遵循系统「减少动态效果（`prefers-reduced-motion`）」偏好。
- **分段控制器液态滑块**：为顶栏视图模式、欢迎页类型切换、筛选栏、设置页主题与语言等全部 8 处分段控制器升级 GPU 驱动的平滑滑动指示条。
- **按钮语义微交互与方向感浮层入场**：为齿轮、加号、返回/前进、侧边栏切换、星标、图钉、定位及代码复制成功等按钮加入轻盈的 GPU `transform` 微动效；主菜单、`⋯` 菜单、右键菜单、查找条、`Ctrl+P` / `Ctrl+Shift+F` 与居中弹窗按弹出锚点方向入场。
- **主题切换平滑过渡与标签页轻量入场**：切换纯净白 / 暖纸白 / 深邃暗主题时全界面柔和过渡 240ms（静置零性能开销）；新建标签与切换文档具备轻盈入场动效，且保持 CodeMirror / AG Grid 实例不重挂载。
- **Markdown 顶部阅读进度条**：长文档阅读区顶部新增 `2px` 主题色渐变进度细线，通过 `transform: scaleX` 直接驱动实现滚动零 React 重渲染，短文档与打印视图自动隐藏。
- **欢迎页交错入场与滚动条静默淡出**：欢迎页卡片与最近访问列表增加克制的交错入场与悬浮层次感；主要阅读区、侧边栏与弹窗的滚动条在静置时完全透明，鼠标移入容器后柔和显形，兼顾纯净留白与可发现性。

### 🐛 Bug 修复
- 修复 Markdown 阅读模式下点击外部 `http/https/mailto` 链接直接劫持桌面主窗口的问题，改为调用系统默认浏览器安全打开，并支持 `#标题锚点` 页内平滑滚动跳转。
- 修复异步粘贴剪贴板截图期间快速切换标签页可能将图片链接写入错误文档的竞态问题。
- 修复中文输入法（IME）选词回车时误触发 Markdown 列表自动续写的问题。
- 修复 CSV 表格使用顶部快速筛选后，底部列统计条未随筛选结果即时刷新的问题。
- 修复启动自动恢复上次会话期间手动切换工作区可能引发的异步竞态，以及未及时清理已删除失效标签页的问题。
- 修复图片全屏灯箱滚轮缩放触发被动事件监听器警告的问题。
- 修复 Windows 本地开发联调时 `vite.config.ts` 地址绑定与 `tsc -b` 残留 `vite.config.js` 的冲突，并清理 Rust 非测试构建中的 `dead_code` 警告。

---

## v0.6.0 (2026-12-07)

### ✨ 新增功能
- **实时文件监听与安全热重载**：基于 Rust `notify` 实时监听当前工作区变更（带防抖与原子临时文件过滤）；干净标签页在外部修改后自动热刷新，未保存的脏标签页与被外部删除的文件则展示顶部保护提示条，支持一键重新加载或保留本地草稿。
- **页宽设置与顶栏「⋯」文档菜单**：顶栏新增 `⋯` 文档菜单，提供飞书同款三档可视化页宽卡片（默认 / 较宽 / 全宽），支持实时重排对比并与「设置 → 外观」双向同步持久化。
- **搜索与替换全面重构**：
  - `Ctrl+F` / `Ctrl+H` 升级为画布右上角轻量悬浮查找替换条，支持 Markdown **阅读模式直接正文高亮并滚动定位**、区分大小写（`Aa`）、正则表达式（`.*`）、单条替换与全部替换。
  - `Ctrl+Shift+F` 全项目搜索升级为「左侧按文件分组折叠 + 右侧实时前后文预览」双栏弹窗，长行以命中词为中心智能截取，支持 `Aa` / `.*`、`MD / JSON / CSV / TXT` 类型筛选与保留上次搜索词。
- **Markdown 阅读体验升级**：支持按需懒加载 **Mermaid 图表渲染**（跟随三套主题，支持图表/源码切换与复制）、**KaTeX 数学公式**（行内 `$...$` 与块级 `$$...$$`）、**代码块语法高亮**（纯净白 / 暖纸白 / 深邃暗三套专属语法色板）以及 **目录大纲滚动跟随高亮（Scroll Spy）**。
- **正文独立缩放与窗口置顶**：支持 `Ctrl+=` / `Ctrl+-` / `Ctrl+0` 及 `⋯` 菜单独立缩放正文内容（`70%–180%`，不放大侧边栏与顶栏），状态栏显示可一键复位的缩放徽标；`⋯` 菜单新增「窗口置顶」开关与顶栏常驻置顶图钉提醒。
- **安全删除进系统回收站**：删除文件或文件夹改为通过系统回收站（`trash` crate）安全移除，支持随时恢复，避免误删不可逆。
- **上下文感知忽略与 `.gitignore` 解析**：仅在存在代码工程清单（如 `package.json`、`Cargo.toml`、`pom.xml` 等）的目录旁跳过 `build` / `dist` / `target` / `out`，普通笔记目录不再误藏；支持层级 `.gitignore`（通配符、目录规则、锚定路径与 `!` 反选）。
- **标签页与键盘效率升级**：新增 `Ctrl+Shift+T` 恢复已关闭标签页（同步加入标签右键菜单）、`Ctrl+1–9` 快速切换标签页、侧边栏文件树全键盘导航（`↑/↓/←/→/Enter/F2/Delete`）以及 `Ctrl+/` 快捷键速查面板。
- **`Ctrl+P` 快速文件切换器**：支持英文模糊子序列、中文拼音首字母与全拼高亮检索（`pinyin-pro`）及最近访问优先排序。
- **中文排版「盘古之白」**：顶栏 `⋯` 菜单一键为 Markdown / 纯文本补齐中英文与数字间的优雅空格，自动跳过 Frontmatter、代码块、行内代码、数学公式与 URL 链接。

### 🎨 体验与视觉优化
- **Sonner 风格堆叠 Toast 通知**：右下角轻量堆叠提示替代原顶栏易截断的文字胶囊，支持 `info / success / warning` 语义图标、同类操作就地刷新与点击关闭。
- **浮层立体层次精修**：为全部下拉菜单、右键菜单、查找条与弹窗统一升级 `0.5px` 精细描边环与多层环境阴影，适配三套主题。

### 🐛 Bug 修复
- 修复浅色与暖纸主题下搜索结果选中态与弹窗底色同色导致不可见的样式问题。
- 修复 `onDragDropEvent` 随切换文件重复注册与 `onResized` 缺少卸载守卫导致的原生事件监听泄漏问题。
- 修复 Windows 环境下 `rename_workspace_entry`、`startup_file`、`resolve_drop_path` 泄露 `\\?\` 长路径前缀以及 `watcher` 忽略规则在大小写/UNC 路径下的匹配缺陷。
- 修复 React 18 StrictMode 下分页对比「交换左右栏」及关闭/打开标签时的嵌套 `setState` 副作用问题。
- 修复全项目搜索、目录扫描与打开文件时的异步乱序覆盖竞态，以及阻塞确认弹窗弹出时后台快捷键穿透与双弹窗叠加问题。
- 修复重命名或删除文件夹时未校验/同步内部已打开标签页的问题。
- 修复 WebView2 下选中 `<textarea>` 文本按 `Ctrl+F` 无法自动带入选区、焦点离开输入框后按 `Escape` 无法关闭查找条，以及正则多行锚点（`^`/`$`）与后行断言替换失效的问题。

---

## v0.5.0 (2026-11-29)

### ✨ 新增功能
- 新增标签页右键菜单（分页对比、关闭当前页、关闭其他页、关闭全部页）与鼠标中键关闭标签页。
- 新增 Chrome 风格「分页对比」双栏阅读模式（支持左右交换、同步滚动，对比期间源码与分栏模式自动置灰）。

---

## v0.4.1 (2026-11-29)

### 🐛 Bug 修复与优化
- 修复 Tauri v2 注册 `onCloseRequested` 后缺少 `core:window:allow-destroy` 权限导致右上角关闭按钮无响应的问题。
- 更新 Windows 程序管理页与安装包应用描述为「轻量化的md、text、csv和json阅读器」。

---

## v0.4.0 (2026-11-29)

### ✨ 新增功能
- 品牌升级为 **Folio**，更换全新现代缎带 `F` 图标并保留旧版本本地配置兼容性。
- 启动与欢迎页自动校验最近打开文件夹是否存在，自动清理已失效路径并阻止打开已删除目录。
