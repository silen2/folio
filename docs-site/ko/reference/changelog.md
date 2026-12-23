# 변경 기록 (Changelog)

이 문서에는 **Folio**의 모든 버전별 새 기능, 사용성·시각 개선 및 버그 수정 내역이 기록되어 있습니다. 새 버전이 배포되면 GitHub Releases 페이지와 앱 내 변경 기록에도 동일한 내용이 동기화됩니다.

## v0.14.6 (2026-12-23)

### 🐛 버그 수정
- **Markdown 다중 줄 참조 정의 펜스 반전 치명적 버그 수정(P0)**:
  - `parseReferenceLinkDefAt`가 여러 줄 참조 링크 대상 URL을 읽을 때 CommonMark/GFM 블록 중단 줄(```` ``` ````, `~~~`, `---`, `===`, `$$`, `<div>`, `<!--` 등)을 차단하지 않아 코드 블록 시작 펜스를 삼키고 문서 전체의 펜스/수식 짝이 뒤집히던 문제를 수정했습니다.
- **Markdown 표·Pangu·각주·미리보기 검색·WikiLink 자동완성 보강**:
  - 5개 줄 스캐너(참조 정의 수집, 목차 추출, 펜스 판별, 분할 미리보기, TOC 갱신)의 `inGfmTable` 및 `indentState` 초기화를 통일해 GFM 표 직후 4칸 들여쓰기 코드 오인을 방지하고, 헤더에 `|`가 없는 유효한 1열 GFM 표(`Header\n| --- |\n| val |`)를 지원합니다.
  - Pangu의 여러 줄 링크 스캐너를 CommonMark §6.3 상태 머신으로 교체해 따옴표 제목 내 `(`/`)`, `<` 시작 연속 줄, 블록 중단 `](`, 링크 닫힘 줄 뒤의 여러 줄 주석/수식을 안전하게 처리합니다.
  - 각주 참조 추출 경계 4건(미닫힘 괄호 내부 유효 링크, 여는 `[` 없는 `foo](bar[^2])`, GFM 일반 자동 링크, `[` 포함 잘못된 각주 ID), 각주 정의 경계(Setext `===`, GFM 표 종결, 인용 내 지연 연속), 빈 `- [ ]` 뒤 `===`·비중단 `2. cont` 작업 줄 판별을 수정했습니다.
  - 분할 미리보기 검색의 각주 내 펜스/수식 억제 해제, 여러 줄 각주 4칸 들여쓰기 잔류, 미닫힘 인라인 `<!--` 미초기화, `indentState` 누락, 꺾쇠 링크·원시 HTML 태그 유령 카운트를 해소했습니다. `[[#` 제목 자동완성에서 중복 제목을 구분하고 `<>$|` 충돌을 방지하며, 인라인 코드 HTML 엔티티 제목(`` ## `a &amp; b` ``) 화면 밖 점프를 지원합니다.
- **JSON / JSONL / Schema / YAML / TOML / KV / Godot / 선택 정규식 수정**:
  - UTF-8 BOM/Unicode 공백이 포함된 JSONL의 0번 레코드 누락 및 줄 번호 -1 밀림, 한 줄 미닫힘 문자열 Schema 자동완성 시 `,`/`}`/`]` 삭제, 잘못된 앞선 JSONL 줄로 인한 `prefixItems` 인덱스 어긋남을 수정했습니다.
  - YAML 여러 줄 플로우 인라인 주석 제거 시 `atTokenStart`/`afterFlowOrQuoted` 상태 유실, 큰따옴표 줄 끝 `\` 개행 이스케이프 오류, 블록 컨텍스트 여러 줄 큰/작은따옴표 스칼라 미닫힘 오류를 수정했습니다.
  - 여러 줄 TOML 삼중 따옴표(`"""`/`'''`) 편집 시 따옴표·인라인 주석 유실, 여러 줄 인라인 테이블 쉼표 뒤 `#` 주석 검증 실패, `#` 포함 여러 줄 배열의 문자열 오변환, KV `key : value` 콜론 앞 공백 누락 및 URL `=` 오분할, `\uXXXX` 공존 시 `\\` 불일치로 인한 Diff 오탐, Godot 현지화 CSV 저장 시 UTF-8 BOM 유실을 수정했습니다.
  - 선택 영역 정규식의 lookbehind 내부 우측 문맥 판별(`(?<=foo$)` 등), `regex + wholeWord` `rangeTo` 백트래킹, 범위 초과 일치 후 `lastIndex` 되감기, 선행 0 수량자(`\ba{00,3}`)·역참조·8진·비16진 `\x`/`\u` 분류를 수정했습니다.
- **CSV / Excel·탭 바·팝오버 조율·Rust 인코딩 감지 수정**:
  - `>= 200 KB` `.xlsx` 활성 시트 이름 변경 시 `useCsvTableAsync`가 파싱된 표를 유지해 `CsvEditor` 언마운트 및 열 너비·필터·정렬·실행 취소 손실을 방지하고, 수식 입력줄·여러 줄 편집·행 작업에서 숨긴 열과 필터링된 행을 차단했습니다.
  - 탭 바 고정/비고정 영역 교차 드래그의 유령 표시선을 제거하고 혼합 `[고정, 일반]` 분할 캡슐 밖 드래그 시 자연스럽게 분리(`detach`)되도록 개선했으며, App 메뉴·사이드바 필터·PlainText 도구 모음 간 `folio:dismiss-popovers` 양방향 상호 배제를 완성했습니다.
  - Rust `decode_text_bytes`에서 비말단 64 KB 경계 끝 1–3바이트에 걸친 UTF-8 오류도 `err_sample`을 실행하고, 전방 동기화로 오류 앞 수 KB 문맥을 보존하며 동기화 바이트를 `< 0x30`으로 제한해 GB18030/Shift-JIS/EUC-KR 다바이트 문자 절단을 차단했습니다.

### 🎨 사용성 개선 및 최적화
- **협폭 데스크톱 상단 바 보호 및 다크 테마 대비 표준화**:
  - 좁은 창에서 사이드바 최대 폭을 `Math.max(200, viewportWidth - 520)`으로 조정하고 `<= 860px` / `<= 800px` 압축 규칙을 추가해 `720px` 최소 너비에 사이드바 열림·비교 모드·업데이트 배지가 겹쳐도 창 제어 버튼이 잘리지 않도록 개선했습니다.
  - 다크 테마에서 `#fff`/`#ffffff`가 하드코딩된 4곳(`.btn-danger`, `.tab-drag-ghost-badge.is-detach`, `.text-menu-count`, `.json-inline-btn.is-confirm`)을 `var(--text-inverse)`로 통일해 WCAG AA/AAA 대비를 확보했습니다.

## v0.14.5 (2026-12-23)

### 🐛 버그 수정
- **상태 표시줄 팝오버 잘림 및 `.xlsx` 동시 저장 치명적 버그 수정(P0)**:
  - `.canvas-footer`를 `overflow: visible`로 복원해 인코딩·확대/축소 팝오버가 잘리지 않도록 수정하고 좁은 캔버스에서는 자동으로 왼쪽 정렬되도록 보강했습니다.
  - `.xlsx` 저장 중 시트 추가·복제·이름 변경이 동시에 발생할 때 활성 시트가 첫 시트로 되돌아가거나 이후 편집이 유실되던 문제를 수정하고, 정적 저장 후 남은 오래된 수식 메타데이터도 함께 정리했습니다.
- **Markdown 분할 각주·Pangu·표·미리보기 검색·내보내기 전면 보강**:
  - 컨테이너 중첩 미닫힘 펜스/수식 및 Type-6/7 HTML 블록의 오닫힘, 각주 내 4칸 들여쓰기 수식/HTML/주석 끊김, 인용 내 빈 `>`·목록 연속·탭 걸침 들여쓰기·비문단 블록 종결·인용 직후 최상위 각주, 아포스트로피 URL(`Newton's_law`)·비링크 `](`·URI 자동 링크·꺾쇠 제목·미닫힘 `](`의 $O(N)$ 처리를 수정했습니다.
  - 각주 내부 참조 정의의 선정의 우선순위를 보존하고 전이 각주 스캔에서 참조 URL을 제외했으며, 비분할 내보내기/PDF 인쇄 시 이미지·Mermaid 대기(빈 Mermaid 4초 지연 제거), HTML 제목 `id` 주입 시 속성 따옴표 보호, `normalizeChunkTextForPreviewSearch`의 블록 종결·4칸 코드·주석/백틱 우선순위를 수정했습니다.
  - Pangu의 여러 줄 `<...>` URL·닫힘 줄 연속 링크·인라인 수식/주석 `](`·$O(N)$ 괄호 선탐색, GFM 표 이후 `inGfmTable` 초기화·`<4` 들여쓰기 검사·짝수 `\\|` 셀·삼중 백틱 코드 스팬 행·0행/표 직후 Enter 연속, UTF-8 BOM Frontmatter, `|` 포함 제목 자동완성, 분할 비교 단일 창 스크롤 분리를 수정했습니다.
- **JSON / JSONL / Schema / YAML / TOML / XML / KV / Godot / 선택 정규식 수정**:
  - 엄격 JSONL 인덱서에서 미닫힘 `{`/`[`·후행 쉼표·주석·잘못된 문자열 이스케이프를 거부하고 실패 행 롤백을 $O(N)$으로 개선했으며, JSONL `$[recordIdx]` 경로에 사전 인덱싱과 빈 줄/EOF 보정을 추가했습니다.
  - YAML 루트 `&anchor`·`- &empty` 형제 항목 삼킴·여러 줄 플로우 따옴표 `#`·$O(L)$ 증분 스캔, TOML 암묵 테이블 경유 점 키 재오픈 차단, XML `xml:space="preserve"` 주석 보존 및 잘못된 DOCTYPE 차단, KV `preserveUnicodeEscapes`+`encodeUnicode` 이중 이스케이프 및 `C:\`/주석/빈 줄 경계를 수정했습니다.
  - Godot 대소문자 혼합 언어 키(`zh_CN`), `+` 접두 대정수(잘못된 `+-` 거부), 단일 JSON 모달 `disallowJsonl`, `csvAsync.ts` 종료 워커 리스너 분리 및 타임아웃 재전송 타이머 초기화, 선택 영역 정규식 우측 문맥 판별(`[\w$]+`·`foo(x|\b)`·널러블 `\b`/`\B`·`\cm`·`\\r\n`)을 수정했습니다.
- **CSV / Excel 워크벤치·탭 바·Rust 백엔드 수정**:
  - CSV 분할 비교 종료 직후 해제 중인 AG Grid에서 `api.getColumnState()` 호출로 발생하던 크래시를 수정하고 전체 `gridRef`/`csvGridRef` 호출에 `isDestroyed?.()` 가드를 적용했습니다.
  - 열 병합 후 `targetCol` 오프셋, 수식 입력줄 여러 줄 붙여넣기 확장, `<v>` 없는 수식 열, 시트 조작 시 검색 초기화, `.tsv` ↔ `.csv` 이름 변경 구분자 동기화, `ConfirmDialog` 실행 중 잠금, `TabBar` 고정+비고정 스왑 캡슐 드래그, `handleJsonAction` 최신 본문 조회, XML 템플릿 감지, 변경 기록 하위 항목 연속 줄을 수정했습니다.
  - Rust `LineMatcher`의 `İ`/`ẞ` 동일 길이 상쇄 오프셋, `decode_text_bytes` 2-윈도우 샘플링(64 KB 초과 손실 유럽어 UTF-8과 2바이트 호환 헤더의 GB18030/EUC-KR/Shift-JIS 동시 보호), 일반 파일 삭제 시 끝 `/`·`/.` 경로 차단을 수정했습니다.

### 🎨 사용성 개선 및 최적화
- **반응형 도구 모음·좁은 상단 바·팝오버 레이어 정렬 개선**:
  - `.csv-filter-bar > .tool-group`에 자동 줄바꿈을 적용해 CSV 및 JSON 트리 도구 모음 우측 버튼 잘림을 해소하고, `<= 960px` / `<= 800px` `.tool-btn` 압축과 사이드바 최대 폭 뷰포트 제한으로 `720px` 초협폭(비교 모드 포함)에서도 창 제어 버튼을 온전히 유지했습니다.
  - `.canvas-topbar` z-index 상향 및 `folio:dismiss-popovers` 연동으로 JSON·상태 표시줄·문서 메뉴 팝오버 겹침을 제거하고, 컨테이너 기준 좌우 정렬과 세로 스크롤을 적용했습니다.
  - CSV 요약 막대에 열·그룹·빠른 검색·번역 검수 필터를 한 번에 해제하는「필터 지우기」버튼을 추가하고 숨겨진 행의 수식 입력줄 잔류 값을 정리했습니다. 열 관리 세로 이동 버튼 라벨을「위로 이동 / 아래로 이동」으로 통일하고, 명령 팔레트 실행 시 플로팅 메뉴 자동 닫기 및 Frontmatter 태그·복사 버튼·사이드바 검색 라벨 한 줄 유지를 적용했습니다.

## v0.14.4 (2026-12-22)

### 🐛 버그 수정
- **상단 탭 전환 불가 및 `.xlsx` 저장 데이터 유실 치명적 버그 수정(P0)**:
  - 실제 Chromium / WebView2 환경에서 상단 탭 클릭 시 문서가 전환되지 않던 문제를 수정했습니다(`TabBar`가 `pointerdown` 즉시 `setPointerCapture`를 호출하지 않고 실제 드래그 임계값 초과 시에만 캡처하도록 변경).
  - `.xlsx` 활성 시트 이름의 앞뒤 공백 등이 `sanitizeSheetName`으로 정규화된 뒤 `activeSheet`가 갱신되지 않아 이후 편집이 변경 감지 누락·저장 건너뛰기·시트 전환 시 유실되던 문제를 수정했습니다.
- **Markdown 분할 각주·표·내보내기·검색 전면 보강**:
  - `See note[^1]:` 및 `\\[^1]` 각주 누락, 빈 줄 없는 `<!--` / HTML 블록 / `$$` 직후 각주 삼킴, `inGfmTable` 블록 경계 초기화 누락, `formatAllMarkdownTables`의 후행 각주 훼손, 인용/목록 내 각주 누락, 인라인 주석/수식 내 유령 각주 생성을 수정했습니다.
  - 청크 간 중복 `fnref` ID, `↩²` 및 전이 각주 백링크, `-숫자` 접미사(`[^note-1]`)·한글/퍼센트 ID 화면 밖 점프, `<UnifiedFootnotesSection>`의 WikiLink/GitHub 알림/작업 줄 번호 누락, 분할 미리보기 검색의 각주 영역 제외 및 다중 줄 주석/참조 정의 유령 카운트를 수정했습니다.
  - 대용량 Markdown 내보내기·인쇄 시 미렌더링 Mermaid 대기 및 `.md-mermaid-loading` 제거, 타임아웃 시 `forceRenderAll` 누수, `#footnote-label` 대형 H2 스타일 오적용, 참조 정의 백슬래시 손상·불균형 괄호 허용, 2–3칸 들여쓰기 각주 수식, 빈 번호 목록 분할, `SplitCompareView` `[[#제목]]` 이동, 비분할 각주 제목 슬러그 불일치, 가상 목차 축소 시 공백, 미닫힘 펜스 끝 청크 참조 유실을 수정했습니다.
- **YAML / TOML / XML / KV / Godot / JSON Worker / Schema / Excel / 선택 영역 정규식 수정**:
  - YAML 앵커 `&name` 뒤 플로우 컬렉션·따옴표 문자열 손상, `countFlowBalance`의 URL 콜론 오인, 따옴표 리터럴 `"<<"` 키 오병합, `"... foo"` 왕복 소실을 수정했습니다.
  - TOML 점 키 중복·스칼라/테이블 충돌 검사와 8자리 `\UXXXXXXXX` 따옴표 키 지원, XML `xml:space="preserve"` 내부 `xml:space="default"` 복원 및 비정상 `<!foo>` / DOCTYPE 주석 `--` 차단을 적용했습니다.
  - KV 큰따옴표 Windows 경로(`\f` 포함 `C:\Users\qa\file.txt`)와 `\n`/`\\new` 혼재 손상, 후행 `\`로 인한 다음 키 삭제, 리터럴 `export = true` 키, 인라인 주석 포함 빈 값 초기화, TOML 삼중 따옴표 내 `]` 조기 종료, 작은따옴표 리터럴 `\uXXXX` 오디코딩을 수정했습니다.
  - Godot `isJumpIdArray`의 중첩 대화 노드 은닉, 종료된 JSON Worker 지연 오류로 인한 새 Worker 종료, `JsonTreeView` >64 KB CSV 샘플링 누락, `+` 접두 대정수 반올림, JSONC 후행 쉼표 열 번호 이동, JSONL Schema 잘못된 줄 인덱스 이동을 수정했습니다.
  - `translateExcelSharedFormula`의 CJK/ASCII 3D 시트 참조 및 Unicode 정의 이름, `encodeOoxmlXstring`의 인접 `_x000D_x000A_` 왕복 손상, 선택 영역 정규식 우측 경계 단언(`$`/`\b`/전방 탐색), `EntryModal` 명시적 템플릿 포맷 이스케이프 및 점 포함 파일명(`Release 0.14`) 보존, `.env.<custom>` 확장자 일관성을 수정했습니다.
- **Rust 백엔드 디코딩·단일 인스턴스 콜드 스타트·동시 저장 및 CI 수정**:
  - `decode_text_bytes` 64 KB 샘플 시작점을 첫 비-ASCII 바이트 기준으로 고정해 64 KB 초과 ASCII 접두사를 가진 Shift-JIS / EUC-KR / 손실 UTF-8 파일이 GB18030으로 깨지던 문제를 수정하고, `LineMatcher`의 대소문자 확장 Unicode(`İ`/`ẞ`) 검색 스니펫 오차를 바로잡았습니다.
  - Rust `PendingOpenTargets`를 단일 `Mutex`로 통합해 콜드 스타트 TOCTOU 경쟁을 제거하고, 프런트엔드 시작 대상 병합, `safetyConfirm` 저장 직렬화, `handleJsonAction` 다른 탭 덮어쓰기 방지, `.xlsx` 시트 전환 시 검색 인덱스 초기화 및 `release.yml` CHANGELOG 검증식을 보강했습니다.

### 🎨 사용성 개선 및 최적화
- **레이어 가림·단축키 충돌·좁은 화면 레이아웃 개선**: `.json-code-toolbar`를 `z-index: 10`과 자동 줄바꿈으로 조정해 `Ctrl+F` 찾기 막대와 상단 문서 메뉴 가림 및 버튼 잘림을 해소했고, `Ctrl+/`·`Ctrl+P`·`Ctrl+Shift+P`를 캡처 단계에서 처리해 CodeMirror 포커스 중 줄이 몰래 주석 처리되는 문제를 없앴습니다.
- **상태 표시줄·상단 바·샌드박스 배너·그룹 차트 개선**: 좁은 화면에서 상태 표시줄 다중 줄바꿈/잘림, 상단 파일명 소실, 샌드박스 배너 말줄임 누락 및 탭 하단 글자 잘림을 수정했으며, CSV 그룹 원형 차트에 비양수 그룹 제외 안내를 추가하고 막대 차트 비율을 SVG 내보내기와 일치시켰습니다.

## v0.14.3 (2026-12-22)

### 🐛 버그 수정
- **초대용량 Markdown 분할 미리보기 내보내기·각주 및 경계 오류 전면 수정**:
  - 대용량 Markdown(`80 KB` 또는 `1,200줄` 이상)에서 HTML 내보내기, 리치 텍스트 복사, PDF 인쇄 시 화면 밖 청크가 잘리던 문제를 수정했습니다(실행 전 전체 청크를 마운트하고 `.md-chunk-placeholder` 제거).
  - `collectDefinedMarkdownRefLabels` 고속 경로가 공백 없는 CommonMark 참조 정의(`[id]:https://...`)와 CRLF 줄바꿈을 놓치던 문제를 수정했습니다.
  - 청크 간 GFM 각주 전역 수집·통합 번호 매기기·하단 `<section class="footnotes">` 렌더링 및 역점프를 구현하고, 컨테이너 접두사 참조 정의 누출, 미닫힘 코드 펜스, HTML/주석/수식 직후 펜스 전환, HTML 주석 내 백틱으로 인한 수식 무효화, 이중 빈 줄 목록 분리, CRLF 검색, 높이 캐시 무효화, 분할 비교 스왑 상태 혼선, 비분할 동기 스크롤 `ResizeObserver` 대상 오류, 화면 밖 WikiLink 제목 이동을 수정했습니다.
- **YAML / TOML / XML / KV / JSON / Godot 파서 및 런타임 수정**:
  - YAML 여러 줄 플로우 컬렉션의 `#` 포함 따옴표 문자열, 루트/배열 항목 여러 줄 플로우와 앵커 `&a`·플로우 객체 별칭 `*ref`, `{1, 2}` / `[1]+[2]` 오류 차단을 수정했습니다.
  - TOML 1.0 `[[array]]` 하위 반복 서브 테이블(`[array.sub]`), 배열/인라인 테이블 내 삼중 따옴표 및 `#` 주석을 수정하고, XML 태그 간 공백·주석 포맷팅, `<!DOCTYPE>` 주석 내 따옴표, Unicode 태그/속성명, `<root/ >` 차단을 반영했습니다.
  - KV 큰따옴표 값 `\n`/`\t`/`\r`의 무변경 Enter 이중 이스케이프 손상, 단일 행 TOML `"""..."""`, Java `.properties` 이스케이프 구분자(`http\://`)를 수정했습니다. `diagnoseJsonSyntax`와 `detectJsonDialect` 판별을 통일하고 JSON Worker 타임아웃 시 다른 요청을 끊지 않고 재실행하도록 개선했습니다.
  - Godot BBCode 대괄호 프롬프트(`[Press [b]E[/b] to open]`), 다중 CSV 쓰기 캐시 만료·동시성 충돌, JSONPath `$..[?(@.msg =~ /\[/)]`, 딕셔너리형 `choices` 및 숫자형 `next_ids`를 수정했습니다.
- **CSV / Excel, 로컬 히스토리, 이미지 압축 및 탭 셸 수정**:
  - 손실 `.xlsx` 저장 확인 후 닫기/워크스페이스 전환/업데이트 설치 흐름이 중단되던 문제, 비동기 저장 중 시트 변경 롤백, 저장 후 용량/경고 미갱신, CSV 열 순서 변경 시 `.xlsx` 수식 초기화 누락, 필터 상태 2D 붙여넣기 `rawHeaders` 누락을 수정했습니다.
  - `translateExcelSharedFormula`에서 구조화 참조 `[@Q1]`와 시트 이름 `S1!A1`을 보호하고 전체 열/행 범위(`A:A`/`1:1`) 및 최대 1,048,576행 제한을 추가했습니다. CSV 그룹 차트의 `Infinity` 오버플로, 소수 막대 붕괴, 비대칭 영축 초과, 음수·양수 혼합 원형 차트 양수 누락, SVG 제어 문자 이스케이프, 빈 결과 내보내기 버튼 비활성화를 수정했습니다.
  - `imageCompress.ts`가 애니메이션 APNG/WebP와 초장문 스크롤 캡처(`> 16,383 px`)를 원본 유지하도록 개선하고, `localHistory.ts`의 전역 상한 정리와 경로 이동/삭제를 `by_created` 커서로 전환해 저장 시 메모리 급증을 해소했습니다. 고정+비고정 탭 비교 경계 드롭 분리 버그와 우클릭 비교 활성화 조건도 통일했습니다.
- **Rust 백엔드 보안·성능 및 단일 인스턴스 콜드 스타트 보강**:
  - Rust 바이너리/텍스트 내보내기 경로 검증(후행 디렉터리 구문, `..`, 심볼릭 링크/NTFS 정션, 디렉터리 덮어쓰기, 100 MB 텍스트 상한)을 강화하고 `decode_text_bytes`를 64 KB 접두사 샘플링 + `HashSet` + 단일 전체 디코딩으로 고속화했으며, 검색 스니펫 길이를 Rust(400자)와 `SearchModal`(600자)에서 제한했습니다.
  - Rust 단일 인스턴스 대기 큐(`drain_pending_open_targets`)를 추가해 콜드 스타트 다중 파일 열기 유실을 방지하고, `rename_workspace_entry` 존재 확인·재시도, `resolve_cli_targets` 선행 공백/`--`/`-` 파일 지원, 비동기 `reveal_in_explorer` 및 Windows 드라이브 루트 따옴표 수정, `watcher.rs` 캐시 상한·디렉터리 이동 무효화, 가상 샌드박스 가드를 추가했습니다.

### 🎨 사용성 개선 및 최적화
- **단축키 녹화 및 좁은 화면 Diff 헤더 개선**: `SettingsModal` 단축키 녹화기에서 핵심 편집 키(`Ctrl+C/V/X/A/Z/Y/D`, `Alt+Z`, `F2` 등)를 보호하고 IME·`Ctrl+Backspace` 가드 및 인라인 충돌 안내를 추가했으며, `SplitCompareView` 4종 Diff 헤더에 가로 스크롤 액션 스트립과 고정 전환/닫기 버튼을 적용했습니다.
- **4개 국어 현지화·템플릿 이스케이프 및 릴리스 CI 보강**: `ErrorBoundary`, 하위 YAML/JSON/Excel 오류, 내장 Markdown/CSV 템플릿 본문(다국어 표 `ko` 열 포함)에 4개 국어 번역을 완비하고 새 파일 대화상자 레이블 수정, 형식별 `{{title}}` 이스케이프, 사용자 템플릿 128 KB 상한 안내, `.env.<custom>` 지원, 영문 홈 Bento 카드 동기화, `changelog.ts` 분류 개선 및 `release.yml` 버전 일치 검증을 추가했습니다.

---

## v0.14.2 (2026-12-21)

### 🎨 사용성 개선 및 최적화
- **초대용량 Markdown 윈도우 분할 미리보기 및 가상 목차 스크롤**:
  - CommonMark 안전 분할 엔진(`markdownChunks.ts`)을 도입해 `80 KB` 또는 `1,200줄`을 초과하는 Markdown을 안전한 최상위 경계로 자동 분할하고, 현재 뷰포트와 인접 구간(약 5~8개 청크)만 마운트합니다. 화면 밖 구간은 실측/추정 높이 플레이스홀더와 `ResizeObserver` 상단 스크롤 보정으로 유지해 4만 줄(2.3 MB / 코드 블록 1,679개) 규모 보고서도 구문 강조를 유지한 채 멈춤 없이 즉시 열 수 있습니다.
  - 문단 내 수식 패턴이 없는 청크는 `remark-math` / `rehype-katex`를 자동 생략하며, 전역 제목 슬러그, 청크 간 참조 링크(`[text][ref]`), `#anchor` 이동 및 미리보기 `Ctrl+F` 전체 문서 검색·점프(분할 비교 포함)가 그대로 동작합니다.
  - 우측 목차 패널이 닫혀 있을 때는 제목 버튼을 마운트하지 않으며, 제목이 `120`개를 넘으면 고정 행 높이 가상 스크롤로 자동 전환되어 수천 개 목차도 부드럽게 탐색할 수 있습니다.

### 🐛 버그 수정
- **대용량 문서 DOM 조회, 스크롤 리플로우 및 상태 표시줄 할당 폭주 해소**:
  - `MarkdownEditor`의 활성 제목 추적에서 프레임마다 모든 제목에 `container.querySelector`를 반복하던 `O(H × DOM)` 병목을 제거하고(분할 모드 `O(log C + log H)` 이진 탐색, 일반 모드 단일 순회 `Map` 캐시), 분할 동기화 스크롤의 `[data-source-line]` 앵커도 캐시했습니다.
  - `activeMdTable` 조건 오류로 일반 커서 이동마다 전체 문서를 표 스캔하던 문제를 수정하고, 로컬 편집 시 불필요한 `view.state.doc.toString()` 호출을 건너뛰며 `<CodeBlockCard>` 텍스트 추출을 복사 클릭 시점으로 지연했습니다.
  - `StatusBar`의 줄 수·읽기 시간·줄바꿈/JSON 판별을 정규식 없는 단일 순회 + `useMemo` 캐시로 개선하고 `extractFrontmatter`, `preprocessWikiLinks`, `collectDefinedMarkdownRefLabels`에 고속 경로를 추가했습니다.

---

## v0.14.1 (2026-12-20)

### 🐛 버그 수정
- **KV 인라인 편집 및 설정 파서 전면 수정**:
  - KV 설정 검사기에서 행 클릭 이동이 값 더블클릭 인라인 편집을 가로막던 P0 버그를 수정하고(줄 번호/키 클릭 시 편집 줄 이동, 값 더블클릭·연필 버튼으로 인라인 편집), 파일·모드·디코드 전환 시 잔여 상태를 정리했습니다.
  - TOML `[[array.of.tables]]` 및 여러 줄 값, `=` 포함 따옴표 키, Windows 경로 역슬래시 중복 이스케이프 방지, 큰따옴표 `\uXXXX` 재인코딩, 비따옴표 `#` 자동 감싸기, 설정 Diff의 Unicode 디코드 연동을 수정했습니다.
- **YAML / TOML / XML 검증·포맷·구문 강조 보강**:
  - YAML 검증의 JSON 직렬화를 무손실 방식(BigInt 정밀도 보존)으로 전환하고 탭 들여쓰기, 미닫힘 따옴표, 괄호 불일치, 다중 문서 `---` 전체 검증을 추가했습니다.
  - XML 포맷/압축을 트리 기반으로 재구성해 `xml:space="preserve"`, 혼합 콘텐츠, 인라인 태그 사이 공백, 리프 공백, CDATA를 보존하고 비따옴표·중복 속성, 주석 내 `--`, 루트 외부 CDATA 검증을 강화했습니다.
  - TOML 검증에서 `\"` 이스케이프와 4/5연속 따옴표 종료, 정규화 키/테이블 중복, 인라인 테이블 중복을 검출하며 YAML/TOML/XML CodeMirror 6 토크나이저를 개선했습니다.
- **분할 비교 Diff 레이아웃 및 병합 수정**:
  - `.text-diff-table`에 `<colgroup>`을 추가해 줄 번호 열이 25% 너비로 팽창하는 레이아웃 깨짐을 해결하고, 좁은 비교 헤더에서도 바꾸기·종료 버튼이 잘리지 않도록 개선했습니다.
  - 「설정 Diff」 오탐 대상(`.xml`/`.log`/`.sql`/`.yaml`)을 제외하고, JSON 구조 병합의 끝 쉼표 JSONC 지원 및 배열 인덱스 역순 병합 안내, 텍스트 Diff 병합의 CRLF 상속·후행 빈 줄 보존을 수정했습니다.
- **CSV SVG 차트, Excel 공유 수식 및 시트 간 비교 수정**:
  - 막대 차트의 음수/양수 양방향 기준축 지원과 원형 차트의 양수 전용 안내를 추가하고, CJK 시각 너비 기준 라벨 축약·도넛 중앙 글꼴 자동 축소·단일 조각 호버를 보완했습니다.
  - `.xlsx`의 OOXML 공유 수식(`<f t="shared" si="..."/>`) 전개, 셀 편집 및 행/열 변경 시 수식 캐시 정리, 시트 복제 시 수식 보존, 파일 감시 재로딩 시 수식 비교 및 손실 경고 동기화를 구현했습니다.
  - 시트 간 비교 모달에서 쉼표 구분자를 강제 지정하고 시트 변경 시 선택 동기화, 500행 초과 안내 배너, 파일/시트 전환 시 자동 닫기를 추가했습니다.
- **앱 셸, 비동기 이미지 붙여넣기, 템플릿 및 모달 포커스 수정**:
  - Markdown 비동기 이미지 압축·붙여넣기·드롭 중 탭/워크스페이스 전환 시 다른 탭 오삽입과 고아 이미지 저장을 차단했습니다.
  - 새 파일 모달에서 사용자 템플릿 저장 후 선택 유지, 확장자 상속, 점 포함 파일명(`app.prod`) 확장자 보완, 템플릿 이름 입력 시 로컬 `Esc` 취소, 초기 내용 쓰기 실패 시 트리 재스캔을 수정했습니다.
  - `<Modal>`에서 열기 전 포커스를 동기 캡처해 `autoFocus` 입력창이 있어도 닫을 때 원래 요소로 포커스를 복원하고, 단축키 녹화 중 `Tab` 포커스 트랩 해제, 명령 팔레트/빠른 전환의 다이얼로그 단위 `↑↓` 이동, `file.toggleCompare`와 `Ctrl+\` 동작 통일, 줄바꿈/공백 토글 동기화, 업데이트 확인 시 설정 창 표시, `Ctrl+,`의 `Comma` 코드 호환 및 워크스페이스 전환 시 모달 정리를 완료했습니다.
- **Rust 백엔드 및 다국어 변경 기록 아이콘 보강**:
  - 남은 파일 I/O 커맨드를 `spawn_blocking` 비동기로 전환하고 붙여넣기 이미지 원자적 쓰기, 드롭 대상 워크스페이스의 `\\?\` 접두어 제거, 확장자 오류 메시지 갱신, 가상 워크스페이스 DOS 예약명 공백 검사 및 `changelog.ts`의 일본어·한국어 섹션 분류를 추가했습니다.

### 🎨 사용성 개선 및 최적화
- **4개 언어 온라인 매뉴얼 및 아키텍처 문서 전면 동기화**: 한국어·중국어·영어·일본어 형식/사용 가이드와 `docs/architecture.md`를 21개 확장자 및 `v0.14.x` 전체 기능에 맞춰 최신화했습니다.

---

## v0.14.0 (2026-12-20)

### ✨ 새 기능
- **통합 명령 팔레트 (`Ctrl+Shift+P`)**:
  - 워크스페이스, 보기, Markdown, JSON, 표, 텍스트, 테마/언어 등 모든 기능을 퍼지 검색·영어 키워드·병음 초성으로 즉시 실행할 수 있으며 최근 사용한 명령을 상단에 우선 표시합니다.
- **`.yaml` / `.yml` / `.toml` / `.xml` 네이티브 지원**:
  - Rust 허용 목록, 파일 열기 대화상자 및 사이드바 확장 필터를 **21개 확장자**로 확장하고 무의존성 CodeMirror 6 구문 강조(YAML / TOML / XML)를 내장했습니다.
  - 텍스트 도구 모음에 형식별 컨텍스트 도구를 추가했습니다: YAML 구문 검사 및 포맷 JSON 복사, TOML 구문 검사 및 KV 검사기 지원, XML 태그 구조 검사·포맷·압축.
- **KV 설정 검사기 인라인 편집 및 「설정 Diff」 모드**:
  - `.properties` / `.ini` / `.env` / `.conf` / `.toml` 분석 보기에서 값을 더블 클릭하거나 편집 버튼으로 바로 수정할 수 있으며 주석·빈 줄·따옴표·줄바꿈 및 Java `\uXXXX` 이스케이프를 그대로 보존합니다.
  - 나란히 비교(`SplitCompareView`)에 **「설정 Diff」** 모드를 추가해 `[section]`과 키 단위로 추가/삭제/변경 항목을 구조 비교할 수 있습니다.
- **분할 비교 경량 단방향 병합 (텍스트 Diff & JSON 구조 Diff)**:
  - 텍스트 Diff의 각 차이 블록에 **「왼쪽 적용 →」 / 「← 오른쪽 적용」** 버튼을, JSON 구조 Diff 각 행에 필드별 병합 버튼을 추가해 들여쓰기·줄바꿈·정수 정밀도를 유지하며 즉시 병합할 수 있습니다.
- **CSV 그룹 집계 순수 SVG 차트 + Excel 원본 수식 보기 및 시트 간 비교**:
  - 그룹 집계 창에 **표 / 막대 차트 / 원형 차트** 순수 SVG 전환, 클릭 필터링 연동 및 **「SVG 내보내기」**를 추가했습니다.
  - `.xlsx` 파싱 시 셀의 `<f>` 원본 수식을 추출해 상단 편집 바에 읽기 전용 `fx =...` 배지(클릭 복사)로 표시하며, 다중 시트 `.xlsx` 하단 바에 같은 통합 문서 내 두 시트를 비교하는 **「시트 비교」** 모달을 추가했습니다.
- **Markdown 붙여넣기 이미지 WebP 자동 압축 및 새 문서 템플릿**:
  - **환경설정 → 읽기 및 편집**에 **「붙여넣기 이미지 자동 WebP 압축」** 옵션을 추가했습니다(GIF/SVG 원본 유지).
  - 새 파일 만들기 창에 내장 템플릿(기술 설계서, 회의록, 주간 보고서, 앱 설정, 작업 표, 다국어 표, YAML/TOML/`.env`/XML, `{{title}}`/`{{date}}` 자동 치환)과 **「현재 문서를 템플릿으로 저장」** 및 사용자 지정 템플릿 삭제 기능을 추가했습니다.

### 🐛 버그 수정
- **CSS 캐스케이드 · 스크롤 · 레이아웃 수정**: `overlays.css` 로드 순서 재정렬 및 선택자 강화, KV 영역 스크롤 복구, 집중 모드 종료 버튼 우측 하단 이동, 좁은 창 CSV 필터 레이아웃 수정, 사이드바 필터 동적 높이 및 초기화 버튼을 보완했습니다.
- **드래그 · 비교 · 단축키 보강**: Pointer Capture 및 `pointerId` 검증, 고정/교환 비교 동기화, 예약 단축키 및 IME 입력 보호를 강화했습니다.
- **파서 보안 및 Rust 백엔드 고도화**: 전역 `ErrorBoundary`, JSON/YAML/Schema/코드 생성 깊이 제한 및 반복 탐색 전환, `.xlsx` 128 MB 압축 해제 상한·수식 덮어쓰기 확인·JSONC 주석 제거 확인, GB18030 오판 수정, 주요 파일 I/O `spawn_blocking` 비동기화, Windows 재시도 및 파일 속성 보존 원자적 쓰기를 적용했습니다.

---

## v0.13.16 (2026-12-18)

### 🎨 사용성 개선 및 최적화
- **사이드바 파일 유형 필터에 대분류 펼치기 · 세부 확장자 선택(3상태 체크 및 모두 선택) 추가**:
  - 왼쪽 사이드바 파일 필터를 「4개 대분류 펼치기 + 17개 세부 확장자」 트리로 업그레이드했습니다. 기본 상태에서는 **Markdown**, **JSON**, **텍스트 및 로그**, **표 및 Excel** 4개로 간결하게 표시되며, 대분류를 클릭하면 2열 그리드로 세부 확장자를 펼쳐 `.log`만 숨기거나 `.xlsx`만 남기는 정밀 필터링이 가능합니다.
  - 상위 체크박스의 3상태(전체 선택 / 부분 선택 `indeterminate` / 미선택)와 그룹별 개수 표시(`7/8`), 총 선택 카운트(`17/17개 선택됨`), 원클릭 「모두 선택」 복원 버튼을 추가했습니다.
  - `ALL_FILE_SUB_EXTENSIONS`와 Rust `workspace.rs` 허용 목록의 100% 일치를 검증하는 계약 테스트와 4개 국어 번역을 동기화했습니다.

---

## v0.13.15 (2026-12-18)

### 🎨 사용성 개선 및 최적화
- **2개 탭 드래그 분할 해제 · 캡슐 아이콘 클릭 해제 · `Ctrl+\` 단축키 추가**:
  - **탭이 2개뿐일 때도 드래그로 즉시 해제**: 병합 캡슐 안의 탭을 좌우 빈 공간이나 탭 바 아래쪽으로 끌어내면 캡슐이 점선으로 강조되고 「분할 해제」 배지가 표시되며, 놓는 즉시 탭 개수와 관계없이 분할 비교가 해제됩니다.
  - **캡슐 왼쪽 아이콘 원클릭 해제**: 병합 캡슐 왼쪽의 분할 아이콘을 클릭 가능한 버튼으로 업그레이드해 마우스를 올리면 해제 아이콘으로 바뀌며 한 번의 클릭으로 비교를 종료할 수 있습니다.
  - **`Ctrl+\` 전역 단축키**: 현재 탭과 인접 탭의 분할 비교를 단축키 한 번으로 켜거나 끌 수 있습니다(설정 예약 키, 앱 내 단축키 모달 및 4개 국어 온라인 단축키 센터 동기화).

---

## v0.13.14 (2026-12-18)

### 🎨 사용성 개선 및 최적화
- **상단 탭 드래그 순서 변경 및 드래그 분할 비교 병합 지원**:
  - `TabBar.tsx`의 드래그 구현을 HTML5 드래그에서 Pointer Events로 전면 전환하고, 마우스를 따라다니는 플로팅 고스트 캡슐·좌우 삽입선·넘침 자동 가로 스크롤·`Esc` 취소를 추가했습니다.
  - **드래그로 즉시 분할 비교**: 아무 탭이나 다른 탭 중앙에 놓거나(「분할 비교 병합」 배지 표시) 비활성 탭을 아래 편집 영역으로 끌어다 놓으면 두 탭을 자동으로 나란히 배치하고 즉시 분할 비교 모드로 전환합니다(고정/일반 탭 간 결합 지원). 비교 그룹 안에서 서로 겹치면 좌우 교환, 바깥으로 끌어내면 비교가 해제됩니다.

### 🐛 버그 수정
- **Windows 데스크톱 앱에서 상단 탭을 드래그해 이동할 수 없던 문제 수정**:
  - `TabBar.tsx`의 HTML5 `draggable` 의존성을 제거해 Tauri v2 Windows WebView2의 네이티브 파일 드롭(`dragDropEnabled: true`)이 페이지 내부 탭 드래그를 가로채던 문제를 해결했으며, `arrangeTabsForCompare`, 명시적 `before`/`after` 정렬 및 4개 국어 번역을 보강했습니다.

---

## v0.13.13 (2026-12-18)

### 🐛 버그 수정
- **JSON 소스 편집 화면에서 스크롤바가 보이지 않고 마우스 휠이 동작하지 않던 문제 수정**:
  - `JsonEditor.tsx`의 `<CodeMirror>`에 `json-cm-editor` 클래스를 추가하고 `editor-json.css`의 `.json-stage`(`display: flex; flex-direction: column;`) 및 `.cm-theme-*` 래퍼에 `height: 100%; min-height: 0; overflow: hidden;` 제약을 적용해 `.cm-scroller`가 문서 전체 높이로 늘어나 내부 스크롤이 발생하지 않던 문제를 해결했습니다. JSON 툴바·브레드크럼·진단 바·`.csv-filter-bar`에도 `flex-shrink: 0`을 추가했습니다.
  - `contracts.test.ts`에 모든 `<CodeMirror>` 마운트 지점이 `height: 100%` 및 `min-height: 0` CSS 규칙을 바인딩하도록 검증하는 계약 테스트를 추가했습니다.

---

## v0.13.12 (2026-12-15)

### 🎨 사용성 개선 및 최적화
- **모달 접근성 · 단축키 충돌 방지 · 로컬 기록 안정화**:
  - `Modal`에 최상위 모달 `Tab`/`Shift+Tab` 키보드 포커스 트랩과 닫힘 후 포커스 복원을 추가하고, `SettingsModal`에서 `Ctrl+S`/`Ctrl+P` 등 시스템 예약 단축키 및 인접 검색 단축키 중복 등록을 차단했습니다.
  - `localHistory`에 IndexedDB 연결 오류 시 자동 복구 및 메모리 폴백 LRU 상한(25개 파일)을 적용하고, 웹 샌드박스/데모의 파일명 검증을 Rust와 일치시켰으며 `workspace.css`의 중복 줌 버튼 스타일을 정리했습니다.
  - `docs/architecture.md`를 전체 시스템 아키텍처 문서로 전면 개편하고, 4개 국어 `README`와 매뉴얼의 구버전 링크·인코딩 수(7종)·단축키 수(43개)·언어 수(4개)를 최신화했습니다.

### 🐛 버그 수정
- **데이터 보호 · Rust 인코딩 · 다중 창 파일 감시**:
  - 외부 변경/삭제 배너에서 「내용 유지」를 누른 뒤 `Auto-Save`가 디스크의 새 내용을 덮어쓰거나 삭제된 파일을 다시 생성하던 치명적 문제를 수정해 명시적 수동 저장을 요구하도록 변경했습니다.
  - Rust `decode_text_bytes` 후보 채점에 `UTF-8`을 포함해 고립된 손상 바이트가 있는 UTF-8 파일이 GB18030 깨짐 문자로 영구 오인식되지 않도록 수정했으며, Unix 원자적 임시 파일을 `0o600`으로 생성하고 기존 권한을 유지해 `.env` 보안 권한을 보호했습니다.
  - Rust `watcher.rs`에서 OS 버퍼 오버플로(`need_rescan()`/`Err`)를 전체 재스캔 신호로 처리하고 `workspace-changed`를 창 단위 `emit_to`로 전환(프런트엔드 창 전용 리스너 연동)해 다중 창 `N×` 방송 폭주를 제거했습니다. 자체 저장 경로 정규화로 불필요한 재스캔 및 이미지 캐시 초기화도 차단했습니다.
- **앱 셸 · CRLF 정규식 검색 · 경로 동기화**:
  - CSV 표 보기에서 `Ctrl+H`/바꾸기를 실행할 때 편집 중인 셀을 확정하고 자동으로 소스 보기로 전환해 열 구분자 및 따옴표 손상을 방지했습니다.
  - `search.ts` 정규식 검색/바꾸기에 CRLF 정규화 뷰와 `O(log K)` 오프셋 매핑을 도입해 Windows `\r\n` 파일에서 `^\s*$`, `\s+$` 치환 시 줄바꿈 쌍이 찢어지지 않도록 수정했습니다.
  - 이름 변경/삭제 시 `recentFiles` 동기화, 워크스페이스 외부 단독 `.md` 파일 이미지 붙여넣기·미리보기 지원, 프로젝트 검색에서 파일 내 검색 전환 시 분석 모드 및 검색 옵션 초기화, `scrollToHeadingInArticle` 앵커 일치, 커스텀 검색 단축키 중복 실행 방지를 수정했습니다.
- **Markdown 파서 코어 · 건강 점검 · 내보내기**:
  - `MarkdownHealthModal`에서 대상 `.md` 파일이 300개를 초과하거나 읽기에 실패한 경우 고아 애셋 일괄 삭제를 비활성화하고, 일반 링크 `[보기](./img.png)`로 참조된 이미지도 보호 대상에 포함했습니다.
  - `markdownCore.ts`에 GFM 각주 정의(`[^1]:`) 4칸 컨테이너 지원, 목록/인용 지연 연속의 거짓 Setext 제목·들여쓰기 코드 판별, 여러 줄 인라인 코드 보호, HTML 블록/GFM 표/중첩 펜스 중단을 보강했습니다. Frontmatter 블록 스칼라 내 `- bullet`, 체크박스 이어쓰기, GFM 표 헤더 백틱·파이프 없는 본문 행, `pangu.ts` 여러 줄 링크 대상 보호를 수정했습니다.
  - `![[Note]]`의 깨진 `<img>` 오변환, `[[Doc|Alias\]]` 끝 백슬래시, `./`/`/` 상대 WikiLink, TOC 쌍 `$` 및 마크다운 기호 이스케이프, `exportDoc.ts` 다크 인쇄 리셋·빈 `id=""` 중복 제거, 리치 텍스트 Callout/Frontmatter 인라인 스타일, `MermaidBlock.tsx` `namespaceSvgIds` 선형화를 적용했습니다.
- **JSON / Schema / YAML / JSONPath / Godot**:
  - `position` 정보가 없는 최신 V8 구문 오류용 오프셋 스캐너와 1:1 열 너비 JSONC 주석 제거를 추가하고, 내용 감지 JSONL 구문 진단 및 줄 이동을 활성화했습니다.
  - JSON Schema 불리언 스키마(`true`/`false`, `$ref`·조합·자동완성 제외·4개 국어 메시지)를 지원하고 `extractDeclaredSchemaRef`를 스트리밍 주석 인식 스캐너로 개선했습니다.
  - `yamlToJson`의 탭 들여쓰기, 여러 줄 플로우 컬렉션, 앵커/별칭/병합 키(`&`/`*`/`<<:`), 여러 줄 일반 스칼라 및 경로에 `=`가 포함된 URL `queryStringToJson`을 수정했습니다. JSONPath `$..[...]`·`===`/`!==`, Worker 타임아웃 영구 비활성화 방지, `JsonTableView` BigInt 보존 및 빈 표 Undo, Godot `replies`·인라인 `{ zh, en }`·LF 보존, TypeScript 내장 예약 타입명 충돌 회피를 수정했습니다.
- **CSV / Excel (.xlsx) / 일반 텍스트 분석 · Diff**:
  - `excelWorkbook.ts`/`csv.ts`에 ECMA-376 `ST_Xstring`(`_x000D_`/`_x005F_`) 왕복 처리, 내장 `numFmtId` 재정의 감지, 불리언 `<v>true</v>`, 이모지 시트 이름 코드포인트 안전 절단을 구현하고, CSV 원본 줄바꿈 보존·AG Grid 열 드래그 재정렬 차단·공용 `stripGodotBbcodeToPlainText`(`Shift`/`E`/`[lb]`/`[rb]` 보존)을 적용했습니다.
  - 로그 심각도 분류에서 본문 키워드보다 구조화 레벨 필드를 우선하고, `.properties`/`.env` 백슬래시 연속 행·`export `·콜론/등호 구분을 개선했습니다. 텍스트 Diff를 예산 제한 Myers `O((M+N)D)` 알고리즘으로 업그레이드하고 Rainbow CSV 상태를 CM6 `StateField`로 승격하며 `csvHasHeader`를 연동했습니다.

---

## v0.13.11 (2026-12-15)

### 🎨 사용성 개선 및 최적화
- **다크 테마 인쇄/PDF 가독성 · 전체 에디터 팝오버 연동 · 삭제 재진입 잠금 강화**:
  - `@media print`에서 `[data-theme="dark"]` / `[data-theme="paper"]`의 모든 CSS 변수·코드 블록·Callout을 라이트 용지 값으로 재설정하고 `color-scheme: light`를 강제해, 다크 테마 인쇄/PDF 내보내기 시 제목·굵은 글씨·인라인 코드·KaTeX 수식·표 헤더가 흰 배경 위 옅은 회색으로 보이지 않던 문제를 해결했습니다.
  - 4개 에디터 내부 부유 메뉴(`PlainTextEditor` `.text-dropdown`, `CsvEditor` `.csv-context-menu`, `JsonEditor` `.json-tools-popover`, `MarkdownEditor` `.md-bubble-menu`)를 `folio:dismiss-popovers` 일괄 닫기와 캡처 단계 IME `Escape` 가드에 연결하고, `LocalHistoryModal`의 중복 버블 `Escape` 리스너를 제거했습니다.
  - 워크스페이스 삭제 확인 모달에 `busy` 상태와 동기 재진입 잠금을 추가해 더블클릭 시 중복 IPC 오류를 차단했으며, 2 MB 초과 무효 JSON에서 상태 바가 거짓 「JSON 형식 유효」를 표시하지 않도록 수정했습니다.

### 🐛 버그 수정
- **성능 최적화(2–8초급 $O(N^2)$ 메인 스레드 프리징 다수 해소)**:
  - `jsonSchema.ts` `indexJsonSourceLocations`를 $O(N)$ `buildLineStarts` + 이진 탐색으로 교체해(172–348 KB 검증/호버 **2–8초 → 100 ms 미만**) `uniqueItems`도 정규 해시 버킷으로 $O(N)$화했습니다.
  - `jsonTools.ts` `repairDirtyJson`의 반복 `pass2.trimEnd().slice(-1)`를 $O(1)$ `lastNonWs` 추적 + 청크 결합으로 교체해(249–499 KB 구문 진단 **2–7.8초 → 100 ms 미만**) `csvWorkbench.ts` `computeCsvTableDiff`도 키별 커서 `Map`으로 2만 행 중복 키 비교를 **2.13초 → 50 ms 미만**으로 단축했습니다.
  - `markdownKnowledge.ts` 여러 줄 `<img>` 미리보기의 숨은 $O(n^2)$ 저하, `<img bad` 뒤 정상 이미지 누락, 인용/목록-인용 내 여러 줄 `<img>` 누락을 첫 비인용 `>` 즉시 종료로 해결했습니다.
- **Rust 보안 · 경로 일관성 · 검색 스니펫 · 빠른 열기**:
  - `create_workspace_entry_in_workspace`, `ensure_workspace_image_dir`, `resolve_writable_workspace_file`에 `reject_symlink_or_parent_traversal`과 끝 디렉터리 문법(`/`·`\`·`/.`·`\.`) 차단을 일괄 적용하고, `decode_base64` 패딩 검증을 엄격화했습니다.
  - `paths.ts` 9개 함수 전체에 `isUncPosixPrefix`를 적용해 POSIX `///...`와 UNC `//...` 및 `\\?\UNC\\...`를 일관 처리하고, `buildCenteredSnippet` 이모지 서로게이트 쌍 보호, `quickOpen.ts` `'İ'` 뒤 병음 하이라이트 보정, 가상 워크스페이스 끝 디렉터리 문법 거부를 적용했습니다.
- **외부 Markdown 진단 안전 · Godot · YAML · GDScript**:
  - `MarkdownHealthModal`이 활성 워크스페이스 밖 단독 `.md` 파일을 엉뚱한 `workspaceTree`와 대조해 거짓 깨진 링크와 사용 중 이미지의 고아 삭제 버튼을 띄우던 문제를 수정했습니다(대상 폴더 직접 스캔, 스캔 실패 시 고아 삭제 비활성화).
  - `v0.13.10` Godot 회귀(`next`+`commands` 점프 노드 및 `stages` 첨부 대화 노드의 구조 컨테이너 오분류)를 수정하고 `characters[]`/`meta` 비대화 객체의 `startNodeId` 가로채기를 차단했으며, `yamlToJson`의 `--- # comment`·`%YAML 1.2`·`...` 문서 종료와 `generateGdscriptFromJson`의 잘못된 `var _:` 식별자를 수정했습니다.
- **일반 텍스트 행 단위 북마크 재매핑 · Markdown CommonMark**:
  - `PlainTextEditor`에 행 단위 LCS 북마크 재매핑(`remapBookmarkedLines`)을 도입해 줄 수가 바뀌는 외부 바꾸기/삭제 시 미변경 행 북마크 소실·유령화·오이동을 해결했습니다(`Ctrl+Z`/`Ctrl+Y` 완전 지원).
  - `v0.13.10` Markdown 회귀(`- > text\n===` 거짓 Setext 제목, 인용 중첩 목록 펜스 종료 시 `bqStates` 소실)를 수정하고, 비-중단 `Para\n2. ```js`·`> para\n<span>`·빈 목록+빈 줄 뒤 4공백 코드, 여러 줄 인라인 HTML 태그의 판구/WikiLink 보호, 작업 이어쓰기/빈 줄 분할/탭 체크박스, 인라인 코드·수식 좌→우 우선순위 및 여러 줄 수식, 제목 HTML 엔티티 디코딩, §6.3 중첩 링크와 §4.7 여러 줄 참조 정의 제목을 수정했습니다.

---

## v0.13.10 (2026-12-15)

### 🎨 사용성 개선 및 최적화
- **팝오버 일괄 정리 · IME 조합 가드 · 인쇄/PDF 스타일시트 정비**:
  - 전역 단축키(`Ctrl+F`/`Ctrl+H`/`Ctrl+P`/탭 전환/선 모드 등) 및 컨텍스트 메뉴 열기 시 `folio:dismiss-popovers` 신호로 문서 메뉴·사이드바 필터·상태 바 팝오버를 일괄 닫아 찾기 바와 겹치는 현상을 제거하고, 메인 메뉴·문서 메뉴·사이드바 캡처 단계 `Escape` 리스너에 IME 조합 가드를 추가했습니다.
  - `base.css` `@media print`에서 구형 클래스를 교체해 `.canvas-frame` 레이아웃을 초기화하고 `.md-mermaid-toggle`·`.large-file-banner`·`.zen-exit-pill`·`.mermaid-lightbox-backdrop` 및 부유 메뉴를 숨겨 깔끔한 인쇄/PDF 출력을 보장합니다.

### 🐛 버그 수정
- **Rust 워크스페이스 보안 및 가상 샌드박스 보강**:
  - `reject_symlink_or_parent_traversal` 폴백 루프에 `entered_root` 추적을 추가해 별칭이나 Windows `\\.\` 장치 경로를 통해 워크스페이스 내부 상위 지향 심볼릭 링크/정션(`up_link -> root/..`)으로 우회하는 경로를 전면 차단했습니다.
  - `resolve_writable_workspace_file`에서 끝 슬래시 경로를 거부하고 `reject_symlink_or_parent_traversal` 및 최종 대상 `symlink_metadata` 재검증을 추가해 텍스트/바이너리 저장 시 `root/link.md/` 우회 덮어쓰기를 차단했습니다.
  - `sandboxWriteFile` / `demoWriteFile`에 허용 확장자 검증(`.xlsx` 및 미지원 확장자 차단)을 추가하고, `normalizePathKey`(선두 UNC `//` 보존) 및 가상 워크스페이스에서 중복 내부 구분자를 통합해 중복 항목 생성을 방지했습니다.
- **Godot 대화 그래프 · YAML · JSON Schema**:
  - `godotLocalization.ts`의 구조 컨테이너 판별을 메모이제이션 재귀 `containsNestedDialogueNodes`로 재구성해 `v0.13.9` 회귀였던 다중 중첩(`chapters[].scenes[].dialogue[]`), 커스텀 키(`quests[].steps[]`), 메타데이터 포함 챕터 래퍼의 노드 누락을 해결하고 Pass 1 `entryNode` 인식을 추가했습니다.
  - `stripYamlInlineComment`에 플로우 괄호 깊이를 추적하고 `findYamlKeyColon`의 `[`/`{` 깊이 증가를 토큰 시작으로 한정해 블록 일반 스칼라의 `,`/`}` 뒤 따옴표 주석 오류와 단어 내 `[`/`{` 키 절단을 해결했으며, YAML `|+`/`>+` EOF 줄바꿈 오차 및 `\r\n` 문자열 JSON 이스케이프 왕복을 수정했습니다.
  - `jsonSchema.ts` 전방 키 스캔에 `JSON.parse` 디코딩을 적용해 커서 뒤 이스케이프 키의 중복 자동완성을 제거했습니다.
- **Excel (.xlsx) 다중 섹션 규칙 · 일반 텍스트 북마크 · CSV 제자리 필터**:
  - `excelWorkbook.ts`의 `parseExcelTemporalRule`을 ECMA-376 §18.8.31 통합 다중 섹션 모델로 재작성해 `[>0]yyyy-mm-dd;[<=0]"N/A"`, `[<0]"ERR";[>0]yyyy-mm-dd;"ZERO"`, `yyyy-mm-dd;;""`, `[>0]yyyy-mm-dd;0` 등에서 `0`/음수가 `1899-12-30`으로 변질되던 문제를 해결했습니다.
  - `PlainTextEditor`의 여러 줄 「모두 바꾸기」 및 다중 행 선택 대소문자 변환(및 `Ctrl+Z`/`Ctrl+Y`)에서 2..N행 북마크를 보존하고, 혼합 LF/CRLF 문서의 무변경 행 작업이 북마크를 지우고 빈 Undo를 쌓던 문제를 수정했습니다.
  - `CsvEditor`에 그룹 통계 필터 정규 서명 추적(`exactFilterSignaturesRef`)을 도입해 필터를 비우지 않고 제자리 수정해도 `.trim()`과 `caseSensitive: true`가 즉시 해제되도록 개선했습니다.
- **Markdown CommonMark · `remark-math` v6 정합성 · 선형 성능 · HTML 내보내기**:
  - `exportDoc.ts`(미닫힘 `<h1..h6>` `noMoreClose` 캐시), 목록 기호 제거 루프, 괄호 링크 제목(`[^()\\\r\n]`), `stripCommonMarkEmphasis`(CommonMark §6.2 `openersBottom`) 4곳의 $O(n^2)$ 병목을 완전 선형화했습니다.
  - `remark-math` v6 호환 선형 수식 스캐너를 도입해 `\$$...$` 뒤 `$$` 회귀, 앞뒤 공백 단일 `$` 수식(`$ a [[Note]] b $`), `$$ meta`/`$$$` 디스플레이 수식(`$$x$$\n===`는 Setext H1 유지)을 수정하고, 인용 내 중첩 목록 `innerMinIndent` 및 인용 내 4공백 코드 블록 스킵, CommonMark §5.2 단락 중단 규칙, 인용 내 다단계 중첩 줄바꿈 작업, `a | b\n- | -` 비표 판별, 판구 공백 비-HTTP 자동 링크/`www.`/2단계 괄호 URL 보호, 제목 수식 우선 보호·단일 `~text~`·TOC 끝 `\` 이스케이프, Type-6/7 HTML 블록의 여러 줄 `<img>` 및 주석/`<script>` 제외, 참조 정의 언이스케이프·빈 `[a](<>)`·링크 내 주석 이미지 필터링을 모두 수정했습니다.

---

## v0.13.9 (2026-12-15)

### 🎨 사용성 개선 및 최적화
- **선(Zen) 모드 검색 바 배치 · 사이드바 필터 팝오버 · 4개 국어 변경 기록 제목 정렬**:
  - 선 모드(`F11`)에서 `.find-bar`를 `top: 54px`로 배치해 우측 상단 종료 알약 버튼과의 겹침 및 오클릭을 제거하고, 사이드바 `.filter-popover`를 섹션 바 바로 아래에 반응형 너비로 고정해 즐겨찾기 펼침 시 위치 어긋남과 최소 너비 `200px`에서의 체크박스 잘림을 해결했습니다.
  - Mermaid 전체 화면 라이트박스의 `z-index`를 `120` → `80`으로 낮춰 미저장 확인 모달(`84`), 토스트(`85`), 드롭 오버레이(`90`)가 항상 위에 표시되도록 정리했습니다. `ContextMenu` / `TabContextMenu`의 `Escape` 처리를 캡처 단계로 전환하고, `WhatsNewModal`의 모든 `CHANGELOG.md` 소제목을 4개 국어로 번역했습니다(1,088키 완전 일치).

### 🐛 버그 수정
- **P0 Markdown 성능 및 표 데이터 보호 수정**:
  - `markdownKnowledge.ts` 및 `exportDoc.ts`의 HTML `<img>` 정규식에 존재하던 3차 $O(n^3)$ ReDoS를 선형 $O(n)$ 따옴표 인식 HTML 태그 스캐너로 교체해 `<img alt="a > b" src="./real.png">` 고아 첨부 오탐과 `\<img` 오추출을 함께 해결했습니다.
  - `markdownTable.ts`의 `splitMdTableRow` 및 `findMarkdownTableAtOffset`에서 셀 경계를 넘나드는 백틱 추적을 제거(GFM §4.10 준수)해 `| left \` | right \` |` 같은 행의 포맷팅/편집 시 열 병합 및 데이터 손상을 차단했습니다.
- **Rust 보안 · 경로 정규화 · 검색 · 샌드박스**:
  - Windows NTFS 디렉터리 정션(`mklink /J`)을 스캔·검색·애셋 목록 3개 워커 모두에서 제외해 실제 디렉터리 숨김을 차단하고, `rename`/`delete`에서 루트 하위 모든 상위 심볼릭 링크와 `..` 경로 우회를 차단했으며, `watcher.rs`의 연속 무시 이벤트로 인한 보류 알림 기아 현상을 수정했습니다.
  - `paths.ts`에서 `/` 구분 워크스페이스 루트 사용 시 `\\?\D:\...`·`\\?\UNC\...`가 잘못된 `//?/...`로 망가지던 회귀를 수정하고, `search.ts` 비-`wholeWord` 제로 길이 정규식의 UTF-16 서로게이트 쌍(이모지) 분단 및 샌드박스/데모 워크스페이스의 중첩 폴더 유령화·충돌·루트 삭제 취약점을 수정했습니다.
- **파일 감시 상태 머신 · 워크스페이스 상호작용**:
  - `useWorkspaceWatcher.ts`의 `savedContent` / `savedXlsxWorkbook` 덮어쓰기를 전용 `diskDivergedFromClean` 플래그로 대체해 텍스트·`.xlsx` 양쪽에서 `V2 -> V3 -> V2`, `V2 -> 삭제 -> V2` 시 배너 소실 및 자동 저장 덮어쓰기와 `V1` 복구 시 거짓 충돌 회귀를 완전히 해결했습니다.
  - 열린 `.xlsx` 탭을 비-`.xlsx` 확장자로 이름 변경 시 영구 dirty 고착, 비-Markdown 분할 비교/Diff 모드의 허위 `1 / N` 검색 카운트, `openProjectSearchModal`의 `.csv-search-hit` 잔류, 탭 전환 단축키 시 메뉴 잔류를 수정했습니다.
- **YAML / Godot 로컬라이제이션 / JSON Schema**:
  - `yamlToJson`의 UTF-8 BOM 미제거로 인한 2행 이후 전체 소실과 따옴표 없는 일반 스칼라 단어 내 `'`/`"`(`don't_delete: true`, `note: Don't stop # comment`, `items: [don't, stop]`)로 인한 매핑 절단 및 주석/플로우 배열 손상을 수정했습니다.
  - Godot 대화 그래프 리프 노드 내 커스텀 배열(`events` 등)의 고아 노드 등록 및 타 챕터 ID 가로채기, 딕셔너리 모드 `isNodeDict` 분모 계산, 중첩 `entry`의 루트 `start_node` 덮어쓰기, `jsonSchema.ts` 주 루프의 미닫힘 문자열 줄바꿈 종료 누락을 수정했습니다.
- **Excel (.xlsx) / CSV 필터 / 일반 텍스트 북마크 및 도구**:
  - `excelWorkbook.ts`에서 조건부 0/음수 날짜 숨김 서식(`[=0]"";yyyy-mm-dd`, `[<=0]"N/A";yyyy/mm/dd`, `[>0]yyyy-mm-dd;""`)의 조건 가드를 보존·평가해 `0`/음수가 `1899-12-30`으로 변질되던 회귀를 수정했습니다.
  - `plainTextBookmarks.ts`에 `@codemirror/commands` `invertedEffects` 및 `isolateHistory`를 등록해 전체 행 변환 후 `Ctrl+Z`/`Ctrl+Y` 실행 취소/다시 실행 시 북마크를 정확히 복원·재적용하고, `joinLinesWithSeparator`의 `\n`/`\r\n` 구분자 줄바꿈 보존 및 `CsvEditor` 트림 `filterValueGetter`의 GroupBy 정확 필터 열 한정(수동 공백 필터 복구)을 수정했습니다.
- **Markdown CommonMark · 판구 공백 · 내보내기 · Alert**:
  - `v0.13.8` 회귀 4건(`stripBlockquotePrefixes` `endCol` 이중 계산, `HTML_BLOCK_TYPE7_START_RE`의 `<a + b>` 제목 삼킴, `PANGU_BARE_URL_STOP`의 따옴표/강조/코드 삼킴, `isInlineCommentBlockInterrupt`의 `2. ...`/빈 `*` 중단)을 수정했습니다.
  - CommonMark §4.6 HTML 블록(`<pre>`/`<script>`/`<style>`/`<div>`) 및 인용·중첩 목록 디스플레이 수식(`> $$`, 4공백 `$$`) 보호를 모든 스캐너에 공통 적용하고, `maskInlineCodeAndMath` 단일 `$` vs `$$`, 동일 행 중첩 목록 펜스(`- - ```js`), `- > - l1` 인용 하위 목록 펜스, 목록 내 인용 줄바꿈 분할 작업 토글, `stripMarkdownHeadingInline` 제네릭(`Map<K, V>`)/수식/코드 참조 라벨, 이스케이프 `\$$...$$`·`\)`, 정의된 참조 링크 내 WikiLink 보호, 미닫힘 `<!--`·`~~` 선형화, HTML 내보내기 TOC의 Mermaid `<svg>` 유출 및 `> \[!NOTE]` Alert 오변환을 수정했습니다.

---

## v0.13.8 (2026-12-14)

### 🐛 버그 수정
- **긴급 안정성 핫픽스(P0 충돌 · 데이터 손실 · ReDoS) 및 CI 복구**:
  - Rust `strip_verbatim_prefix`가 한글·중국어 등 비-ASCII 최상위 경로(`\\?\D:\文档\notes.md` 등)에서 UTF-8 문자 경계 밖 슬라이스로 확정 패닉을 일으키던 문제를 안전한 바이트 슬라이스 비교로 수정했습니다.
  - `v0.13.7`에서 유입된 `CsvEditor` 회귀를 수정했습니다: AG Grid가 `onCellValueChanged` 직전에 `table.rows` 참조를 제자리 변경해 `isNoOp` 가드가 모든 CSV/TSV/XLSX 인라인 셀 편집을 조용히 버리던 문제를 행 얕은 복사·빈 셀 `null -> ""` 정규화·실제 패치 보호로 완전히 해결하고 제자리 변경 재현 테스트를 추가했습니다.
  - Markdown 링크 제목 정규식 4곳(`markdownCore.ts`, `markdownKnowledge.ts`, `pangu.ts`)의 부정 문자 클래스에 `\\` 제외를 추가해 연속 백슬래시 지수 Fibonacci ReDoS를 제거했습니다.
  - GitHub Actions `Test Folio` CI 오류 2건을 해결했습니다: `npm run docs:build` 전에 `npm --prefix docs-site ci`를 실행하고, `src-tauri/src/workspace.rs`의 `chunks_exact(4)`를 Rust 1.100.0 Clippy 호환 `as_chunks::<4>().0`으로 교체했습니다.
- **Rust 보안 · 경로 정규화 · 검색 · 샌드박스**:
  - `delete_workspace_entry` / `rename_workspace_entry`에서 끝 슬래시 및 `/.`를 정규화한 뒤 심볼릭 링크/정션을 검사해 우회를 차단하고, `copy_image_to_workspace_assets_in_workspace`에 `valid_entry_name` 검증을 추가했으며, `.gitignore` 문자 클래스 `--` 및 범위 뒤 `-`(` [a--b].md` 등)의 오범위 매칭을 수정했습니다.
  - 선택 영역 검색 `rangeTo` 경계 제로 길이 정규식의 오른쪽 단어 경계 검사와 `replaceSingleOccurrence`의 `rangeTo` 연동(`$1` 확장)을 추가하고, `\\?\UNC\server\share`·타 UNC 공유 간·`İ` 가변 길이 대소문자 경로 정규화 및 샌드박스 루트 이름 변경·일반 파일 하위 생성 차단을 보강했습니다.
- **파일 감시 상태 머신 · 업데이터 · UI 상호작용**:
  - 깨끗한 탭이 외부 삭제→「내용 유지」→다른 내용으로 재생성될 때 `isTabDirty`가 `false`로 돌아가 저장이 비활성화되고 다음 포커스 시 덮어써지던 회귀와, `dismissedExternalChange` 일치 시 오래된 수정/빨간 「삭제됨」 배너가 영구 고착되던 문제를 텍스트·`.xlsx` 양쪽 모두 수정했습니다.
  - `useUpdater`의 타임아웃/취소/언마운트 이후 지연 반환된 `Update` 핸들 누수 차단, `statusRef` 동기 갱신으로 `"checking"` 고착 방지, 설치 중 재진입 가드를 추가했습니다.
  - `Ctrl+B` 및 모달/찾기 단축키 실행 시 컨텍스트 메뉴 닫기, `.modal-backdrop`이 `.context-menu`·`.lightbox-backdrop` 위로 오도록 z-index 정리, 전역 단축키 IME 조합 가드, 바꾸기 입력창·분할 미리보기 선택 오읽기 방지, JSON 트리/표에서 바꾸기 시 코드 뷰 자동 전환, `.csv-search-hit` 잔류 제거, 탭/소스 전환·분할 비교 진입 전 미확정 CSV 편집 자동 커밋을 구현했습니다.
- **JSON / YAML / Schema / 코드 생성 / Godot 로컬라이제이션**:
  - Godot 대화 그래프의 `dialogue`/`lines` 컨테이너 인식, 챕터 래퍼 딕셔너리 제외, 리프 노드 내 `branches` 선택지의 고아 노드 오등록 차단을 수정했습니다.
  - Java 예약 타입명에 `"BigInteger"`를 추가하고 64비트 초과 과학적 표기 정수(`1e20` 등)를 Java `BigInteger` / SQL `NUMERIC`으로 승격했습니다. YAML 1.2 8진 문자열(`0o755`) 따옴표 보호 및 53비트 초과 8진수 BigInt 폴백, `jsonTable` `"__proto__"` 열 격리, `jsonSchema` 줄 끝 `\` 처리, `jsonPath` 불균형 괄호 검증을 수정했습니다.
- **CSV / Excel (.xlsx) / 일반 텍스트 / 분할 비교**:
  - `CsvEditor`에서 열 삭제나 구분자 변경 시 모든 열이 숨겨지는 상태를 차단(최소 1개 열 유지)하고, 첫 행 헤더 토글 시 AG Grid 선택 행을 해제했으며, 앞뒤 공백·공백 전용·NULL 셀이 그룹 통계 필터와 일치하도록 트림 `filterValueGetter`를 추가했습니다.
  - `classifyExcelTemporalFormat`의 조건부 0-날짜 숨김 서식(`[=0]"";yyyy-mm-dd` 등) 및 `\"yyyy-mm-dd\"` 이스케이프 따옴표 처리, `parseConfigValue`의 닫는 따옴표 직후 `;`/`#` 오절단 방지, `splitTextBySeparator`의 `\r\n` 구분자 정규화, 전체 행 변환 시 북마크 보존/정리 일관성, 분할 Diff 모드 검색 카운트 오표시를 수정했습니다.
- **Markdown CommonMark · 표 · 판구 공백 · 작업 목록**:
  - `stripMarkdownHeadingInline`의 자동 링크 보존·인라인 HTML 주석 및 빈 라벨 링크 `[](url)` 제거, 개요/WikiLink `#` 자동완성의 `definedRefLabels` 전달 및 단축 참조 제목 해석, GFM 표·HTML 블록 직후 `---`/`===`의 Setext 오추출 차단을 수정했습니다.
  - `updateFenceState`의 인용 중첩 목록·`> 100. > ```js`·4공백 중첩 펜스 수정, CommonMark §2.2 인용 탭 가상 공백 확장, §4.7 인용 단락 내 참조 정의 차단, `advanceIndentedCodeState` 및 넓은 중첩 목록 5건, 인라인 HTML 주석 6건의 결함을 해결했습니다.
  - 줄바꿈 분할 작업의 들여쓰기·인용 깊이·코드 블록 검증과 외부 목록 내 인용 작업 토글, 체크박스 내부 `Enter` 오분할, 판구 공백의 CJK URL(`PANGU_BARE_URL_STOP`) 및 짝수 백슬래시 수식(`\\$...$`), `preprocessWikiLinks`의 원시 HTML 속성/자동 링크 제외, 중첩 목록 표 지연 연속 오정렬, `> [!NOTE]**bold**`의 GitHub Alert 오변환을 수정했습니다.

---

## v0.13.7 (2026-12-14)

### 🎨 사용성 개선 및 최적화
- **선택 영역 검색 안전 가드 · 선(Zen) 모드 정리 · Mermaid 전체 화면 개선**:
  - 「선택 영역 내 찾기/바꾸기」가 외부 편집·실행 취소 또는 비소스 뷰(Markdown 미리보기, JSON 트리/표, CSV 표, 텍스트 분석, 비교 모드) 전환 시 자동 해제되도록 보강하고, 선택 검색 중 이전/다음 이동 시 화면 안으로 부드럽게 스크롤되도록 개선했습니다.
  - 선 모드(`F11`) 진입 및 사이드바 접기(`Ctrl+B`) 시 루트 메인/컨텍스트 메뉴를 자동 정리하고, 앱 내 파일/폴더 이름 변경 시 폴더 펼침 상태 유지 및 자가 저장 보호를 적용해 오탐 「파일 삭제됨」 배너를 제거했습니다.
  - Mermaid 전체 화면 라이트박스 내부에서 PNG 내보내기 오류를 직접 표시하고, 코드 비움·구문 오류·테마 변경 시 라이트박스와 오류 상태를 자동 초기화합니다. 로컬 기록에서는 줄바꿈(`CRLF / LF`)만 다른 스냅샷도 복원할 수 있으며, 새 버전 안내 모달의 기본 제목을 4개 국어로 번역했습니다.

### 🐛 버그 수정
- **Rust 백엔드 보안 · 경로 정규화 · 릴리스 도구**:
  - `delete_workspace_entry` / `rename_workspace_entry`에서 심볼릭 링크를 거부해 대상 원본 손상을 차단하고, `startup_file`은 `canonicalize()` 이후 확장자·심볼릭 링크를 검증하도록 수정했습니다. 텍스트/바이너리 내보내기에 `valid_entry_name` 검증을 추가해 Windows NTFS ADS(`evil.exe:x.txt`)와 예약 장치명(`NUL.txt`)을 차단했습니다.
  - `file://`(`localhost`/UNC 포함), 소문자 `\\?\unc\`, UNC, POSIX 루트, `..` 정규화를 경로 유틸리티 전반에 통합하고, `rewriteMovedPath`를 경로 세그먼트 단위로 재작성해 터키어 `İ` 등 가변 길이 대소문자 슬라이스 오류를 수정했습니다. Rust `.gitignore` 문자 클래스 내 `&&`/`~~`/`--` 집합 연산 오작동, `extract-release-notes.mjs` 펜스/BOM 파싱, CI `cargo clippy -D warnings`·`npm run docs:build` 연동, 선택 검색 오른쪽 경계(`rangeTo`) 및 9종의 코어 유틸리티 경계 오류를 수정했습니다.
- **파일 감시 경합 · 수명 주기 · 업데이터 안전성**:
  - `useWorkspaceWatcher`에 경로별 단조 증가 읽기 순번과 워크스페이스 확인을 추가해 OS 감시와 창 포커스 동시 읽기가 역순 도착할 때 최신 탭이 구버전(V1)으로 되돌아가는 경합을 차단했습니다. 삭제 무시 후 파일 재생성→재삭제 시 알림이 삼켜지던 문제, `.xlsx` 새로고침/전체 바꾸기/Godot 외부 쓰기 시 무시 상태 잔류, CSV 헤더 일치 시 셀 하이라이트 잔류, `installUpdate` 동시 재진입 잠금 누락을 수정했습니다.
- **JSON / YAML / Schema / 코드 생성 / Godot 로컬라이제이션**:
  - Godot 대화 그래프에서 `branches`/`items`를 포함한 챕터 래퍼가 가지치기되던 회귀와 선택지 `id`의 점프 오탐을 수정하고, 빈 CSV에서 `createIfMissing: false`를 준수하도록 보강했습니다. JSONL 행 경계 소스 맵, CRLF/`\"` 위치 Schema 자동완성, `properties`+`patternProperties` 병합 해결을 수정했습니다.
  - `JsonTableView` 내부 메타 키(`__rowId`/`__rowKey`/`__key`)를 사용자 필드와 완전 격리해 딕셔너리 모드의 사용자 `"__key"` 편집이 외부 키 이름을 바꾸는 문제를 해소했습니다. 64비트 초과 정수의 Java `BigInteger`/SQL `NUMERIC` 승격, Lombok 대소문자 접근자 충돌 해소, `.java` 내보내기 파일명 동기화, GDScript 예약어 보호, 13만+ 배열 TS 스택 오버플로, YAML 1.2 스칼라, JSONL `minifyEscape`/CRLF, Worker 10초 타임아웃 폴백을 수정했습니다.
- **CSV / Excel (.xlsx) / 일반 텍스트 / 분할 비교**:
  - CSV 열 삭제 시 AG Grid 재매핑보다 먼저 `exactFilterCols`가 비워지던 회귀, 동일 내용 열 교환 및 헤더 없는 빈 표 열 추가 시 무변경 감지 누락, 오버플로 2D 붙여넣기 중복 행 ID를 수정했습니다. Excel XML 따옴표 인식 속성 파싱·복합/소수초 시간 서식·`sanitizeWorksheetTitle` 반복 트림, CRLF 보존 분할·Java `.properties` `!` 주석 및 단어 내 아포스트로피, 여러 줄 따옴표 Rainbow CSV 헤더, JSON 손상 시 비교 모드 자동 복귀를 수정했습니다.
- **Markdown CommonMark · 표 · 판구 공백 · Mermaid · 내보내기**:
  - 다단계 중첩 목록 펜스, `> <!--` 종료 직후 펜스 시작, 목록 및 줄 중간 시작 다중 줄 HTML 주석, 넓은 목록 뒤 4공백 최상위 코드, `-     code`/빈 `-` 뒤 들여쓰기 코드, `===` Setext 뒤 코드, 참조 정의의 단락 중단 금지(§4.7)와 `<...>` 경로·다중 줄 연속을 전면 수정했습니다.
  - Markdown 표 0열 커서 1오프셋 오류(이전 행 끝 열 삭제), 표 직후 4공백 코드 흡수, 열 불일치 행의 정상 표 잠식, `| Col |\n---` 오인, 2단계 목록 표 건너뛰기를 수정했습니다. 인라인 코드 내 TOC 마커 오탐, `matrix[i][j]` 오절단, 빈 ATX `## ###`, 4공백 Setext 연속, HTML/이스케이프 제목 slug 일치, GFM 작업의 O(n) ReDoS 차단·3단계 인용 중첩·줄바꿈 분할 작업, `**bold**` 위 `Ctrl+I` 손상, `1)` 및 끝 공백 없는 빈 `- [ ]` Enter 동작을 수정했습니다.
  - 판구 공백의 CJK 문장부호 앞 URL 중단·`<...>` 불균형 괄호·미정의 전체 참조 검증, 이스케이프 `\[`/`\!`/`\[[` 무시, 서식 복사 시 Mermaid `<svg><foreignObject><p>` 보호, `loadMermaid` 실패 캐시 초기화, `classDiagram` `htmlLabels`, 비첫째 자식 `[!NOTE]` Alert 오변환 방지 및 비동기 이미지 붙여넣기 예외 처리를 추가했습니다.

---

## v0.13.6 (2026-12-14)

### 🎨 사용성 개선 및 최적화
- **에디터 상호작용 안정성 및 검색 이동 경험 개선**:
  - Markdown 분할 미리보기의 검색 하이라이트 스크롤을 안정화해 타이핑 중 뷰포트가 반복 점프하는 현상을 제거하고, 미리보기 모드에서 체크박스·버튼·링크 등 대화형 요소를 더블클릭할 때 분할 모드로 오전환되지 않도록 차단했습니다.
  - `Ctrl+F`, 검색 바 닫기, 전체 검색 미리보기 이동 시 바꾸기 행 상태를 확실히 초기화해 이전 바꾸기 상태가 순수 찾기나 Markdown 읽기 탭으로 새지 않도록 했습니다. 전체 검색에서 CSV 표 또는 Markdown 읽기 탭으로 이동 시 분할 비교 모드를 자동 해제하고 CSV 그리드 마운트까지 다중 프레임 대기로 안정적인 셀 포커스를 보장합니다.
  - 분할 비교 모드의 JSON 트리 동기화 스크롤(`.json-tree-scroll` 캡처)을 복구했으며, CSV 데이터 정제 모달의 「정제 및 열 변환」 탭에 독립적인 「현재 필터된 행에만 적용」 체크박스를 명시 제공해 탭 간 숨은 상태 누수를 제거했습니다.

### 🐛 버그 수정
- **Rust 백엔드 · 경로 보안 · 워크스페이스 코어**:
  - 프런트엔드와 Rust 백엔드의 파일 형식 판별을 「알려진 문서 확장자 우선 + 44개 `.env.*` 세그먼트 허용 목록」으로 통합해 `.env.bat`/`.env.exe`/`.env.ps1` 등 위장 실행 파일을 차단하고 `.env.json`/`.env.md`/`.env.csv`/`.env.xlsx`를 올바른 에디터로 연결했습니다.
  - 확장자만 입력한 새 파일명(`.md`/`.json`/`.csv`/`.txt`)에 확장자가 자동 보완되지 않던 문제, `save_workspace_image_in_workspace`가 Base64/20MB 검증 전에 빈 디렉터리를 생성하던 문제, Windows 탐색기 폴더 열기 경로 따옴표 누락, `.xlsx` 전환 시 상태 바 인코딩 메뉴 잔류로 `Escape`가 가로채이던 문제를 수정했습니다.
- **JSON · Java 코드 생성 · JSONL · Schema**:
  - Java POJO / Lombok / Record 생성 시 `Data`, `List`, `String`, `BigDecimal` 등 예약 타입·어노테이션 이름과 충돌하는 내부 클래스를 자동으로 `*Dto`로 회피해 `@Data`와 `java.util.List` 가림 현상을 방지했습니다.
  - `JsonTableView`에서 형 변환 결과가 기존 값과 동일한 편집(`true` → `"1"`, `100` → `"100.0"`) 시 원시 문자열이 셀에 남아 스타일·정렬을 깨뜨리던 문제와 `JsonTreeView` 노드 복제 시 편집 상태 잔류 및 IME 조합 `Enter` 조기 제출을 수정했습니다.
  - JSONL Schema 검증 오류가 모두 1행으로 표시되던 문제를 각 레코드의 정확한 행 번호·오프셋으로 매핑하도록 수정(구문 오류 행이 있을 때는 오탐 보류)하고, 주석과 끝 쉼표가 포함된 `.schema.jsonc` 로딩을 지원했습니다.
  - `repairDirtyJson`이 닫히지 않은 작은따옴표 문자열이나 `/*` 블록 주석을 파일 끝까지 삼키던 문제를 수정하고, 상태 바 `isValidJson`을 확장자 없는 JSONL 감지와 일치시켰습니다.
- **CSV / Excel 표 및 내보내기**:
  - AG Grid v36에서 CSV 열 고정 해제(`pinned: null`)와 사용자 지정 열 너비 복원(`flex: null`)을 수정하고, 천 단위 쉼표 숫자 판별을 엄격화해 `"1,2"` 같은 태그 열이 숫자 통계에 오집계되지 않도록 했습니다.
  - TSV 등 비쉼표 표를 「Excel CSV」 형식으로 내보낼 때 원래 구분자가 유지되던 문제를 쉼표(`,`) 강제로 수정했으며, `cloneCsvRowAt`의 키 충돌 회피를 O(N) 최댓값 점프 방식으로 개선해 100행 초과 순번 표에서도 중복 ID가 생기지 않도록 했습니다.
- **Markdown CommonMark 파싱 · 판구 공백 · 편집 보조**:
  - 닫히지 않은 목록 중첩 코드 펜스 뒤 내어쓰기된 ```` ``` ````가 닫는 펜스로 오인되던 문제를 수정(목록 종료 후 새 최상위 펜스 시작)하고, 목록 첫 줄 펜스(`- ````js`)의 목록 상태 전파, 3단계 이상 깊은 중첩 목록 펜스, 목록 내 인용(`  > quote`) 후 목록 유지, `- > ````js` 중첩 인용 펜스를 지원했습니다.
  - 제목 추출·`[[WikiLink]]` 전처리·링크/이미지 추출·Markdown 표·작업 체크·판구 공백 전반에서 CommonMark §4.6 HTML 주석 블록(`<!-- ... -->`)을 일관되게 건너뛰며, `isLineIndexInsideFence`를 목록 엔터 이어쓰기·자동완성·TOC 스캔에 통합했습니다.
  - 판구 공백이 문서에 정의된 단축 참조 링크/이미지(`[文档v2]`, `![图标v2]`) 내부에 공백을 넣어 링크를 깨뜨리던 문제를 수정했습니다(미정의 일반 대괄호는 기존대로 포맷).
  - `createSlugAllocator`에서 중복 제목과 번호 제목(`Setup`, `Setup`, `Setup 1`)의 `id` 충돌, `matchGfmTaskLine`의 인용 내 들여쓰기 코드·5공백 이상 목록 코드·10자리 초과 순서 목록, 그리고 `Shift+Down`으로 다음 줄 0열까지 선택했을 때 들여쓰기·접두사 토글이 다음 줄을 건드리던 문제를 수정했습니다.

---

## v0.13.5 (2026-12-13)

### 🎨 사용성 개선 및 최적화
- **대용량 파일 「고속 모드」 완전 연동 및 JSON 커서 유지**: `PlainTextEditor`와 `MarkdownEditor`에 대용량 파일 `fastMode`를 연결해 고속 모드에서 무거운 구문 강조와 백링크 스캔을 생략하고 Markdown 분할 미리보기를 350ms 디바운스 처리했습니다. `JsonEditor`를 최소 차분 동기화(`computeMinimalTextDiff`)로 전환해 빠른 입력이나 외부 갱신 시 커서와 코드 접힘이 초기화되는 문제를 제거했습니다.
- **사이드바 필터링과 전체 워크스페이스 인덱스 분리**: 메모리에는 항상 전체 파일 트리를 유지하고 사이드바만 뷰 파생 필터(`filterFileTreeByKinds`)로 표시해, 사이드바 확장자 필터를 꺼도 Markdown 문서 점검·백링크·`[[WikiLink]]` 자동완성·Godot CSV 바인딩·Schema 탐색·CSV 역참조 스캔이 누락 없이 동작합니다.

### 🐛 버그 수정
- **Godot 로컬라이제이션 · JSON 트리/테이블/에디터 · Schema**:
  - 다중 CSV 바인딩 시 기본 키 열 이름이나 대소문자가 다를 때(`keys` vs `code`/`KEYS`) 트리 인라인 번역 저장이 디스크의 기본 키 셀을 빈 문자열로 덮어쓰는 문제를 수정하고 `updateCsvLocalizationCell`에 `colIdx !== keyIdx` 보호를 추가했습니다.
  - Godot BBCode의 자체 닫힘 `[hr]`(속성 포함) 및 `[tab]` 태그 파싱·렌더링을 지원했습니다.
  - `JsonTreeView`에서 260행 가상 스크롤 임계치를 넘나들 때 화면이 비는 문제, 배열 이동/삭제 시 인라인 편집 상태가 남아 다른 요소를 덮어쓰는 문제, 대용량 JSON에서 `$` JSONPath 미리보기가 잘리지 않고 매 스크롤마다 직렬화되는 성능 문제를 수정했습니다.
  - `addJsonTableRow`가 끝부분 비객체 항목을 복제해 테이블 구조를 깨뜨리는 문제, `smartUnescapeJson`이 손상된 `\"` 조각을 문자열 리터럴로 감싸 잘못된 복구 제안을 띄우는 문제, `getJsonSchemaHover`가 `"01"`, `"200"`, 19자리 숫자 문자열 객체 키를 배열 인덱스로 오인해 툴팁이나 필수 배지가 사라지는 문제를 수정했습니다.
- **CSV · Excel (.xlsx) · Rainbow CSV**:
  - `.xlsx` Excel 통합 문서 도구 모음에 불필요한 「현재 구분자로 변환」 버튼이 표시되는 문제를 수정했습니다. CSV 모달이 열려 있는 동안 `Ctrl+V` 붙여넣기 및 `Ctrl+Z`/`Ctrl+Y`/`Ctrl+D`가 배경 테이블을 변조하지 않도록 차단했습니다.
  - 그룹 집계 모달에서 숨겨진 열을 클릭해도 필터가 적용되지 않던 문제를 수정(클릭 시 열을 표시하고 즉시 필터 적용)하고, Excel 시트 전환 시 역참조 스캔에 취소 가드를 추가했습니다.
  - Rainbow CSV 행 스캔 및 커서 열 조회를 엄격한 RFC 4180 규격에 맞춰 쉼표 뒤 공백+따옴표가 인용 모드로 오진입하지 않도록 수정했습니다.
- **워크스페이스 코어 · Markdown · 로컬 기록 · Rust `.gitignore` · 도구**:
  - `.xlsx` 및 가상 샌드박스(`Folio-Playground`)에서 로컬 수정 기록을 숨기고, 탭 전환·폴더 삭제 시 모달 상태 잔류로 전역 단축키가 잠기는 문제를 방지했습니다. 열리지 않은 CSV에 Godot 외부 쓰기 시 변경 전 원문 스냅샷을 보존하도록 수정했습니다.
  - Markdown 미리보기 검색 하이라이트 상태에서 고속 모드 전환 시 `.is-active` 표시가 사라지는 문제와 `SplitCompareView`/`JsonEditor`의 클립보드 복사 실패 처리를 수정했습니다.
  - Rust `.gitignore`의 끝 공백 이스케이프 백슬래시 홀짝 판별 및 `[...]` 문자 클래스 파싱을 강화하고, 브라우저 `?demo=1` `demoWorkspace.ts`의 확장 포맷·중복 보호·대소문자 무관 읽기를 수정했으며 `scripts/extract-release-notes.mjs`에 CLI 버전 인자 지원을 추가했습니다.

---

## v0.13.4 (2026-12-13)

### 🎨 사용성 개선 및 최적화
- **외부 삭제 파일 안전 복원 및 편집 확정 흐름 통합**: 외부에서 삭제된 파일에 대해 「내용 유지」를 선택한 탭을 자동으로 미저장(`missingOnDisk`) 상태로 추적하여 `Ctrl+S` 시 누락된 상위 디렉터리와 함께 안전하게 재생성하며, 다시 로드·동기화·파일 복원 시 자동 해제합니다. 창 닫기·워크스페이스 전환·탭 전환·업데이트 설치·CSV 정규화 전 편집 확정을 통합해 AG Grid 인라인 편집이 수식 바 초안으로 덮어쓰이는 경합을 제거했습니다.
- **검색·Schema·CommonMark 파싱 정밀도 강화**: 단어 단위 검색을 유니코드 경계(`[\p{L}\p{N}_$]`)로 확장하고 공백 전용 검색 하이라이트 및 이름 있는 캡처 그룹 `$<name>` 치환을 지원합니다. JSON Schema `multipleOf`에 O(log n) 임의 정밀도 BigInt 모듈러 거듭제곱 검증을 도입하고, CommonMark §4.5/§5.2/§6.1 규격의 정확한 N-백틱 코드 스팬·인용/목록 중첩 코드 펜스·엄격한 YAML Frontmatter 검증을 통합했습니다.

### 🐛 버그 수정
- **Rust 백엔드·보안·워크스페이스 코어**:
  - 외부 삭제된 워크스페이스 파일의 `Ctrl+S` 재생성을 지원하고 인코딩·Base64·용량 검증을 디렉터리 생성보다 먼저 수행해 실패 시 빈 폴더 잔류를 방지했습니다. Windows `subst`/정션 환경에서 이미지 저장 및 드래그 앤 드롭·단일 인스턴스 경로를 논리 워크스페이스 루트로 재매핑했습니다.
  - 읽기·이미지 복사·내보내기 명령에서 심볼릭 링크를 통한 비허용 확장자 우회를 차단했습니다. `saveTabByPath`의 `rescan` 의존성 누락, 일반 텍스트 「분석 읽기」 모드에서 `Ctrl+F`/`Ctrl+H`/바꾸기 시 자동 편집 모드 전환, 샌드박스 초기화 시 CSV 헤더/구분자 리셋, 종료 확인 시 최신 `tabsRef.current` 검사를 수정했습니다.
- **JSON · JSONPath · YAML · Schema · Godot**:
  - JSON 도구 전반·YAML·QueryString·역생성 Schema·CSV→JSON 내보내기·Godot 번역 열 맵 전반에서 `"__proto__"` 및 `Object.prototype` 충돌을 차단했습니다.
  - 손상된 다중 줄 JSON 컨테이너의 JSONL 오탐, 0열 SQL DDL 생성, JSONPath 과학적 표기법 필터 및 15만+ 대용량 배열 `$[*]`/`$..*` 스택 오버플로, `JsonTableView`의 64비트 정수 숫자 정렬, `JsonEditor`의 진단 데코레이션 중복 실행, Godot 플레이테스트 대소문자 별칭 일치를 수정했습니다.
  - YAML 콜론 포함 `#` 주석, 제어 문자 포함 다중 줄 문자열, 접힘 블록 스칼라(`>`) 선행/내부 빈 줄 및 빈 블록, 중첩 인라인 시퀀스 `- - a`, 플로우 매핑 콜론 포함 일반 키(`{foo:bar: 1}`) 파싱을 수정했습니다.
  - JSON Schema 빈 키 포인터 `"/"`, 순환 `$ref` 무한 재귀 및 동급 키워드 덮어쓰기, `oneOf`/`anyOf` 내 `allOf` 자동완성 전개, `$ref` 호버 메타데이터 상속/재정의, 극단 지수 `multipleOf` 오차, 비포인터 `#anchor` 슬라이싱, 잘못된 이스케이프 뒤 `$schema` 탐색, 콜론/쉼표/리터럴 뒤 오작동 보완 및 특수 문자 키 이스케이프를 수정했습니다.
- **CSV · Excel (.xlsx) · 일반 텍스트 분석 · 검색**:
  - 여러 줄 CSV 셀 직접 입력 시 줄바꿈 손실, 외부 변경 후 Undo 스택 잔류, 정렬/숨김 열 붙여넣기 잘림, 수식 바·Excel 시트 이름 변경·열 관리 모달의 IME 조합 및 이중 확정, 정렬/QA 필터 그리드에서의 정확한 오프셋 기반 셀 검색 이동, 단독 `\r` 줄바꿈, Group By `∅ (NULL / Empty)` 대소문자 구분 필터를 수정했습니다.
  - Excel 1904(Mac) 날짜 체계 및 1900년 초반 시리얼(`1`–`59`), 한중일 내장 날짜/시간 `numFmtId`(`27`–`36`/`50`–`58`/`45`–`47`), 따옴표 제거 시 토큰 결합 및 `Standard`/`0.0s` 오탐, 퍼센트 인코딩 워크시트 경로, 네임스페이스 무관 `*:id`, 단일 열 끝 빈 줄 보존을 수정했습니다.
  - Godot 번역 QA 플레이스홀더 다중집합 비교 및 이중 중괄호/`%%` 이스케이프, 빈 셀 일괄 채우기 무변경 카운트, GFM 표 `\|` 이스케이프, Group By 엄격한 숫자 필터링을 수정했습니다.
  - `wholeWord`(`/u` 플래그)+제로 길이 정규식+이모지 서로게이트 쌍에서의 무한 루프, 공백 전용 검색의 미리보기 일관성, 소문자 구조화 로그의 `last_error:` 오분류, 접힌 스택 검색 일치 표시, 짝수 백슬래시 `\\u` 오디코딩, 설정 파일 `[section] # comment` 및 `=` 포함 URL/Base64 값 분할을 수정했습니다.
- **Markdown · 판구 공백 · 문서 점검 · 표 · 미리보기**:
  - 엄격한 YAML Frontmatter 검증을 통합해 본문 구분선 `---`가 작업 목록이나 URL을 삼키는 문제를 방지했습니다(블록 스칼라 내 들여쓰기 `##` 및 빈 따옴표 `""` 일치 포함). `GFM_TASK_LINE_PATTERN`의 지수적 ReDoS를 제거하고 HTML 주석·인용 펜스·들여쓰기 코드 제외 및 DOM `data-source-line` 정밀 체크 전환을 적용했습니다.
  - CommonMark §6.1 정확한 N-백틱 스캔과 인용/목록 중첩 펜스 및 연속 줄 추적을 구현했습니다. 참조 링크/이미지, 인라인 수식 `$f[x](y)$`, `//` 및 `asset:` 외부 URL, 링크/미해결 대괄호 내부 `<img>`, 동명 파일 정규 순 백링크 일치, `preprocessWikiLinks`의 CRLF Frontmatter 및 코드 센티넬 보호를 수정했습니다.
  - 판구 공백의 4칸 들여쓰기 코드·다중 `$$...$$`·이스케이프 `\$`·균형 `[...]` 링크 라벨·중첩 링크 이미지 URL 보호를 강화했습니다. 제목 슬러그 이중 제거, 탭 제목 오추출, 내어쓰기/접두사 해제 시 선택 영역 역전, `$$` 블록 수식과 인라인 `$$` 표 셀 공존, `urlTransform`의 `file://` 및 Windows 드라이브 경로 보존, `<a>`/`<input>` DOM의 `node` 속성 누출을 수정했습니다.

---

## v0.13.3 (2026-12-13)

### 🎨 사용성 개선 및 최적화
- **전 구간 64비트 정수 무손실 처리 파이프라인**: 외부 의존성 없는 64비트 정수 보호 파이프라인을 도입해 Java Snowflake ID / Long 필드가 JSON 서식 정리·압축·재귀 키 정렬·자동 복구, 트리 인라인 편집 및 요약 칩, 테이블 편집 및 비동기 롤백 보호, JSONPath 조건 필터·내보내기, JSON Schema 범위·`const`/`enum`·지수 표기 `multipleOf` 검증, 구조 Diff, YAML/CSV 변환, Java/GDScript/TypeScript/SQL 코드 생성 및 Godot 대화 그래프 전 구간에서 정밀도 손실 및 내부 센티넬 노출 없이 동작합니다.
- **CodeMirror 가상 선택 영역 정밀 집계 및 대용량 파일 개선**: 상태 표시줄 선택 통계를 CodeMirror(`EditorView.findFromDOM`)에 직접 연결해 대용량 문서 전체 선택(`Ctrl+A`) 및 다중 커서 선택 시 실제 문자·단어·중복 제거 줄 수를 정확히 계산합니다. `SplitCompareView`의 Diff 모드 상호 배타화 및 빈 필터 안내 추가, 400 KB 이상 JSON 트리 편집 시 낙관적 갱신으로 스크롤 유지 및 연타 경합 차단, Java 엔티티 기본 내보내기 확장자를 `.java`로 개선했습니다.

### 🐛 버그 수정
- **Excel (.xlsx) 및 CSV 편집 엔진**:
  - `.xlsx` 파싱 시 자체 닫힘 `<xf .../>` 스타일 태그의 교차 매칭으로 인한 날짜/숫자 서식 어긋남, 자체 닫힘 `<si/>` 빈 공유 문자열 인덱스 밀림, 탐욕적 `<rPh>` 정규식의 한중일 본문 손실을 수정했습니다.
  - CSV 단일/다중 열 끝 빈 줄 및 `.xlsx` 저장 시 빈 줄 보존, 다중 열 `.tsv`/`;`-CSV의 구분자 변환 원본 보호, 헤더/구분자 변경·정규화 시 이전 Undo 스택 초기화, 변경 없는 셀 편집 저장 시 불필요한 수정 표시를 방지했습니다.
- **JSON · JSONPath · Schema · Godot · 분할 비교**:
  - 엄격한 `.json` 끝 쉼표 검증 실패 처리, JSONPath 이스케이프 따옴표·백슬래시·대괄호·유니온 내 쉼표 파싱, JSON Schema 문자열 내부 `const` 후보 필터링 및 이스케이프, 테이블 복제/삭제 대상의 표시된 필터 행 한정, 내장 JSON 모달의 JSONC 안전 파싱, 트리 뷰 첫 마운트 시 외부 검색어 보존 및 AG Grid v36 비동기 롤백 재진입 차단을 적용했습니다.
  - Godot CSV 번역 바인딩 목록에서 바이너리 `.xlsx` 제외, 깨진 링크 자동 펼침 및 순환 이동, 플레이테스트의 `END` 종료 선택지 오탐 방지, 분할 비교 탭 전환 시 필터/인덱스 초기화를 수정했습니다.
- **워크스페이스 코어 · 검색 · Markdown · Rust 백엔드**:
  - 외부 변경 충돌 시 자동 저장 덮어쓰기 차단, 워크스페이스 전환 및 환영 화면 복귀 시 프로젝트 검색·일괄 바꾸기 완전 격리, 비활성 바꾸기 Enter 차단, 정규식 치환 `$10`–`$99`의 JS 규격 폴백, Markdown 미리보기 프로젝트 검색 점프 인덱스 보존 및 줄 번호 전용 이동, 200 KB 이상 CSV 비동기 점프 대기, `EntryModal` 제출 Promise 대기 및 닫기 잠금, 외부 삭제 탭 닫기 시 `Ctrl+Shift+T` 오염 방지, 워크스페이스 삭제 시 집중 모드 자동 해제를 수정했습니다.
  - 하위 모달 및 Mermaid 라이트박스 위에서 전역 단축키와 `Ctrl+휠` 확대/축소가 관통하는 문제를 차단하고, `Modal`·`FindReplaceBar`·라이트박스·집중 모드에 IME 조합 입력 가드(`isComposing` / `keyCode 229`) 및 보조 키 보호를 추가했습니다.
  - 외부에서 연 Markdown 파일의 상대 경로 로컬 이미지 로드, 안전한 래스터 `data:image/*;base64,` 이미지 허용 및 빈 소스 폴백, 다중 이미지 드롭 부분 실패 시 잔여 이미지 계속 삽입 및 `.ico` 매핑, 루트 상대 경로 링크(`/README.md`)의 미리보기·문서 점검·백링크 일괄 해석을 수정했습니다. 판구 공백의 참조 링크 정의·배지 이미지·균형 괄호 URL(일반 URL 포함)·라벨 내 코드 보호, GFM 표 인라인 코드 내 파이프 이스케이프·끝 `\|`·다중 백틱 파싱 및 표 내부 `[[Doc\|Alias]]` 위키링크를 보완했습니다.
  - Rust 파일 감시의 동시 전환 세대 경합, Windows `subst`/매핑 드라이브/정션 환경에서 감시 이벤트 및 이름 변경 결과의 논리 루트 재매핑, 하위 디렉터리 이미지 수집 시 루트 `.gitignore` 상속을 수정했습니다.

---

## v0.13.2 (2026-12-12)

### 🎨 사용성 개선 및 최적화
- **프론트엔드⇄Rust 크로스 레이어 계약 테스트 도입**: `contracts.test.ts`를 신설해 프론트엔드 전체 내보내기 확장자(동적 바인딩 포함)와 Rust 백엔드 허용 목록 일치, 모든 내보내기 호출의 예외 처리, `chooseDocumentFile`과 Rust 지원 형식 일치, Tauri CSP와 원격 HTTPS `$schema` 정합성, 문서 CI의 공유 `src/` 경로 감시를 자동 검증합니다.
- **메인 메뉴 서브메뉴 및 열 관리 모달 개선**: 「최근 워크스페이스」 서브메뉴에 간격 없는 호버 브리지를 추가해 마우스를 옆으로 이동할 때 닫히지 않도록 개선했으며, 헤더 없음 CSV 모드에서는 열 이름 입력을 비활성화하고 `CsvColumnsModal` 입력창에서 `Escape`를 누르면 모달 전체가 닫히지 않고 초안만 되돌리도록 보완했습니다.

### 🐛 버그 수정
- **보안 강화 및 Rust 백엔드**:
  - 로컬 JSON `$schema` 경로 해석을 워크스페이스 경계 내로 제한(UNC 공유, 절대 경로, `file://`, 퍼센트 인코딩 우회, 상위 디렉터리 탈출 차단)하고 Rust `read_text_file`에 지원 텍스트 확장자 검증을 강제해 임의 파일 읽기 및 Windows NTLMv2 유출 위험을 차단했습니다.
  - Tauri CSP `connect-src`에 `https:`를 허용해 옵트인 원격 `$schema` 가져오기를 복구했으며, Rust `export_text_file` 허용 목록에 `.yaml`/`.yml`/`.java`를 추가하고 `JsonEditor`·`JsonTreeView`의 모든 내보내기 호출에 `.catch()` 오류 알림을 보강했습니다.
  - `save_workspace_image`, `create_workspace_entry`, `resolve_workspace_path`, `copy_image_to_workspace_assets`, `rename_workspace_entry` 전반에서 심볼릭 링크/끊어진 링크 탈출 및 덮어쓰기를 차단했습니다. `valid_entry_name`에서 끝 점(`.`)과 Windows 예약 장치명(`CON`/`NUL`/`COM1`–`COM9`/`LPT1`–`LPT9`)을 거부하고 유니코드 대소문자 전용 이름 변경(`café.md` → `CAFÉ.md`)을 지원합니다.
  - 외부 URL 검증에 WHATWG `Url::parse`(IDN Punycode 변환 + UTF-8 퍼센트 인코딩)를 적용해 Windows `rundll32` 깨짐을 해결하고, UTF-16LE/BE 이중 BOM 스니핑 손상(`decode_without_bom_handling`), 원자적 쓰기 시 `rename` 전 핸들 닫기 및 PID+시퀀스 임시 파일명, `.gitignore` UTF-8 BOM 제거, `node_modules/*/.gitignore` 감시 제외 및 `stop_flag` 기반 락 외부 즉시 종료를 수정했습니다.
- **프론트엔드 상태·CSV / JSON / YAML / Demo 수정**:
  - `setTabs` 호출 전 `tabsRef.current`를 동기 갱신해 React 18 지연 배치로 인한 `Ctrl+S` CSV 수식 바 누락, 동시 저장 중복, Windows 대소문자 탭 전환 문제를 해결하고, 자동 구분자 감지 200 KB 이상 CSV의 낙관적 캐시 키 불일치를 수정했습니다.
  - 정렬된 CSV 그리드 다중 행 붙여넣기 행 밀림, Excel 시트 전환 시 필터/정렬/선택 잔류, Group By `∅ (NULL / Empty)` 필터의 `\N` 누락(`maxNumConditions: 3`), 열 삭제/이동/분할/병합 및 Undo/Redo 시 숨김 열 키 어긋남을 수정했습니다.
  - YAML 매핑 키/배열 항목 뒤 인라인 `#` 주석 및 배열 선행 공백 여러 줄 들여쓰기 왕복, JSON Schema 자동 완성 전방 스캔 따옴표 상태(줄바꿈 전 미종료 문자열 포함), `generateJsonSchemaFromSample`의 Nullable 중첩 병합(`properties`/`items`/`required`), `demoWorkspace` 폴더 이름 변경/비어 있지 않은 폴더 삭제, `rewriteMovedPath`의 Windows `\\?\` 접두사 슬라이싱, `docs.yml`의 `src/lib/` 감시 경로 및 `ThemeWidthPreview`의 SSR 로캘 고정을 수정했습니다.

---

## v0.13.1 (2026-12-12)

### 🎨 사용성 개선 및 최적화
- **데스크톱 보안 경계 및 시작 경험 강화**: Tauri 프로덕션 빌드에 엄격한 Content Security Policy(CSP)를 적용했습니다. 콜드 실행 시 폴더 및 다중 파일 CLI 인자를 지원하고, 기본 창을 닫고 새 창(`editor-*`)만 남은 상태의 단일 인스턴스 전달을 수정했으며, 신규 설치 시 업데이트 안내 팝업이 잘못 뜨는 문제를 해결했습니다.
- **모달 포커스·입력 경험 및 소형 창 대응**: 모달이 열릴 때 포커스를 자동으로 이동해 배경 파일 트리/에디터 오작동을 차단했습니다. 설정의 글꼴 크기/줄 높이 입력이 자유 입력 후 포커스 해제·Enter 시 보정되도록 개선했고, 540–740px 높이 창에서도 문서 메뉴가 스크롤되도록 보강했으며 `WhatsNewModal` 굵은 글씨 안 인라인 코드 렌더링과 미정의 CSS 변수/버튼 클래스를 수정했습니다.
- **온라인 매뉴얼 인터랙티브 컴포넌트 업그레이드**: `JsonPathPlayground`가 Folio의 무의존성 JSONPath 엔진을 직접 공유하도록 통합(`$..field`, `[0:2]`, `[?(...)]`, 다국어 키 지원)하고, `ThemeWidthPreview` JSON 구문 강조가 외부 사이트 테마와 무관하게 높은 대비를 유지하도록 수정했습니다.

### 🐛 버그 수정
- **데이터 안전 및 핵심 에디터**:
  - 파일 열기·세션 복원·핫 리로드 시 자동 `JSON.parse/stringify`를 제거해 64비트 Snowflake 정수 정밀도 손실과 CRLF 줄바꿈 훼손을 원천 차단했으며, JSON 테이블/트리 편집기의 안전 정수 보호를 강화했습니다.
  - Markdown/텍스트 에디터의 CodeMirror 외부 동기화를 단일 최소 diff 경로로 정리해 빠른 타이핑 시 글자 유실·커서 튐을 방지하고, Markdown `Ctrl+I`, `Tab`, 목록 줄바꿈 이어쓰기를 `Prec.high`로 상향했습니다.
  - 13만 행 이상 대용량 CSV의 `Math.max(...rows)` 스택 오버플로 및 `csvAsync` 영구 멈춤, 200 KB 이상 CSV의 헤더/구분자 전환·텍스트 뷰 복귀 캐시 경합, 수식 바 포커스 이동 덮어쓰기 및 여러 줄 확장 시 조기 커밋 문제를 해결했습니다.
  - `saveTabByPath` 3중 이상 동시 저장 경합 및 자동 저장 실패 오류 삼킴, 비동기 세션 복원 중 편집된 탭 덮어쓰기, 시작 3초 뒤 백그라운드 업데이트 확인이 수동 확인/발견된 업데이트를 파괴하는 문제, `incrementSmartTokenBigInt`의 1,000개 키 상한 충돌을 수정했습니다.
- **Rust 백엔드·인코딩 및 크로스 플랫폼 경로**:
  - 워크스페이스 스캔·전역 검색·이미지 수집에 최대 깊이(64), 정규화 경로 순환 감지, 워크스페이스 경계 검증 및 심볼릭 링크 건너뛰기를 추가했습니다.
  - 레거시 인코딩(GB18030 / Shift_JIS / EUC-KR) 저장 시 매핑 불가 문자가 `&#NNNNN;`로 조용히 손상되지 않도록 명시적 오류를 반환하며 상태 표시줄에 `UTF-16BE`를 추가했습니다.
  - Windows 파일 감시에서 대소문자 변환 시 바이트 길이가 달라지는 유니코드 문자(`İ`/`K`) 슬라이스 패닉, `.gitignore` 이스케이프 `\#`/`\!`, Windows UNC(`\\server\share`, `\\?\UNC\`) 및 POSIX 경로 접두사 유실과 대소문자 중복 문제를 수정했습니다.
- **검색·Diff·포맷 워크벤치 및 오버레이**:
  - `^`/`$`/`^$` 등 제로 폭 정규식을 LF/CRLF 모두에서 안전하게 지원하고, 선택 영역 바꾸기 경계 처리, 미저장 탭 메모리 내 프로젝트 바꾸기, `SearchModal` 옵션/필터 변경 시 만료 검사를 수정했습니다.
  - 1,227행 이상 대용량 파일 Diff에 Patience 고유 행 앵커를 도입해 동일한 중간 행들이 수정으로 오탐되는 문제를 해결했습니다.
  - YAML 블록 스칼라 왕복, JSONC 미종료 블록 주석 및 `tsconfig.json` 상태 일치, Rainbow CSV 여러 줄/필드 내 따옴표, Markdown 4백틱 펜스·표·판구 공백·TOC·Mermaid `<style>` 스코프, OOXML 네임스페이스 및 SQL 이스케이프, Godot BBCode 검증 및 번역 저장 실패 시 모달 유지, IndexedDB `tx.onabort`, Windows 타이틀바 더블클릭 최대화 상쇄, 팝오버 `Escape`의 전면 모달 가로채기, `Ctrl+P` IME 조합 가드, 단축키 녹화기의 `AltGraph`/`Process`/`Dead` 필터링을 수정했습니다.

---

## v0.13.0 (2026-12-11)

### ✨ 새 기능
- **텍스트 / 로그 / 설정 파일 프로 워크벤치 (Notepad++ 기능 + 분석·읽기 뷰)**:
  - **CodeMirror 6 엔진 및 다중 형식 구문 강조**: `.txt`, `.log`, `.ini`, `.cfg`, `.conf`, `.properties`, `.env`, `.env.*`, `.sql`을 네이티브 지원하며 `Ctrl+D` 다중 커서 선택과 `Alt+드래그` 열 블록 편집을 제공합니다.
  - **Notepad++급 줄 도구, 줄 북마크 및 전역 줄 이동**: 빈 줄 제거, 연속 빈 줄 병합, 앞뒤 공백 정리, 중복 제거(최초 유지/중복만 추출), 사전순·자연 숫자·길이·역순 정렬, 일괄 접두/접미사 추가, 줄 합치기/나누기, 대소문자 변환, 거터 줄 북마크(`Ctrl+F2` / `F2` / `Shift+F2`) 및 전체 에디터 `Ctrl+G` 줄/열 이동을 추가했습니다.
  - **제2 뷰 「분석 / 읽기」**: **로그 필터**(포함/제외·정규식·전후 문맥·레벨 배지·Java 스택 트레이스 접기·`Tail -f` 실시간 추적), **장문 리더**(챕터 목차 자동 추출), **KV 설정 검사기**(Java `.properties` `\uXXXX` 유니코드 자동 디코딩 및 소스 줄 점프)를 지원합니다.
- **크로스 에디터 기반 및 통합 찾기/바꾸기 업그레이드**:
  - **상태 표시줄 `Ln X, Col Y` 및 `CRLF / LF` 변환기**: 클릭 시 `Ctrl+G`로 이동하는 실시간 커서 위치와 원클릭 줄바꿈 변환, 설정의 공통 소스 환경설정(자동 줄바꿈 `Alt+Z`, 공백 문자 표시, 2/4칸 탭 너비)을 추가했습니다.
  - **통합 `Ctrl+F` 하이라이트 및 워크스페이스 일괄 바꾸기**: 단어 단위 일치(`ab`), 선택 영역 내 바꾸기, CodeMirror 전체 일치 하이라이트, JSON 트리/테이블 연동 및 `Ctrl+Shift+F` 프로젝트 전체 바꾸기(인코딩 보존 & 로컬 히스토리 스냅샷)를 구현했습니다.
- **Markdown / JSON / CSV 고급 업그레이드**:
  - **Markdown**: `data-source-line` 블록 단위 양방향 동기 스크롤 및 미리보기 더블클릭 소스 이동, `/` 슬래시 명령 자동 완성, 선택 플로팅 서식 바(Bubble Menu), 타자기 중앙 스크롤 모드, 사용자 지정 이미지 저장 하위 폴더를 지원합니다.
  - **JSON**: 트리 뷰 배열 항목 위/아래 순서 변경, 400 KB 이상 대용량 Web Worker 비동기 파싱, 선택 영역만 포맷, **JSON ⇄ YAML / URL QueryString** 상호 변환 모달, JSONPath 결과 JSON 내보내기를 추가했습니다.
  - **CSV / Excel**: **8색 레인보우 CSV 텍스트 뷰**(RFC 4180 따옴표 인식 및 실시간 현재 열 이름 표시), Excel 스타일 수식/셀 편집 바(여러 줄 자동 확장), **열 기준 그룹 집계(Group By)** 모달(건수/비율/합계/평균 및 클릭 열 필터), `.xlsx` 시트 추가·더블클릭 이름 변경·복제·삭제를 제공합니다.
- **시작 화면 4개 국어 인터랙티브 체험 샌드박스**:
  - 시작 화면의 4가지 형식 카드를 원클릭 체험 버튼으로 업그레이드했습니다. 로컬 파일과 최근 기록을 건드리지 않는 메모리 전용 샌드박스에서 한/중/영/일 4개 국어 전환이 가능한 샘플 문서들을 바로 체험하고 초기화할 수 있습니다.

### 🎨 사용성 개선 및 최적화
- **번들 최적화 및 문서 전면 동기화**: CodeMirror 공통 하이라이트 모듈을 동적 로딩해 초기 번들을 최적화하고, 앱 내 단축키 안내·4개 국어 UI 사전(100% 일치)·4개 국어 온라인 매뉴얼·README를 전면 갱신했습니다.

### 🐛 버그 수정
- **전수 감사 및 엣지 케이스 수정**: CRLF 문서의 검색 하이라이트/선택 오프셋 및 줄바꿈 유지, 파일 일괄 바꾸기 인코딩 보존 및 감시 억제, 중복 없음 시 문서 소실 방지, 대용량 JSON 파싱 중 읽기 전용 보호, 그룹 집계 모달 스타일 및 정확한 열 필터, 수식 바 여러 줄 개행 보호, React 18 `.xlsx` 시트 알림 및 대소문자 이름 변경, Rust 중첩 이미지 디렉터리 생성, `ViewPlugin` 초기화 재렌더링 문제를 해결했습니다.

---

## v0.12.0 (2026-12-11)

### ✨ 새 기능
- **공통 기반 업그레이드(로컬 히스토리, 대용량 파일 보호 및 확장 형식)**:
  - **로컬 히스토리 스냅샷(Local History)**: 저장할 때마다 IndexedDB에 파일당 최대 30개 스냅샷을 자동 보관하며 타임라인 Diff 비교와 원클릭 복원을 지원합니다.
  - **대용량 파일 보호 및 CSV Web Worker**: 200 KB 이상 CSV를 Web Worker에서 비동기 파싱하고 5만 행 초과 시 패치 기반 고속 모드를 자동 적용합니다.
  - **네이티브 지원 형식 확대**: 다중 시트 `.xlsx` 직접 읽기/쓰기, `.tsv` 자동 탭 구분, `.jsonc`(주석/후행 쉼표), `.jsonl / .ndjson` 스트림을 공식 지원합니다.
- **CSV / Excel 프로 기능 강화**:
  - **다중 시트 `.xlsx` 편집 및 내보내기**: 시트 전환, 시트별 미저장 상태 추적, 직접 저장 및 모든 CSV의 `.xlsx` 원클릭 변환을 지원합니다.
  - **Excel급 생산성 향상**: 선택 영역 아래로 채우기(`Ctrl+D`), 시트별 열 너비 자동 기억, SQL `IN (...)` 절 생성 및 다중 셀 합계·평균 통계를 추가했습니다.
- **JSON 역생성 및 원격 Schema**:
  - **5-in-1 코드 & 스키마 자동 생성**: 기존 Java 17 `record` / Lombok `@Data`에 더해 **JSON Schema**, **TypeScript `interface`**, **Godot GDScript `class`** 생성을 통합했습니다.
  - **원격 HTTPS `$schema` 캐싱(선택)**: 설정에서 원격 `$schema` 로딩을 활성화할 수 있으며 `.jsonc` / `.jsonl`의 진단·코드·트리·테이블 뷰를 전면 지원합니다.
- **Markdown 지식 연결, 표 워크벤치 & 멀티 플랫폼 복사**:
  - **위키링크(`[[Note]]` / `[[Note#Heading]]`), 경로 자동 완성 & 백링크**: `[[` 또는 `](` 입력 시 워크스페이스 노트·제목·이미지 경로를 즉시 추천하며 하단 백링크 패널로 역참조 문서를 한눈에 확인합니다.
  - **원클릭 `[[TOC]]` 및 문서 상태 점검**: 목차 자동 생성/갱신과 함께 전체 워크스페이스에서 깨진 링크·잘못된 앵커·누락 이미지·고아 이미지 자산을 진단합니다.
  - **시각적 GFM 표 도구 모음**: 표 안에서 행/열 추가·삭제·정렬·자동 맞춤 플로팅 바를 제공하며 그리드 모달로 새 표를 빠르게 삽입할 수 있습니다.
  - **서식 프리셋 복사 & Mermaid 내보내기**: 기술 문서 / WeChat / Feishu 리치 텍스트 프리셋과 Mermaid 전용 라이트박스·SVG / 고해상도 PNG 내보내기를 추가했습니다.

### 🎨 사용성 개선 및 아키텍처 정리
- **사용 설명서 버전 자동 동기화 및 4개 국어 개편**: 빌드 시 루트 `package.json` 버전을 자동 반영하도록 개선하고 4개 국어 홈 화면·단축키 사전(JSON & CSV 카테고리 추가)·형식 가이드를 전면 갱신했습니다.
- **코드 구조 정리 및 번들 최적화**: 공통 핵심 모듈·Hooks·5분할 에디터 CSS로 정리하고 메인 번들을 **`490.37 kB`**(Vite 경고 0건)로 최적화했습니다.

### 🐛 버그 수정
- **코어 및 Rust 안정화**: 다중 시트 `.xlsx` 전환 시 미저장 표시 유실, Windows 드라이브 루트 경로 파싱, 대소문자만 변경하는 이름 바꾸기, 다중 인코딩 전체 검색을 수정하고 Rust `cargo clippy --all-targets` 경고 0건을 달성했습니다.
- **CSV / Excel / JSON 엣지 케이스 수정**: OOXML 자체 닫힘 태그·일본어 `<rPh>` 루비 혼입·색상 숫자 서식의 날짜 오인식, 필터 상태에서 편집/채우기/2D 붙여넣기 어긋남, 순환 `$ref` 무한 루프, 64비트 Snowflake ID 정밀도 손실, JSON 트리 편집 시 불필요한 CSV 디스크 읽기 문제를 해결했습니다.
- **Markdown / Mermaid / 내보내기 수정**: Windows CRLF 줄바꿈 보존, `## C#` 제목 슬러그 손실, Mermaid `<foreignObject>` PNG 내보내기 오염, 내보내기 시 GFM 표 열 정렬 유실 문제를 수정했습니다.

---

## v0.11.0 (2026-12-11)

### ✨ 새 기능
- **SQL / Godot / Excel 6대 모듈 CSV 프로 워크벤치 정식 출시**:
  - **네이티브 다중 인코딩 엔진(`encoding_rs`) 및 구분자 전환**: Rust 백엔드에서 `UTF-8`, `UTF-8 BOM (Excel)`, `GB18030 / GBK`, `Shift-JIS`, `EUC-KR`, `UTF-16 LE`를 자동 감지하고 저장합니다(한중일 문자 빈도 점수로 중국어 GBK와 한국어 EUC-KR을 정확히 구분). 하단 상태 표시줄의 인코딩 배지에서 원클릭으로 저장 인코딩을 변경하고, CSV 도구 모음에서 `,` / `\t` / `;` / `|` 구분자 재파싱 및 변환을 지원합니다.
  - **Excel급 구조 편집 및 2D 클립보드 연동**: 열 관리자(추가·이름 변경·삭제·재배치·표시/숨김·앞 0–3열 고정), 고정 `#` 행 번호, 위에 행 삽입, 스마트 ID 증가 행 복제(`1001 → 1002`, `DLG_010 → DLG_020`), **Godot BBCode 실시간 미리보기**를 지원하는 다중 줄 셀 편집 모달, 표 전용 `Ctrl+Z / Ctrl+Y`, **Excel / WPS 2D 영역 `Ctrl+V` 붙여넣기(행/열 자동 확장)** 및 「TSV 복사」 기능을 추가했습니다.
  - **Godot 번역 검수(L10n QA) 대시보드**: `keys / id / code`와 언어 열을 자동 감지(수동 전환 가능)하여 언어별 번역 완료율 바, **전체 / 누락 / 이상 항목** 빠른 필터, 중복 키·플레이스홀더 불일치·미닫힘 BBCode·최대 글자 수 초과 셀 하이라이트와 툴팁을 제공합니다.
  - **SQL 데이터 검사 및 일괄 정제 도구함**: `NULL / \N / ∅` 시맨틱 배지, 숫자 우측 정렬 및 16–20자리 Java Snowflake 긴 ID 정밀도 보호, 활성 열 중복/빈 값 강조와 함께 정규식 일괄 바꾸기·빈 셀만 채우기·열 기준 중복 제거·공백 정리·빈 행 삭제·대소문자/접사 변환·열 분할/병합을 지원하는 「정제」 모달을 추가했습니다.
  - **다중 형식 원클릭 내보내기(SQL / JSON / Markdown / Excel BOM)**: 실시간 미리보기·복사·파일 저장을 지원하는 「내보내기」 모달에서 **SQL `INSERT` / `UPDATE`**, **JSON(배열·키 딕셔너리, 긴 ID 문자열 보존)**, **Markdown 표**, **Excel UTF-8 BOM CSV**를 전체 또는 필터링된 행 기준으로 출력합니다.
  - **분할 비교 「테이블 Diff」 기본 키/행 번호 기준 셀 비교**: 두 `.csv` 탭을 비교할 때 기본 키 열 또는 행 번호 기준으로 정렬하여 추가/삭제된 열·행과 셀 내 `이전 값 → 새 값` 변경을 강조하고 「차이만 보기」 및 「이전 / 다음 차이」 점프를 지원합니다.

### 🎨 사용성 개선
- **4개 국어 100% 동기화 및 설명서 전면 개편**: 신규 CSV 워크벤치 문구 104건을 중·영·일·한 4개 국어에 100% 동기화하고 4개 국어 CSV 가이드와 README를 업데이트했습니다.

---

## v0.10.0 (2026-12-11)

### ✨ 새 기능
- **Markdown 원본 편집기 CodeMirror 6 정식 업그레이드**:
  - 3가지 테마에 맞춘 **GFM Markdown 실시간 구문 강조**를 지원합니다.
  - **제목 섹션·코드 블록·인용·GFM 표 접기/펼치기**와 도구 모음의 「모두 접기 / 모두 펼치기」, 줄 번호 및 자동 줄바꿈 토글을 제공합니다.
  - 모든 서식 버튼, 작성 단축키 및 스크린샷 붙여넣기가 CodeMirror 트랜잭션으로 처리되어 네이티브 `Ctrl+Z / Ctrl+Y` 실행 취소 기록을 완벽하게 보존합니다.
- **JSON 외부 `$schema` 전체 검증·호버 문서·스마트 자동 완성**:
  - 문서 내 로컬 `"$schema"` 선언을 자동 인식하며 JSON 도구 모음의 **`Schema`** 메뉴에서 워크스페이스 `.schema.json` 또는 로컬 스키마 파일을 원클릭으로 연결할 수 있습니다.
  - JSON Schema Draft-07 / 2020-12 검증 엔진(`$ref`, `type`, `required`, `properties`, `additionalProperties`, `enum`, `const`, 숫자/문자열/배열/객체 제약, `allOf / anyOf / oneOf / not`)으로 정확한 위치의 물결 밑줄과 「이전 / 다음 문제」 점프 배너를 제공합니다.
  - 스키마 기반 **속성 키·값 자동 완성**(필수 속성 우선, 기본값 스니펫, `enum` 목록) 및 **호버 문서 툴팁**을 지원합니다.

### 🎨 사용성 개선 및 수정
- **고정 탭(Pin Tab) 재시작 영구 유지**: 세션 저장·복원 시 `pinnedPaths`를 완벽히 유지하며 빠른 디스크 환경에서의 세션 복원 경쟁 조건도 함께 수정했습니다.
- **4개 국어 README 전면 업데이트**: `README.md` / `README.en.md` / `README.ja.md` / `README.ko.md`의 기능 요약과 최신 설치 링크를 동기화하고 신규 Schema 문구 34건을 4개 국어에 100% 반영했습니다.

---

## v0.9.0 (2026-12-10)

### ✨ 새 기능
- **Windows 단일 인스턴스 및 연결 파일 새 탭 바로 열기**: `tauri-plugin-single-instance`를 도입하여 파일 탐색기에서 `.md / .json / .csv / .txt` 파일을 더블클릭하면 기존 Folio 창을 활성화하고 새 탭으로 바로 엽니다(현재 워크스페이스 외부의 단독 파일도 안전하게 저장 가능).
- **Markdown 원본 편집기 전면 업그레이드**:
  - 제목, 굵게, 기울임, 취소선, 인라인 코드, 인용, 글머리 기호, 할 일 목록, 링크, 코드 블록, 표를 한 번에 삽입하는 서식 도구 모음과 동기화 줄 번호 여백·자동 줄바꿈 토글을 추가했습니다.
  - 최소 차분 `execCommand("insertText")` 및 파일별 실행 취소/다시 실행 스택(`Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z`)으로 서식 적용 시에도 실행 취소 기록이 안전하게 유지됩니다.
- **분할 비교 전 형식「텍스트 Diff」줄 단위 하이라이트 모드**:
  - `.md / .json / .csv / .txt` 모든 형식에서 추가·삭제·수정된 줄을 나란히 색상 강조하는 **「텍스트 Diff」** 모드를 추가했습니다.
  - **「이전 차이 / 다음 차이」** 점프(`1 / N`)와 **「차이만 보기」** 필터를 제공하며, `.json / .csv / .txt` 탭에서도 우클릭으로 바로 분할 비교를 시작할 수 있습니다.
- **탭 드래그 순서 변경 및 탭 고정(Pin Tab)**: 마우스 드래그로 탭 순서를 자유롭게 재배치하고, 우클릭 또는 핀 아이콘으로 고정한 탭은 왼쪽에 정렬되어 가운데 클릭 및 「다른 탭 닫기」로부터 보호됩니다.
- **시작 화면 「파일 열기」 및 「최근 문서」 보기**: 시작 화면과 메인 메뉴에 단독 문서를 바로 여는 **「파일 열기…」**를 추가하고, 최근 기록 카드를 **「폴더 / 문서」** 2단 전환 구조로 개선했습니다.
- **집중 모드(Zen `F11`) 및 선택 텍스트 실시간 글자/줄 수 통계**:
  - `F11` 또는 상단 `⋯` 메뉴로 주변 UI를 숨기고 전체 화면 집중 모드로 전환하며, `F11` · `Esc` 또는 우측 상단 플로팅 버튼으로 언제든 종료할 수 있습니다.
  - 텍스트를 드래그 선택하면 하단 상태 표시줄에 선택한 줄 수, 글자 수, 한중일·영문 혼합 단어 수가 실시간으로 표시됩니다.
- **첫 실행 시 OS 언어 자동 감지 및 Markdown 알림 블록/각주 확장**:
  - 새로 설치 후 처음 실행할 때 운영체제 언어(중·영·일·한)를 자동 감지하여 바로 적용합니다.
  - 3가지 테마에 맞춘 GitHub 스타일 알림 블록(`[!NOTE]` / `[!TIP]` / `[!IMPORTANT]` / `[!WARNING]` / `[!CAUTION]`)과 양방향 부드러운 점프를 지원하는 GFM 각주(`[^1]`)를 렌더링합니다.

### ⚡ 성능 및 사용성 개선
- **프론트엔드 메인 번들 69% 경량화 (500 KB 미만)**: 주요 에디터 컴포넌트 지연 로딩과 `highlight.js` 핵심 22개 언어 선별을 통해 메인 진입 번들을 `1,561 KB`에서 `484 KB`(gzip `175 KB`)로 대폭 줄여 초기 실행 속도를 높였습니다.
- 신규 UI 문구 전체를 중·영·일·한 4개 국어에 100% 동기화했습니다.

---

## v0.8.0 (2026-12-10)

### ✨ 새 기능
- **Java & Godot 겸용 JSON 워크벤치 (원본 / 트리 / 테이블 3-뷰 통합)**:
  - **전문 원본 뷰**: 실시간 빨간 물결선 구문 진단 및 클릭 이동 가능한 `X줄 Y열` 배너, 상단 고정 JSONPath 브레드크럼, 2칸 들여쓰기 가이드, `1 / 2 / 3 / 모두 펼치기` 깊이 접기, 「스마트 도구 ▾」 메뉴(키 재귀 정렬, Redis 다중 이스케이프 자동 해제·정리, Redis용 압축·이스케이프, 비표준 JSON5 자동 복구).
  - **트리 스마트 요약 & 시맨틱 칩**: 접힌 노드의 `id / code / speaker / name / title / type` 및 ES `{ _id, _source }` 미리보기, 10/13자리 타임스탬프 칩, 투명도 유지 `#hex` 색상 피커, 내장 이스케이프 JSON 검사기 모달(재이스케이프 저장 또는 네이티브 JSON 펼치기).
  - **Godot 대화 트리 ↔ 번역 CSV 실시간 연결 & 노드 이동**: 워크스페이스별 단일/다중 CSV 및 폴더 통합 연결과 중복 `code` 충돌 경고, **Godot BBCode 듀얼 모드 말풍선**(스타일·이펙트 배지·변수 칩·미닫힘 태그 검사), 누락 번역/미등록 코드 경고 및 원본 CSV 직접 저장(열린 CSV 탭 자동 동기화), 노드 ID **`↗ 이동`**·복귀 기록·깨진 참조/고립 노드 탐지·대화형 **「대화 미리읽기」** 모달 지원.
  - **트리 인라인 비주얼 편집기**: 불리언 원클릭 전환, 유형 선택기 포함 인라인 편집, 키 이름 변경, 필드 추가, 템플릿 기반 배열 추가, 스마트 ID 자동 증가 복제(`1001 → 1002`, `DLG_010 → DLG_020`), 노드 삭제 및 전용 `Ctrl+Z / Ctrl+Y` 실행 취소/다시 실행 스택.
  - **신규 JSON 테이블 뷰 (AG Grid)**: ES `hits.hits[*]._source` 자동 언래핑, 객체 배열, 키-값 딕셔너리(편집 가능한 고정 첫 열 `Key`)를 자동 지원하며 타입 유지 편집, 중첩 JSON 셀 모달, 행 추가/복제/삭제 및 열 통계 제공.
  - **Java 클래스 생성기 & 구조화 JSON Diff**: Lombok `@Data` / Java 17 `record` / POJO 생성(Fastjson2/Fastjson `@JSONField`, Jackson `@JsonProperty`, 카멜케이스, `Long`/`BigDecimal` 추론, 중첩 내부 클래스) 및 분할 비교의 키 순서 무시 **「구조 Diff」** 모드 추가.
  - **제로 설정 구조 이상 자동 감지**: 배열과 동형 딕셔너리의 타입 불일치 및 키 오타 의심 항목을 자동 감지하고 원클릭으로 키 이름을 교정합니다.

### 🎨 사용성 및 시각 개선
- 새로 추가된 142개 워크벤치 UI 문구를 중·영·일·한 4개 국어에 100% 동기화하고 4개 국어 온라인 설명서의 JSON 가이드를 전면 업데이트했습니다.

---

## v0.7.1 (2026-12-10)

### ✨ 새 기능
- **중국어 · 영어 · 일본어 · 한국어 4개 국어 완전 현지화**:
  - Folio 데스크톱 앱에 전체 418개 키를 아우르는 네이티브 **일본어(`ja-JP`)** 및 **한국어(`ko-KR`)** UI 사전을 추가하고 자동화 테스트로 키·플레이스홀더 100% 일치를 검증했습니다. **환경설정 → 일반 → 표시 언어**를 4개 국어 세그먼트 전환기로 확장하고 사이드바·상태 표시줄 빠른 전환 버튼도 동기화했습니다.
  - 헤더 없는 CSV 기본 열 이름, 단독 HTML 내보내기 `<html lang>` 속성, Markdown 예상 읽기 시간 계산(일본어 가나·한글 포함)을 4개 국어에 맞게 개선했습니다.
- **읽기 본문 확대/축소 슬라이더 팝오버 및 `Ctrl + 마우스 휠` 지원**:
  - 본문 단독 확대/축소 범위를 **`60%–200%`**로 확장하고 `Ctrl + 마우스 휠` 및 터치패드 핀치 제스처를 지원합니다(WebView2 전체 화면 확대를 차단하고 과민 반응 방지 누적기를 적용하며, 이미지 라이트박스나 모달이 열려 있을 때는 자동으로 양보).
  - 하단 상태 표시줄 오른쪽에 배율 캡슐을 상시 표시하여 **한 번 클릭**으로 `100%` 자석 눈금이 있는 슬라이더(`5%` 단위)와 `80% / 100% / 125% / 150%` 프리셋 팝오버를 열고, **더블 클릭**으로 즉시 `100%` 초기화할 수 있습니다. 상단 `⋯` 문서 메뉴에도 동일한 슬라이더를 동기화했습니다.
  - JSON 트리 행 높이와 CSV AG Grid 행·헤더 높이도 `--content-zoom`에 연동되어 4대 형식 모두 매끄럽게 확대/축소됩니다.
- **4개 국어 온라인 사용 설명서 및 앱 내 바로가기 연동**:
  - 메인 메뉴, 상단 `⋯` 문서 메뉴, `Ctrl+/` 단축키 안내 창에 **「사용 설명서」** 바로가기를 추가하여 현재 앱 언어에 맞는 설명서(https://silen2.github.io/folio/ko/ 등)를 기본 브라우저로 바로 엽니다.
  - VitePress 기반 4개 국어 인터랙티브 사용 설명서와 4개 국어 README(`README.md`, `README.en.md`, `README.ja.md`, `README.ko.md`)를 공개했습니다.

---

## v0.7.0 (2026-12-09)

### ✨ 새 기능
- **무음 자동 업데이트, 백그라운드 확인 및 업데이트 후 「새로운 기능」 팝업**:
  - Windows 업데이터를 `quiet` 무음 설치 모드로 업그레이드하고 `currentUser` 사용자 단위 설치로 고정해 설치 마법사를 클릭할 필요 없이 자동 업데이트됩니다. 재시작 전 저장되지 않은 탭을 자동 확인해 초안 유실을 방지합니다.
  - 데스크톱 앱 실행 3초 후 백그라운드에서 새 버전을 조용히 확인하며(**설정 → 일반**에서 켜고 끌 수 있음), 새 버전이 있으면 상단 바와 시작 화면에 `↑ vX.Y.Z` 배지를 표시합니다. 설정 화면에서 다운로드 진행률 확인, 릴리스 노트 미리보기, 언제든 **「변경 기록 보기」**를 지원합니다.
  - 업그레이드 후 첫 실행 시 **「새로운 기능」** 카드 창이 자동으로 열리며(`v이전 → v최신` 배지와 분류별 변경 목록 표시), **「시작 시 이전 세션 복원」** 옵션을 추가해 워크스페이스와 열려 있던 탭을 자동 복원합니다.
- **로컬 Markdown 이미지 미리보기 및 전체 화면 확대 라이트박스**: Rust 백엔드에 워크스페이스 내부로 격리된 안전한 이미지 읽기 기능(단일 파일 최대 20MB)을 추가했습니다. Markdown 읽기 뷰와 나란히 비교 뷰에서 로컬 상대/절대 경로 이미지를 자동 표시하며, 이미지를 클릭하면 전체 화면 라이트박스에서 마우스 휠, `+/-`, `0`, 더블 클릭으로 `50%–400%` 사이를 매끄럽게 확대·축소할 수 있습니다.
- **멀티 포맷 문서 내보내기 및 서식 있는 텍스트 복사**: 상단 `⋯` 문서 메뉴에 **「내보내기 및 공유」** 그룹을 추가했습니다. 전용 `@media print` 스타일이 적용된 인쇄/PDF 내보내기, 테마와 이미지를 자동 포함한 단독 오프라인 HTML 내보내기, 문서·메신저·메일 클라이언트에 바로 붙여넣을 수 있는 **서식 있는 텍스트로 복사**를 지원합니다.
- **Markdown 클릭형 작업 목록 및 YAML Frontmatter 카드**: 읽기 모드에서 `- [ ]` / `- [x]` 작업 체크박스를 직접 클릭해 토글하고 원본 소스에 정확히 반영합니다. 문서 상단의 YAML Frontmatter는 접이식 **문서 속성** 메타데이터 카드로 자동 렌더링되며 목차 추출을 방해하지 않습니다.
- **Markdown 작성 단축키 및 클립보드 스크린샷 자동 저장**: 소스 편집기에 `Ctrl+B`(굵게), `Ctrl+I`(기울임), `Ctrl+K`(링크), `Ctrl+Shift+X`(취소선), `` Ctrl+` ``(인라인 코드), `Tab / Shift+Tab` 다중 줄 들여쓰기 및 Enter 키 기반 순서/비순서/작업 목록 자동 이어쓰기를 추가했습니다. `Ctrl+V`로 클립보드 스크린샷을 붙여넣으면 `./assets/image-*.png`로 자동 저장하고 Markdown 이미지 문법을 삽입합니다.
- **Windows 시스템 파일 연결**: 설치 프로그램이 `.md`, `.json`, `.csv`, `.txt` 파일 연결을 자동 등록해 Windows 파일 탐색기에서 **연결 프로그램** 또는 더블 클릭으로 바로 Folio에서 열 수 있습니다.
- **즐겨찾기, 파일 탐색기 표시 및 경로 복사**: 파일 트리 우클릭 메뉴와 탭 우클릭 메뉴에 **「파일 탐색기에서 표시」**, **「전체 경로 복사」**, **「상대 경로 복사」**, **「즐겨찾기 추가 / 해제」**를 추가했습니다. 사이드바 상단에 접이식 **「즐겨찾기」** 영역을 제공하며 파일 이름 변경·삭제 시 자동으로 동기화합니다.
- **JSON / CSV 경량 데이터 분석 및 내보내기**:
  - CSV 테이블에 하단 실시간 열 통계 바(필터링된 행 수, 값 있음, 고유값 및 숫자 열의 합계 / 평균 / 최솟값 / 최댓값)와 **필터링된 결과만 CSV로 내보내기** 기능을 추가했습니다.
  - JSON 트리 뷰에서 실시간 **JSONPath 쿼리**(예: `$.items[*].name`)와 일치 결과 바를 지원하며, JSON 객체 배열을 원클릭으로 CSV로 내보낼 수 있습니다.

### 🎨 사용성 및 시각 개선
- **사이드바 및 Markdown 목차 부드러운 드로어 애니메이션**: 접기/펼치기 시 이중 고정 내부 너비 드로어로 텍스트 줄바꿈 흔들림 없이 부드럽게 전환되며, 너비 드래그 조절 시에는 즉시 무지연 모드로 전환됩니다. 시스템의 **동작 줄이기(`prefers-reduced-motion`)** 설정을 완전 준수합니다.
- **세그먼트 컨트롤 리퀴드 슬라이더**: 상단 보기 모드, 시작 화면 형식 전환, 필터 바, 설정 화면 테마·언어 등 총 8곳의 세그먼트 컨트롤을 GPU 가속 슬라이딩 인디케이터로 업그레이드했습니다.
- **버튼 시맨틱 미세 인터랙션 및 방향성 팝오버 등장 모션**: 설정, 추가, 뒤로/앞으로, 사이드바 전환, 즐겨찾기, 창 고정, 위치 표시, 코드 복사 완료 버튼에 가벼운 GPU `transform` 모션을 적용했으며, 메인 메뉴·`⋯` 메뉴·우클릭 메뉴·찾기 바·`Ctrl+P`·`Ctrl+Shift+F`·중앙 모달이 기준 앵커 방향에 맞춰 자연스럽게 열립니다.
- **테마 전환 부드러운 트랜지션 및 탭 경량 등장 모션**: 퓨어 화이트 / 웜 페이퍼 / 딥 다크 테마 전환 시 전체 UI가 240ms 동안 부드럽게 전환되며(유휴 시 성능 부담 0), 새 탭 생성 및 문서 전환 시 CodeMirror / AG Grid 인스턴스를 재마운트하지 않으면서 가벼운 등장 효과를 제공합니다.
- **Markdown 상단 읽기 진행 바**: 긴 문서 읽기 영역 상단에 `2px` 테마색 그라데이션 진행 선을 추가했습니다. `transform: scaleX`로 직접 구동해 스크롤 중 React 리렌더링이 발생하지 않으며 짧은 문서와 인쇄 시에는 자동 숨김 처리됩니다.
- **시작 화면 순차 등장 및 스크롤바 자동 페이드 아웃**: 시작 화면 카드와 최근 열었던 항목에 절제된 순차 등장과 호버 입체감을 더했으며, 주요 읽기 영역·사이드바·모달의 스크롤바는 정지 상태에서 투명하게 숨겨졌다가 마우스를 올리면 부드럽게 나타납니다.

### 🐛 버그 수정
- Markdown 읽기 모드에서 외부 `http/https/mailto` 링크를 클릭할 때 데스크톱 앱 창 자체가 이동하던 문제를 수정해 시스템 기본 브라우저로 안전하게 열도록 변경했으며, `#제목` 문서 내 앵커의 부드러운 스크롤 이동을 지원합니다.
- 클립보드 스크린샷을 비동기 저장하는 도중 탭을 빠르게 전환할 때 이미지 링크가 다른 문서에 삽입될 수 있던 경합(race condition) 문제를 수정했습니다.
- IME(한글/중국어/일본어 입력기) 조합 확정 시 Enter 키로 인해 Markdown 목록 자동 이어쓰기가 오작동하던 문제를 수정했습니다.
- CSV 테이블에서 상단 빠른 필터를 적용했을 때 하단 열 통계 바가 필터링 결과에 맞춰 즉시 갱신되지 않던 문제를 수정했습니다.
- 시작 시 이전 세션을 자동 복원하는 도중 수동으로 워크스페이스를 전환할 때 발생할 수 있던 비동기 경합 문제와 삭제된 파일 탭이 정리되지 않던 문제를 수정했습니다.
- 이미지 전체 화면 라이트박스에서 마우스 휠 확대 시 패시브 이벤트 리스너 경고가 발생하던 문제를 수정했습니다.
- Windows 로컬 개발 환경에서 `vite.config.ts` 주소 바인딩 및 `tsc -b` 잔여 `vite.config.js` 충돌 문제를 수정하고, Rust 비테스트 빌드의 `dead_code` 경고를 정리했습니다.

---

## v0.6.0 (2026-12-07)

### ✨ 새 기능
- **실시간 파일 감시 및 안전한 핫 리로드**: Rust `notify` 기반으로 현재 워크스페이스의 변경을 실시간 감시합니다(디바운싱 및 임시 파일 필터링 포함). 변경 사항이 없는 탭은 외부 수정 시 자동 새로고침되며, 저장되지 않은 탭이나 외부에서 삭제된 파일은 상단 보호 알림 바를 표시해 디스크에서 다시 불러오거나 현재 내용을 유지할 수 있습니다.
- **페이지 너비 설정 및 상단 `⋯` 문서 메뉴**: 상단 바에 `⋯` 문서 메뉴를 추가해 3단계 시각화 페이지 너비 카드(기본 / 넓게 / 전체)를 제공하며, 실시간 본문 재배치와 **설정 → 모양** 간 양방향 영구 동기화를 지원합니다.
- **찾기 및 바꾸기 전면 개편**:
  - `Ctrl+F` / `Ctrl+H`를 캔버스 우측 상단 경량 플로팅 찾기·바꾸기 바로 업그레이드해 Markdown **읽기 모드 본문 직접 하이라이트 및 스크롤 이동**, 대/소문자 구분(`Aa`), 정규식(`.*`), 단일 바꾸기 및 모두 바꾸기를 지원합니다.
  - `Ctrl+Shift+F` 워크스페이스 전체 검색을 **「왼쪽 파일별 접이식 그룹 + 오른쪽 실시간 문맥 미리보기」** 2단 모달로 개편했습니다. 긴 줄은 일치 단어 중심으로 자동 발췌하며 `Aa` / `.*`, `MD / JSON / CSV / TXT` 유형 필터, 직전 검색어 유지를 지원합니다.
- **Markdown 읽기 경험 업그레이드**: 지연 로드 기반 **Mermaid 다이어그램 렌더링**(3가지 테마 동기화, 다이어그램/원본 전환 및 복사), **KaTeX 수학 수식**(인라인 `$...$` 및 블록 `$$...$$`), **코드 블록 구문 강조**(퓨어 화이트 / 웜 페이퍼 / 딥 다크 전용 팔레트), **목차 스크롤 추적(Scroll Spy)**을 지원합니다.
- **본문 단독 확대/축소 및 항상 위에 고정**: `Ctrl+=` / `Ctrl+-` / `Ctrl+0`과 `⋯` 메뉴로 본문만 독립적으로 확대·축소(`70%–180%`, 사이드바와 상단 바는 크기 유지)할 수 있으며 상태 표시줄 배지 클릭으로 즉시 초기화됩니다. `⋯` 메뉴에 **「항상 위에 고정」** 스위치와 상단 바 고정 핀 표시를 추가했습니다.
- **시스템 휴지통으로 안전 삭제**: 파일 및 폴더 삭제 시 `trash` 크레이트를 통해 OS 휴지통으로 이동하도록 변경해 실수로 삭제해도 복원할 수 있습니다.
- **컨텍스트 인식 디렉터리 무시 및 `.gitignore` 해석**: 코드 프로젝트 매니페스트(`package.json`, `Cargo.toml`, `pom.xml` 등)가 같은 위치에 있는 경우에만 `build` / `dist` / `target` / `out`을 숨겨 일반 노트 폴더를 가리지 않으며, 계층적 `.gitignore`(와일드카드, 디렉터리 규칙, 루트 고정 경로, `!` 예외 규칙)를 지원합니다.
- **탭 및 키보드 효율 강화**: `Ctrl+Shift+T` 닫은 탭 다시 열기(탭 우클릭 메뉴 연동), `Ctrl+1–9` 탭 번호 이동, 사이드바 파일 트리 전체 키보드 탐색(`↑/↓/←/→/Enter/F2/Delete`), `Ctrl+/` 단축키 안내 패널을 추가했습니다.
- **`Ctrl+P` 빠른 파일 전환**: 영문 퍼지 부분 일치, 중국어 병음 초성 및 전체 병음 하이라이트 검색(`pinyin-pro`), 최근 방문 우선 정렬을 지원합니다.
- **CJK/영문·숫자 자동 띄어쓰기**: 상단 `⋯` 메뉴에서 원클릭으로 Markdown 및 일반 텍스트의 CJK 문자와 영문·숫자 사이 공백을 정리하며, Frontmatter·코드 블록·인라인 코드·수식·URL은 자동으로 보호합니다.

### 🎨 사용성 및 시각 개선
- **Sonner 스타일 스택형 Toast 알림**: 잘리기 쉬웠던 기존 상단 텍스트 배지를 우측 하단 경량 스택 알림으로 교체해 `info / success / warning` 아이콘, 동일 알림 제자리 갱신, 클릭 닫기를 지원합니다.
- **팝오버 입체 레이어 정교화**: 모든 드롭다운 메뉴, 우클릭 메뉴, 찾기 바, 모달에 `0.5px` 미세 테두리와 다층 환경 그림자를 적용하고 3가지 테마에 맞췄습니다.

### 🐛 버그 수정
- 라이트 및 웜 페이퍼 테마에서 검색 결과 선택 상태가 모달 배경색과 같아 보이지 않던 스타일 문제를 수정했습니다.
- 파일 전환 시 `onDragDropEvent`가 중복 등록되거나 `onResized`에 해제 가드가 없어 네이티브 이벤트 리스너가 누수되던 문제를 수정했습니다.
- Windows 환경에서 `rename_workspace_entry`, `startup_file`, `resolve_drop_path`가 `\\?\` 장경로 접두사를 노출하던 문제와 대/소문자 및 UNC 경로에서 `watcher` 무시 규칙이 누락되던 결함을 수정했습니다.
- React 18 StrictMode에서 나란히 비교 「좌우 바꾸기」 및 탭 열기/닫기 시 중첩 `setState` 부작용이 발생하던 문제를 수정했습니다.
- 전체 프로젝트 검색, 폴더 스캔, 파일 열기 시 비동기 응답 순서 역전으로 덮어써지던 경합 문제와 확인 모달 표시 중 배경 단축키가 동작하거나 모달이 이중으로 겹치던 문제를 수정했습니다.
- 폴더 이름을 바꾸거나 삭제할 때 내부에 열려 있던 탭 상태를 검증·동기화하지 않던 문제를 수정했습니다.
- WebView2 환경에서 `<textarea>` 텍스트를 선택한 채 `Ctrl+F`를 눌러도 선택 영역이 자동 입력되지 않던 문제, 입력창 포커스 해제 후 `Escape`로 찾기 바가 닫히지 않던 문제, 정규식 다중 줄 앵커(`^`/`$`) 및 후방 탐색(lookbehind) 바꾸기 실패 문제를 수정했습니다.

---

## v0.5.0 (2026-11-29)

### ✨ 새 기능
- 탭 우클릭 메뉴(나란히 비교, 현재 탭 닫기, 다른 탭 닫기, 모든 탭 닫기)와 마우스 휠 클릭 탭 닫기를 추가했습니다.
- Chrome 스타일 **「나란히 비교」** 2단 읽기 모드를 추가했습니다(좌우 바꾸기 및 스크롤 동기화 지원, 비교 중에는 편집·분할 버튼 비활성화).

---

## v0.4.1 (2026-11-29)

### 🐛 버그 수정 및 개선
- Tauri v2에서 `onCloseRequested` 등록 후 `core:window:allow-destroy` 권한 누락으로 오른쪽 상단 창 닫기 버튼이 반응하지 않던 문제를 수정했습니다.
- Windows 프로그램 관리 목록 및 설치 프로그램의 앱 설명을 경량 Markdown·텍스트·CSV·JSON 리더에 맞게 갱신했습니다.

---

## v0.4.0 (2026-11-29)

### ✨ 새 기능
- 브랜드 명칭을 **Folio**로 개편하고 새로운 모던 리본 `F` 아이콘을 적용했으며, 이전 버전의 로컬 설정 호환성을 유지했습니다.
- 시작 시 및 시작 화면에서 최근 열었던 폴더의 실제 존재 여부를 자동 확인해 삭제된 경로를 정리하고 존재하지 않는 폴더 열기를 방지합니다.
