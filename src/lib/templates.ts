import type { FileKind } from "../types/workspace";
import type { Locale } from "./i18n";
import { estimateUtf8Bytes } from "./largeFile";

export interface DocumentTemplate {
  id: string;
  name: string;
  kind: FileKind;
  content: string;
  builtin: boolean;
  suggestedExt?: string;
}

export type SaveCustomTemplateResult =
  | { ok: true; template: DocumentTemplate }
  | { ok: false; error: "too-large" | "storage-full" };

const CUSTOM_TEMPLATES_STORAGE_KEY = "folio.custom-templates.v1";
export const MAX_CUSTOM_TEMPLATE_BYTES = 128 * 1024;

export const BUILTIN_DOCUMENT_TEMPLATES: readonly DocumentTemplate[] = [
  // Markdown
  {
    id: "builtin-md-blank",
    name: "空白 Markdown 文档",
    kind: "md",
    content: "",
    builtin: true,
  },
  {
    id: "builtin-md-tech-design",
    name: "技术设计文档",
    kind: "md",
    builtin: true,
    content: `---
title: {{title}}
date: {{date}}
status: draft
---

# {{title}}

## 1. 背景与目标

- 业务背景：
- 核心目标：

## 2. 方案与架构设计

### 2.1 模块划分

### 2.2 数据结构与接口

## 3. 风险评估与回滚预案

- [ ] 性能与边界验证
- [ ] 兼容旧数据与回滚路径
`,
  },
  {
    id: "builtin-md-meeting",
    name: "会议纪要",
    kind: "md",
    builtin: true,
    content: `# {{title}}

- **日期**：{{date}}
- **参会人**：
- **主题**：

## 讨论要点

1. 

## 结论与决议

- 

## 行动项 (Action Items)

- [ ] @负责人 — 任务描述（截止日期）
`,
  },
  {
    id: "builtin-md-weekly",
    name: "工作周报",
    kind: "md",
    builtin: true,
    content: `# {{title}} ({{date}})

## 本周完成

- 

## 进行中

- 

## 下周计划

- 

## 风险与需要协调事项

- 
`,
  },

  // JSON
  {
    id: "builtin-json-blank",
    name: "空白文件",
    kind: "json",
    builtin: true,
    content: "",
  },
  {
    id: "builtin-json-object",
    name: "空白 JSON 对象 ({})",
    kind: "json",
    builtin: true,
    content: "{\n  \n}\n",
  },
  {
    id: "builtin-json-config",
    name: "应用配置模板",
    kind: "json",
    builtin: true,
    content: `{
  "name": "{{title}}",
  "version": "1.0.0",
  "server": {
    "host": "127.0.0.1",
    "port": 8080
  },
  "logging": {
    "level": "info"
  }
}
`,
  },
  {
    id: "builtin-json-array",
    name: "数据列表数组",
    kind: "json",
    builtin: true,
    content: `[
  {
    "id": 1,
    "name": ""
  }
]
`,
  },

  // CSV
  {
    id: "builtin-csv-blank",
    name: "空白表格",
    kind: "csv",
    builtin: true,
    content: "",
  },
  {
    id: "builtin-csv-tasks",
    name: "任务清单表",
    kind: "csv",
    builtin: true,
    content: `id,title,owner,status,priority,due_date
1,示例任务,,todo,medium,{{date}}
`,
  },
  {
    id: "builtin-csv-l10n",
    name: "多语言词条表",
    kind: "csv",
    builtin: true,
    content: `keys,zh,en,ja,ko
UI_CONFIRM,确认,Confirm,確認,확인
UI_CANCEL,取消,Cancel,キャンセル,취소
`,
  },

  // Text / Config
  {
    id: "builtin-text-blank",
    name: "空白纯文本",
    kind: "text",
    builtin: true,
    content: "",
  },
  {
    id: "builtin-text-yaml",
    name: "YAML 服务配置 (.yaml)",
    kind: "text",
    builtin: true,
    suggestedExt: ".yaml",
    content: `# {{title}}
service:
  name: app
  port: 8080
  debug: false
`,
  },
  {
    id: "builtin-text-toml",
    name: "TOML 项目配置 (.toml)",
    kind: "text",
    builtin: true,
    suggestedExt: ".toml",
    content: `# {{title}}
[app]
name = "folio-app"
version = "0.1.0"
debug = false
`,
  },
  {
    id: "builtin-text-env",
    name: "环境变量模板 (.env)",
    kind: "text",
    builtin: true,
    suggestedExt: ".env",
    content: `# {{title}}
APP_ENV=development
PORT=8080
LOG_LEVEL=info
`,
  },
  {
    id: "builtin-text-xml",
    name: "XML 配置文档 (.xml)",
    kind: "text",
    builtin: true,
    suggestedExt: ".xml",
    content: `<?xml version="1.0" encoding="UTF-8"?>
<config name="{{title}}">
  <item key="example" value="true"/>
</config>
`,
  },
];

