export type ShortcutInput = Pick<
  KeyboardEvent,
  "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey"
>;

const IGNORED_SHORTCUT_KEYS = new Set([
  "Control",
  "Shift",
  "Alt",
  "Meta",
  "AltGraph",
  "Process",
  "Dead",
  "Unidentified",
  "CapsLock",
  "NumLock",
  "ScrollLock",
]);

function normalizeKeyToken(rawKey: string): string {
  if (rawKey === " ") return "Space";
  return rawKey.length === 1 ? rawKey.toUpperCase() : rawKey;
}

export function normaliseShortcut(input: ShortcutInput): string {
  const parts: string[] = [];
  if (input.ctrlKey || input.metaKey) parts.push("Ctrl");
  if (input.shiftKey) parts.push("Shift");
  if (input.altKey) parts.push("Alt");
  const key = normalizeKeyToken(input.key);
  if (key && !IGNORED_SHORTCUT_KEYS.has(key)) {
    parts.push(key);
  }
  return parts.join("+");
}

export function canRecordShortcut(input: ShortcutInput): boolean {
  if (!input.key || IGNORED_SHORTCUT_KEYS.has(input.key)) return false;
  const key = normalizeKeyToken(input.key);
  if (/^F(?:[1-9]|1\d|2[0-4])$/.test(key)) return true;
  return input.ctrlKey || input.metaKey || input.altKey;
}
