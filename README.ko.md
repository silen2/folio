<div align="center">

<img src="./src-tauri/icons/128x128@2x.png" alt="Folio Logo" width="92" height="92" />

# Folio

**로컬 Markdown, JSON, CSV 및 일반 텍스트를 위한 경량 데스크톱 리더 겸 편집기**

Tauri v2 + React + TypeScript 기반 · 즉각 실행 · 정교한 타이포그래피 · 100% 로컬 프라이버시

<p>
  <a href="./README.md">简体中文</a> &nbsp;|&nbsp;
  <a href="./README.en.md">English</a> &nbsp;|&nbsp;
  <a href="./README.ja.md">日本語</a> &nbsp;|&nbsp;
  <strong>한국어</strong>
</p>

<p>
  <a href="https://silen2.github.io/folio/ko/">
    <img src="https://img.shields.io/badge/Docs-한국어%20사용%20설명서-2563eb?style=flat-square" alt="한국어 사용 설명서" />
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
  <a href="https://silen2.github.io/folio/ko/"><strong>온라인 사용 설명서</strong></a> ·
  <a href="https://silen2.github.io/folio/ko/guide/getting-started">빠른 시작</a> ·
  <a href="https://silen2.github.io/folio/ko/reference/shortcuts">단축키 사전</a> ·
  <a href="https://github.com/silen2/folio/releases/latest">최신 버전 다운로드</a> ·
  <a href="https://silen2.github.io/folio/ko/reference/changelog">변경 기록</a>
</p>

</div>

---

## 온라인 사용 설명서

**简体中文 / English / 日本語 / 한국어** 4개 국어를 지원하는 인터랙티브 설명서 사이트: **https://silen2.github.io/folio/ko/**

웹페이지 안에서 바로 체험할 수 있는 **실시간 데스크톱 시뮬레이터**, **45개 단축키 검색 센터**, **JSONPath 온라인 플레이그라운드**와 앱 시작 화면의 **4개 국어 메모리 체험 샌드박스**를 제공합니다.