const LOCALIZED_BUILTIN_CONTENT: Partial<Record<Locale, Record<string, string>>> = {
  "en-US": {
    "builtin-md-tech-design": `---
title: {{title}}
date: {{date}}
status: draft
---

# {{title}}

## 1. Background & Goals

- Context:
- Core Objectives:

## 2. Architecture & Design

### 2.1 Module Breakdown

### 2.2 Data Structures & Interfaces

## 3. Risks & Rollback Plan

- [ ] Performance and edge-case verification
- [ ] Backward compatibility and rollback path
`,
    "builtin-md-meeting": `# {{title}}

- **Date**: {{date}}
- **Attendees**:
- **Topic**:

## Discussion Points

1. 

## Decisions

- 

## Action Items

- [ ] @owner — Task description (Due date)
`,
    "builtin-md-weekly": `# {{title}} ({{date}})

## Completed This Week

- 

## In Progress

- 

## Next Week's Plan

- 

## Risks & Blockers

- 
`,
    "builtin-csv-tasks": `id,title,owner,status,priority,due_date
1,Sample Task,,todo,medium,{{date}}
`,
  },
  "ja-JP": {
    "builtin-md-tech-design": `---
title: {{title}}
date: {{date}}
status: draft
---

# {{title}}

## 1. 背景と目的

- 背景：
- 目的：

## 2. アーキテクチャと設計

### 2.1 モジュール構成

### 2.2 データ構造とインターフェース

## 3. リスク評価とロールバック計画

- [ ] パフォーマンスと境界ケースの検証
- [ ] 既存データ互換性とロールバック手順
`,
    "builtin-md-meeting": `# {{title}}

- **日付**：{{date}}
- **参加者**：
- **議題**：

## 議論ポイント

1. 

## 決定事項

- 

## アクションアイテム

- [ ] @担当者 — タスク内容（期限）
`,
    "builtin-md-weekly": `# {{title}} ({{date}})

## 今週の完了事項

- 

## 進行中

- 

## 来週の予定

- 

## リスク・相談事項

- 
`,
    "builtin-csv-tasks": `id,title,owner,status,priority,due_date
1,サンプルタスク,,todo,medium,{{date}}
`,
  },
  "ko-KR": {
    "builtin-md-tech-design": `---
title: {{title}}
date: {{date}}
status: draft
---

# {{title}}

## 1. 배경 및 목표

- 배경:
- 핵심 목표:

## 2. 아키텍처 및 설계

### 2.1 모듈 구성

### 2.2 데이터 구조 및 인터페이스

## 3. 리스크 및 롤백 계획

- [ ] 성능 및 경계 조건 검증
- [ ] 기존 데이터 호환성 및 롤백 경로
`,
    "builtin-md-meeting": `# {{title}}

- **날짜**: {{date}}
- **참석자**:
- **주제**:

## 논의 사항

1. 

## 결정 사항

- 

## 실행 항목 (Action Items)

- [ ] @담당자 — 작업 설명 (마감일)
`,
    "builtin-md-weekly": `# {{title}} ({{date}})

## 이번 주 완료

- 

## 진행 중

- 

## 다음 주 계획

- 

## 리스크 및 협의 필요 사항

- 
`,
    "builtin-csv-tasks": `id,title,owner,status,priority,due_date
1,예시 작업,,todo,medium,{{date}}
`,
  },
};

