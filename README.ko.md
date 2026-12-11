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

웹페이지 안에서 바로 체험할 수 있는 **실시간 데스크톱 시뮬레이터**, **33개 단축키 검색 센터**, **JSONPath 온라인 플레이그라운드**를 제공합니다.

| 챕터 | 주요 내용 | 바로가기 |
| --- | --- | --- |
| **빠른 시작 및 필수 팁 10선** | 설치, Windows 단일 인스턴스·파일 연결, 시작 화면 단일 파일 열기 및 핵심 팁 | [가이드 보기 →](https://silen2.github.io/folio/ko/guide/getting-started) |
| **워크스페이스, 사이드바 및 탭** | 탭 드래그 정렬·영구 고정, 즐겨찾기, 휴지통 삭제, 핫 리로드, 나란히 비교·텍스트 Diff, 집중 모드(`F11`) | [가이드 보기 →](https://silen2.github.io/folio/ko/guide/workspace-tabs) |
| **검색, 바꾸기 및 빠른 이동** | `Ctrl+P` 퍼지 빠른 전환, `Ctrl+F` 읽기 모드 본문 강조 및 정규식, `Ctrl+Shift+F` 프로젝트 전체 검색 | [가이드 보기 →](https://silen2.github.io/folio/ko/guide/search-navigation) |
| **내보내기, 공유 및 모양 설정** | PDF 인쇄, 단독 HTML, 서식 있는 텍스트 복사, 3대 테마, 3단계 너비, 본문 확대/축소, 선택 글자 수 통계, 항상 위에 고정 | [가이드 보기 →](https://silen2.github.io/folio/ko/guide/export-appearance) |
| **인터랙티브 단축키 사전** | 분류 필터 및 키워드 검색을 지원하는 33개 전체 단축키 안내 | [사전 열기 →](https://silen2.github.io/folio/ko/reference/shortcuts) |
| **자동 업데이트, 프록시 및 FAQ** | 백그라운드 확인, 무음 자동 업데이트, 프록시 설정 및 자주 묻는 질문 | [가이드 보기 →](https://silen2.github.io/folio/ko/guide/updates-proxy) |

---

## 4대 문서 형식 핵심 기능

| 형식 | 주요 기능 | 상세 가이드 |
| --- | --- | --- |
| **Markdown (`.md`)** | 읽기 / 분할 / **CodeMirror 6 원본 편집기**(구문 강조·제목/코드 블록 접기·줄 번호·줄바꿈·서식 도구 모음·실행 취소 보호·양방향 동기화); Mermaid 다이어그램, KaTeX 수식, **GitHub 알림 블록 및 GFM 각주**, YAML Frontmatter 카드, 클릭형 작업 체크박스; `Ctrl+V` 스크린샷 자동 저장, 이미지 라이트박스, 자동 띄어쓰기, Scroll Spy 목차 및 2px 진행 바 | [Markdown 가이드](https://silen2.github.io/folio/ko/formats/markdown) |
| **JSON (`.json`)** | **원본 / 트리 / 테이블 3-뷰 JSON 워크벤치**: 실시간 구문 진단·**외부 `$schema` 검증 / 호버 문서 / 자동 완성**·Sticky JSONPath·Redis 언이스케이프·비표준 JSON 복구·**Java 클래스 생성(Fastjson / Jackson / Lombok)**·**구조화 JSON Diff**; 트리 스마트 요약·타임스탬프/색상/내장 JSON 칩·인라인 비주얼 편집·제로 설정 이상 감지·**Godot 대화 트리 ↔ 번역 CSV 실시간 연동(BBCode 듀얼 모드 및 노드 이동/미리읽기)**; ES `_source` 자동 언래핑 테이블 뷰 및 CSV 내보내기 | [JSON 가이드](https://silen2.github.io/folio/ko/formats/json) |
| **CSV (`.csv`)** | **SQL / Godot / Excel 6대 모듈 CSV 프로 워크벤치**: 네이티브 다중 인코딩 자동 감지·변환(**UTF-8 / UTF-8 BOM / GB18030(GBK) / Shift-JIS / EUC-KR / UTF-16LE**) 및 구분자 전환; 열 관리자(추가/이름 변경/삭제/재배치/표시 숨김/앞 0–3열 고정), **Godot BBCode 실시간 미리보기** 다중 줄 셀 편집기, 표 전용 `Ctrl+Z / Ctrl+Y`, 스마트 ID 증가 행 복제, **Excel 2D 영역 `Ctrl+V` 붙여넣기 및 TSV 복사**; **Godot 번역 검수(QA) 대시보드**(언어별 완료율·누락 번역·중복 키·플레이스홀더 불일치·미닫힘 BBCode·글자 수 초과 감지); SQL `NULL`/`\N` 배지·숫자 우측 정렬·Snowflake 긴 ID 정밀도 보호·일괄 데이터 정제 및 **SQL `INSERT` / `UPDATE` / JSON / Markdown / Excel BOM 내보내기**; 분할 비교의 기본 키/행 번호 정렬 **「테이블 Diff」** | [CSV 가이드](https://silen2.github.io/folio/ko/formats/csv) |
| **일반 텍스트 (`.txt`)** | 방해 없는 고정폭 조판. 글꼴·크기·줄 간격 사용자 지정, 3단계 페이지 너비, 본문 단독 확대/축소, 자동 띄어쓰기 및 정규식 바꾸기 | [일반 텍스트 가이드](https://silen2.github.io/folio/ko/formats/plaintext) |

---

## 핵심 설계 철학

- **4개 국어 완벽 지원**: 첫 실행 시 운영체제 언어를 자동 감지하며 데스크톱 앱과 온라인 사용 설명서 모두 **简体中文, English, 日本語, 한국어**를 기본 지원합니다.
- **로컬 우선 및 안전한 샌드박스**: 모든 읽기, 로컬 이미지 로딩, 검색 및 내보내기가 내 PC 안에서만 동작하며 클라우드 업로드나 텔레메트리가 없습니다. 파일 삭제는 OS 휴지통으로 안전하게 이동하며 외부 수정 시 미저장 초안을 보호하면서 자동 새로고침합니다.
- **3가지 읽기 테마와 부드러운 모션**: 퓨어 화이트, 웜 페이퍼, 딥 다크, 시스템 설정 따르기를 매끄럽게 전환하며 서랍식 사이드바/목차, 유체 세그먼트 슬라이더, 호버 표시 스크롤바를 갖추었습니다.
- **방해 없는 자동 무음 업데이트**: 실행 3초 후 백그라운드 확인, 서명 검증, 프록시 지원, 설치 마법사 없는 무음 업데이트 및 업데이트 후 변경 사항 팝업을 제공합니다.

---

## 다운로드 및 설치

- **최신 릴리스 페이지(권장)**: https://github.com/silen2/folio/releases/latest
- **Windows x64 설치 파일(v0.11.0)**: [`Folio_0.11.0_x64-setup.exe`](https://github.com/silen2/folio/releases/download/app-v0.11.0/Folio_0.11.0_x64-setup.exe)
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
