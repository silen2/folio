export const LARGE_FILE_WARN_BYTES = 2 * 1024 * 1024; // 2 MB
export const LARGE_FILE_FAST_BYTES = 5 * 1024 * 1024; // 5 MB

export type LargeFileTier = "normal" | "large" | "huge";

export interface LargeFileGuardState {
  tier: LargeFileTier;
  byteSize: number;
  fastModeActive: boolean;
  formattedSize: string;
}

export function estimateUtf8Bytes(text: string): number {
  if (!text) return 0;
  // Fast UTF-8 byte estimate avoiding allocating a full Uint8Array on huge strings
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 < text.length) {
        const next = text.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          bytes += 4;
          i += 1;
          continue;
        }
      }
      // Unpaired high surrogate encodes as U+FFFD replacement char (3 UTF-8 bytes) without skipping next char
      bytes += 3;
    } else bytes += 3;
  }
  return bytes;
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function evaluateLargeFileGuard(
  byteSize: number,
  override?: boolean,
): LargeFileGuardState {
  const safeBytes = Math.max(0, Math.floor(byteSize || 0));
  const tier: LargeFileTier =
    safeBytes >= LARGE_FILE_FAST_BYTES
      ? "huge"
      : safeBytes >= LARGE_FILE_WARN_BYTES
        ? "large"
        : "normal";

  const fastModeActive =
    tier === "huge" ? override !== true : tier === "large" ? override === false : false;

  return {
    tier,
    byteSize: safeBytes,
    fastModeActive,
    formattedSize: formatByteSize(safeBytes),
  };
}