export function loadCustomTemplates(storage?: Storage): DocumentTemplate[] {
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
  if (!store) return [];
  try {
    const raw = store.getItem(CUSTOM_TEMPLATES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is DocumentTemplate =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as DocumentTemplate).id === "string" &&
          typeof (item as DocumentTemplate).name === "string" &&
          typeof (item as DocumentTemplate).content === "string" &&
          ["md", "json", "csv", "text"].includes((item as DocumentTemplate).kind),
      )
      .map((item) => ({ ...item, builtin: false }));
  } catch {
    return [];
  }
}

function persistCustomTemplates(list: DocumentTemplate[], storage?: Storage): boolean {
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
  if (!store) return true;
  try {
    store.setItem(CUSTOM_TEMPLATES_STORAGE_KEY, JSON.stringify(list.slice(0, 60)));
    return true;
  } catch {
    return false;
  }
}

export function trySaveCustomTemplate(
  input: { name: string; kind: FileKind; content: string; suggestedExt?: string },
  storage?: Storage,
): SaveCustomTemplateResult {
  if (estimateUtf8Bytes(input.content) > MAX_CUSTOM_TEMPLATE_BYTES) {
    return { ok: false, error: "too-large" };
  }
  const existing = loadCustomTemplates(storage);
  const created: DocumentTemplate = {
    id: `custom-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
    name: input.name.trim(),
    kind: input.kind,
    content: input.content,
    builtin: false,
    ...(input.suggestedExt ? { suggestedExt: input.suggestedExt } : {}),
  };
  const persisted = persistCustomTemplates([created, ...existing], storage);
  if (!persisted) {
    return { ok: false, error: "storage-full" };
  }
  return { ok: true, template: created };
}

export function saveCustomTemplate(
  input: { name: string; kind: FileKind; content: string; suggestedExt?: string },
  storage?: Storage,
): DocumentTemplate {
  const res = trySaveCustomTemplate(input, storage);
  if (res.ok) return res.template;
  throw new Error(res.error);
}

export function deleteCustomTemplate(id: string, storage?: Storage): void {
  const existing = loadCustomTemplates(storage);
  persistCustomTemplates(
    existing.filter((item) => item.id !== id),
    storage,
  );
}

export function getTemplatesForKind(
  kind: FileKind,
  storage?: Storage,
  locale: Locale = "zh-CN",
): DocumentTemplate[] {
  const overrides = LOCALIZED_BUILTIN_CONTENT[locale];
  const builtin = BUILTIN_DOCUMENT_TEMPLATES.filter((t) => t.kind === kind).map((tpl) => {
    const localizedBody = overrides?.[tpl.id];
    return localizedBody !== undefined ? { ...tpl, content: localizedBody } : tpl;
  });
  const custom = loadCustomTemplates(storage).filter((t) => t.kind === kind);
  return [...builtin, ...custom];
}

function escapeXmlAttrText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function escapeJsonStringInner(value: string): string {
  return JSON.stringify(value).slice(1, -1);
}

function formatYamlScalarTitle(value: string): string {
  const singleLine = value.replace(/[\r\n]+/g, " ");
  if (
    !singleLine ||
    /^\s|\s$/.test(singleLine) ||
    /^(?:true|false|null|~)$/i.test(singleLine) ||
    /^[-?:,[\]{}#&*!|>'"%@`]/.test(singleLine) ||
    /:\s|\s#|:$/.test(singleLine) ||
    /["\\]/.test(singleLine)
  ) {
    return JSON.stringify(singleLine);
  }
  return singleLine;
}

