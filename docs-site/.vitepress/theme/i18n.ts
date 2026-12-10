export type DocLang = "zh" | "en" | "ja" | "ko";

export function resolveDocLang(rawLang: string | undefined): DocLang {
  const lower = (rawLang || "").toLowerCase();
  if (lower.startsWith("en")) return "en";
  if (lower.startsWith("ja")) return "ja";
  if (lower.startsWith("ko")) return "ko";
  return "zh";
}

export function routePrefixFor(lang: DocLang): string {
  if (lang === "en") return "/en";
  if (lang === "ja") return "/ja";
  if (lang === "ko") return "/ko";
  return "";
}