| 챕터 | 주요 내용 | 바로가기 |
| --- | --- | --- |
| **빠른 시작 및 필수 팁 10선** | 설치, **시작 화면 4개 국어 체험 샌드박스**, Windows 단일 인스턴스·파일 연결, 단일 파일 열기 및 핵심 팁 | [가이드 보기 →](https://silen2.github.io/folio/ko/guide/getting-started) |
| **워크스페이스, 사이드바 및 탭** | `Ctrl+Shift+P` 명령 팔레트, 문서 템플릿, 탭 드래그 정렬·영구 고정, **로컬 히스토리 스냅샷 복원**, 즐겨찾기, 휴지통 삭제, 핫 리로드, 나란히 비교·4형식 Diff 및 병합, 집중 모드(`F11`) | [가이드 보기 →](https://silen2.github.io/folio/ko/guide/workspace-tabs) |
| **검색, 바꾸기 및 빠른 이동** | `Ctrl+P` 퍼지 전환, `Ctrl+G` 줄/열 이동, `Ctrl+F` 단어 일치·선택 영역·지속 하이라이트, `Ctrl+Shift+F` **프로젝트 일괄 바꾸기** | [가이드 보기 →](https://silen2.github.io/folio/ko/guide/search-navigation) |
| **내보내기, 공유 및 모양 설정** | PDF 인쇄, 단독 HTML, **기술 문서·WeChat·Feishu 리치 텍스트 복사**, 3대 테마, 3단계 너비, 본문 확대/축소, 상태 표시줄 줄/열·CRLF/LF 변환, 항상 위에 고정 | [가이드 보기 →](https://silen2.github.io/folio/ko/guide/export-appearance) |
| **인터랙티브 단축키 사전** | 분류 필터 및 키워드 검색을 지원하는 45개 전체 단축키 안내 | [사전 열기 →](https://silen2.github.io/folio/ko/reference/shortcuts) |
| **자동 업데이트, 프록시 및 FAQ** | 백그라운드 확인, 무음 자동 업데이트, 프록시 설정 및 자주 묻는 질문 | [가이드 보기 →](https://silen2.github.io/folio/ko/guide/updates-proxy) |

---

## 4대 문서 형식 핵심 기능

| 형식 | 주요 기능 | 상세 가이드 |
| --- | --- | --- |
| **Markdown (`.md`)** | 읽기 / 분할 / **CodeMirror 6 원본 편집기**(구문 강조·블록 단위 동기 스크롤 및 미리보기 더블클릭 이동·**`/` 슬래시 명령·선택 버블 메뉴·타자기 중앙 스크롤**·이미지 하위 폴더 및 **붙여넣기 이미지 자동 WebP 압축**); **`[[위키링크]]` 자동 완성 및 백링크, 원클릭 `[[TOC]]`, 전체 워크스페이스 문서 점검, 시각적 GFM 표 도구 모음, 플랫폼별 리치 텍스트 복사**; Mermaid 다이어그램(**전용 라이트박스 및 SVG/PNG 내보내기**), KaTeX 수식, GitHub 알림 블록·각주, YAML Frontmatter 카드, `Ctrl+V` 스크린샷 자동 저장 | [Markdown 가이드](https://silen2.github.io/folio/ko/formats/markdown) |
| **JSON (`.json / .jsonc / .jsonl`)** | **원본 / 트리 / 테이블 3-뷰 워크벤치**: **JSONC / JSONL** 네이티브 지원·실시간 구문 진단·**로컬 및 원격 HTTPS `$schema` 검증 / 자동 완성**·Sticky JSONPath·**JSON ⇄ YAML / URL QueryString 변환**·선택 영역 포맷·**400 KB 이상 Web Worker 비동기 파싱**·Redis 언이스케이프·비표준 JSON 복구·**5-in-1 역생성(Java Record / Lombok / JSON Schema / TypeScript / Godot GDScript)**·구조화 JSON Diff 및 **필드 단위 병합**; 트리 배열 순서 변경·요약·칩 표시·인라인 편집·이상 감지·**Godot 대화 트리 ↔ 번역 CSV 연동**; ES `_source` 언래핑 테이블 뷰 | [JSON 가이드](https://silen2.github.io/folio/ko/formats/json) |
| **CSV / Excel (`.csv / .tsv / .xlsx`)** | **SQL / Godot / Excel 프로 워크벤치**: **다중 시트 `.xlsx` 직접 읽기/쓰기 · 원본 수식 `fx` 보기 및 시트 간 Diff**, **8색 레인보우 CSV 텍스트 뷰**, Excel 스타일 수식/셀 편집 바, **열 기준 그룹 집계(Group By + 순수 SVG 막대/원형 차트 및 SVG 내보내기)**, `.tsv` 자동 탭 파싱, 7종 인코딩 변환, **200 KB 이상 Web Worker 및 5만 행 초과 고속 모드**; 열 관리자, Godot BBCode 미리보기, `Ctrl+D` 아래 채우기, 열 너비 기억, Excel 2D 붙여넣기 및 TSV 복사; **Godot 번역 QA 대시보드**; SQL `NULL` 배지·Snowflake ID 보호·`SQL IN (...)` 생성·일괄 정제 및 **SQL / JSON / Markdown / `.xlsx` 내보내기**·분할 비교 「테이블 Diff」 | [CSV 가이드](https://silen2.github.io/folio/ko/formats/csv) |
| **텍스트 & 설정 (`.txt / .log / .yaml / .yml / .toml / .xml / .ini / .cfg / .conf / .properties / .env / .sql`)** | **CodeMirror 6 텍스트·로그·설정 프로 워크벤치**: 로그/YAML/TOML/XML(구문 검증·YAML→JSON·XML 포맷/압축)/INI/ENV/Properties/SQL 자동 구문 강조, `Ctrl+D` 다중 커서 및 `Alt+드래그` 열 블록 편집; **Notepad++급 줄 도구**, **거터 줄 북마크(`Ctrl+F2 / F2`)** 및 `Ctrl+G` 이동; **「분석 / 읽기」 뷰**의 **로그 필터(레벨 필터 + Java 스택 접기 + `Tail -f`)**, 장문 자동 목차 리더, **KV 설정 인라인 편집(Java `\uXXXX` 자동 인코딩/디코딩)** 및 분할 비교 「설정 Diff」 | [텍스트 & 로그 가이드](https://silen2.github.io/folio/ko/formats/plaintext) |

---

## 핵심 설계 철학

- **4개 국어 완벽 지원**: 첫 실행 시 운영체제 언어를 자동 감지하며 데스크톱 앱과 온라인 사용 설명서 모두 **简体中文, English, 日本語, 한국어**를 기본 지원합니다.
- **로컬 우선 및 안전한 샌드박스**: 모든 읽기, 로컬 이미지 로딩, 검색 및 내보내기가 내 PC 안에서만 동작하며 클라우드 업로드나 텔레메트리가 없습니다. 파일 삭제는 OS 휴지통으로 안전하게 이동하며 외부 수정 시 미저장 초안을 보호하면서 자동 새로고침합니다.
- **3가지 읽기 테마와 부드러운 모션**: 퓨어 화이트, 웜 페이퍼, 딥 다크, 시스템 설정 따르기를 매끄럽게 전환하며 서랍식 사이드바/목차, 유체 세그먼트 슬라이더, 호버 표시 스크롤바를 갖추었습니다.
- **방해 없는 자동 무음 업데이트**: 실행 3초 후 백그라운드 확인, 서명 검증, 프록시 지원, 설치 마법사 없는 무음 업데이트 및 업데이트 후 변경 사항 팝업을 제공합니다.

---

## 다운로드 및 설치

- **최신 릴리스 페이지(권장)**: https://github.com/silen2/folio/releases/latest
- **Windows x64 설치 파일(v0.14.1)**: [`Folio_0.14.1_x64-setup.exe`](https://github.com/silen2/folio/releases/download/app-v0.14.1/Folio_0.14.1_x64-setup.exe)
- 관리자 권한 창 없이 빠르게 설치되는 `currentUser` 모드를 사용하며 `.md`, `.json`, `.csv`, `.txt` 파일 연결 및 단일 인스턴스 새 탭 바로 열기를 지원합니다.

> 네트워크 환경상 GitHub 접근에 프록시가 필요하다면 앱의 **환경설정(`Ctrl+,`) → 일반 → 앱 업데이트**에서 「업데이트 프록시(선택 사항)」(예: `http://127.0.0.1:7890`)를 입력하세요.

---

## 로컬 개발 및 빌드

```bash
# 데스크톱 의존성 설치 및 개발 모드 실행
npm install
npm run tauri dev

# 전체 테스트 및 프로덕션 빌드
npm test
npm run build
cargo test --manifest-path src-tauri/Cargo.toml

# Windows NSIS 설치 프로그램 패키징
npm run package:win

# 다국어 문서 사이트(VitePress) 미리보기 및 빌드
npm --prefix docs-site install
npm run docs:dev
npm run docs:build
```

> 구 BetterMD에서 **Folio**로 리브랜딩되었습니다. 전체 변경 기록은 [CHANGELOG.md](./CHANGELOG.md) 또는 [한국어 변경 기록](https://silen2.github.io/folio/ko/reference/changelog)에서 확인할 수 있습니다.