const KNOWN_TEMPLATE_EXT_RE =
  /\.(?:md|markdown|json|jsonc|jsonl|ndjson|yaml|yml|toml|xml|svg|csv|tsv|xlsx|txt|log|ini|cfg|conf|properties|env|sql)$/i;

export function renderTemplateContent(
  templateContent: string,
  vars: { title: string; date?: string; format?: "xml" | "json" | "yaml" | "md" | "csv" | "toml" | "env" | "text" },
): string {
  if (!templateContent) return "";
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const dateStr =
    vars.date ?? `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

  const rawTitle = vars.title;
  const lowerTitle = rawTitle.toLowerCase();
  const cleanTitle =
    lowerTitle.startsWith(".env")
      ? rawTitle.trim()
      : rawTitle.replace(KNOWN_TEMPLATE_EXT_RE, "").trim() || rawTitle;

  const sniffedFormat =
    lowerTitle.endsWith(".xml") ||
    lowerTitle.endsWith(".svg") ||
    templateContent.trimStart().startsWith("<?xml")
      ? "xml"
      : lowerTitle.endsWith(".json") ||
          lowerTitle.endsWith(".jsonc") ||
          lowerTitle.endsWith(".jsonl") ||
          lowerTitle.endsWith(".ndjson")
        ? "json"
        : lowerTitle.endsWith(".yaml") || lowerTitle.endsWith(".yml")
          ? "yaml"
          : lowerTitle.endsWith(".md") || lowerTitle.endsWith(".markdown")
            ? "md"
            : lowerTitle.endsWith(".toml")
              ? "toml"
              : lowerTitle.startsWith(".env") || lowerTitle.endsWith(".env")
                ? "env"
                : "text";

  const inferredFormat =
    vars.format && vars.format !== "text" ? vars.format : sniffedFormat;

  let rendered = templateContent;
  if (inferredFormat === "xml") {
    rendered = rendered.replaceAll("{{title}}", escapeXmlAttrText(cleanTitle));
  } else if (inferredFormat === "json") {
    rendered = rendered.replaceAll("{{title}}", escapeJsonStringInner(cleanTitle));
  } else if (inferredFormat === "md" && /^---\r?\n/.test(rendered)) {
    const fmCloseMatch = /\r?\n---(?:\r?\n|$)/.exec(rendered.slice(4));
    const fmEnd = fmCloseMatch ? 4 + fmCloseMatch.index : -1;
    if (fmEnd !== -1) {
      const fm = rendered
        .slice(0, fmEnd)
        .replace(/^(\s*[^#\s][^:\r\n]*:\s*)\{\{title\}\}([ \t]*\r?)$/gm, (_m, p1: string, p2: string) => {
          return `${p1}${formatYamlScalarTitle(cleanTitle)}${p2}`;
        })
        .replaceAll("{{title}}", cleanTitle.replace(/[\r\n]+/g, " "));
      const body = rendered.slice(fmEnd).replaceAll("{{title}}", cleanTitle);
      rendered = fm + body;
    } else {
      rendered = rendered.replaceAll("{{title}}", cleanTitle);
    }
  } else if (inferredFormat === "yaml") {
    rendered = rendered
      .replace(/^(\s*[^#\s][^:\r\n]*:\s*)\{\{title\}\}([ \t]*\r?)$/gm, (_m, p1: string, p2: string) => {
        return `${p1}${formatYamlScalarTitle(cleanTitle)}${p2}`;
      })
      .replaceAll("{{title}}", cleanTitle.replace(/[\r\n]+/g, " "));
  } else if (inferredFormat === "toml" || inferredFormat === "env") {
    rendered = rendered.replaceAll("{{title}}", cleanTitle.replace(/[\r\n]+/g, " "));
  } else {
    rendered = rendered.replaceAll("{{title}}", cleanTitle);
  }

  return rendered.replaceAll("{{date}}", dateStr);
}
