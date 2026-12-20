import type { FileKind } from "../types/workspace";

export interface DocumentTemplate {
  id: string;
  name: string;
  kind: FileKind;
  content: string;
  builtin: boolean;
  suggestedExt?: string;
}

const CUSTOM_TEMPLATES_STORAGE_KEY = "folio.custom-templates.v1";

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
    content: `keys,zh,en,ja
UI_CONFIRM,确认,Confirm,確認
UI_CANCEL,取消,Cancel,キャンセル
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

export function loadCustomTemplates(storage?: Storage): DocumentTemplate[] {
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
  if (!store) return [];
  try {
    const raw = store.getItem(CUSTOM_TEMPLATES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is DocumentTemplate =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as DocumentTemplate).id === "string" &&
        typeof (item as DocumentTemplate).name === "string" &&
        typeof (item as DocumentTemplate).content === "string" &&
        ["md", "json", "csv", "text"].includes((item as DocumentTemplate).kind),
    ).map((item) => ({ ...item, builtin: false }));
  } catch {
    return [];
  }
}

function persistCustomTemplates(list: DocumentTemplate[], storage?: Storage): void {
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
  if (!store) return;
  try {
    store.setItem(CUSTOM_TEMPLATES_STORAGE_KEY, JSON.stringify(list.slice(0, 60)));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function saveCustomTemplate(
  input: { name: string; kind: FileKind; content: string; suggestedExt?: string },
  storage?: Storage,
): DocumentTemplate {
  const existing = loadCustomTemplates(storage);
  const created: DocumentTemplate = {
    id: `custom-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
    name: input.name.trim(),
    kind: input.kind,
    content: input.content,
    builtin: false,
    ...(input.suggestedExt ? { suggestedExt: input.suggestedExt } : {}),
  };
  persistCustomTemplates([created, ...existing], storage);
  return created;
}

export function deleteCustomTemplate(id: string, storage?: Storage): void {
  const existing = loadCustomTemplates(storage);
  persistCustomTemplates(
    existing.filter((item) => item.id !== id),
    storage,
  );
}

export function getTemplatesForKind(kind: FileKind, storage?: Storage): DocumentTemplate[] {
  const builtin = BUILTIN_DOCUMENT_TEMPLATES.filter((t) => t.kind === kind);
  const custom = loadCustomTemplates(storage).filter((t) => t.kind === kind);
  return [...builtin, ...custom];
}

export function renderTemplateContent(
  templateContent: string,
  vars: { title: string; date?: string },
): string {
  if (!templateContent) return "";
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const dateStr =
    vars.date ?? `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const cleanTitle = vars.title.replace(/\.[^.]+$/, "").trim() || vars.title;
  return templateContent
    .replaceAll("{{title}}", cleanTitle)
    .replaceAll("{{date}}", dateStr);
}
