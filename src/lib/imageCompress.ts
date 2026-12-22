export interface ImageCompressOptions {
  maxWidth?: number;
  quality?: number;
}

export interface ImageCompressResult {
  base64Data: string;
  ext: string;
  compressed: boolean;
  savedBytes: number;
}

const SKIP_COMPRESS_EXTS = new Set(["gif", "svg", "ico"]);
const MAX_WEBP_DIMENSION = 16_383;
const MAX_CANVAS_PIXELS = 33_554_432; // 32 MP ceiling to avoid blank canvas / OOM on ultra-tall captures

function mimeForExt(ext: string): string {
  const lower = ext.toLowerCase();
  if (lower === "jpg" || lower === "jpeg") return "image/jpeg";
  if (lower === "webp") return "image/webp";
  if (lower === "avif") return "image/avif";
  if (lower === "bmp") return "image/bmp";
  return "image/png";
}

function decodeLeadingBase64Bytes(b64: string, maxChars = 65_536): Uint8Array | null {
  if (typeof atob !== "function") return null;
  const cleaned = b64.replace(/\s+/g, "");
  if (!cleaned) return null;
  const takeLen = Math.min(cleaned.length, maxChars);
  const alignedLen = takeLen - (takeLen % 4);
  if (alignedLen < 4) return null;
  try {
    const bin = atob(cleaned.slice(0, alignedLen));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function readAsciiFourCC(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset],
    bytes[offset + 1],
    bytes[offset + 2],
    bytes[offset + 3],
  );
}

/**
 * Inspects PNG (acTL chunk before IDAT) and WebP (VP8X animation flag or ANIM chunk)
 * headers so animated APNG / animated WebP files are never flattened to a single static frame.
 */
export function isAnimatedBase64Image(base64Data: string, ext: string): boolean {
  const lower = ext.toLowerCase();
  if (lower === "gif") return true;
  if (lower !== "png" && lower !== "webp") return false;
  const bytes = decodeLeadingBase64Bytes(base64Data);
  if (!bytes || bytes.length < 16) return false;

  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    let pos = 8;
    while (pos + 8 <= bytes.length) {
      const chunkLen =
        ((bytes[pos] << 24) |
          (bytes[pos + 1] << 16) |
          (bytes[pos + 2] << 8) |
          bytes[pos + 3]) >>>
        0;
      const chunkType = readAsciiFourCC(bytes, pos + 4);
      if (chunkType === "acTL") return true;
      if (chunkType === "IDAT" || chunkType === "IEND") return false;
      const nextPos = pos + 12 + chunkLen;
      if (nextPos <= pos) break;
      pos = nextPos;
    }
    return false;
  }

  // RIFF....WEBP container
  if (
    readAsciiFourCC(bytes, 0) === "RIFF" &&
    readAsciiFourCC(bytes, 8) === "WEBP"
  ) {
    let pos = 12;
    while (pos + 8 <= bytes.length) {
      const chunkType = readAsciiFourCC(bytes, pos);
      const chunkSize =
        (bytes[pos + 4] |
          (bytes[pos + 5] << 8) |
          (bytes[pos + 6] << 16) |
          (bytes[pos + 7] << 24)) >>>
        0;
      if (chunkType === "ANIM") return true;
      if (chunkType === "VP8X" && pos + 9 <= bytes.length) {
        if ((bytes[pos + 8] & 0x02) !== 0) return true;
      }
      const paddedSize = chunkSize + (chunkSize & 1);
      const nextPos = pos + 8 + paddedSize;
      if (nextPos <= pos) break;
      pos = nextPos;
    }
  }
  return false;
}

function estimateBase64Bytes(b64: string): number {
  const cleaned = b64.replace(/\s+/g, "");
  const padding = cleaned.endsWith("==") ? 2 : cleaned.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((cleaned.length * 3) / 4) - padding);
}

/**
 * Compresses a pasted raster image to WebP via offscreen HTMLCanvasElement.
 * Falls back cleanly to the original payload if WebP encoding is unavailable
 * or does not yield a smaller file.
 */
export async function compressBase64ImageToWebp(
  base64Data: string,
  ext: string,
  options?: ImageCompressOptions,
): Promise<ImageCompressResult> {
  const lowerExt = ext.toLowerCase();
  if (
    SKIP_COMPRESS_EXTS.has(lowerExt) ||
    isAnimatedBase64Image(base64Data, lowerExt) ||
    typeof document === "undefined" ||
    typeof Image === "undefined"
  ) {
    return { base64Data, ext, compressed: false, savedBytes: 0 };
  }

  const maxWidth = options?.maxWidth ?? 1920;
  const quality = options?.quality ?? 0.85;
  const dataUrl = `data:${mimeForExt(lowerExt)};base64,${base64Data}`;

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      const timer = window.setTimeout(() => reject(new Error("timeout")), 5000);
      el.onload = () => {
        window.clearTimeout(timer);
        resolve(el);
      };
      el.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error("load failed"));
      };
      el.src = dataUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (srcW <= 0 || srcH <= 0) {
      return { base64Data, ext, compressed: false, savedBytes: 0 };
    }

    const scale = srcW > maxWidth ? maxWidth / srcW : 1;
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));
    if (
      dstW > MAX_WEBP_DIMENSION ||
      dstH > MAX_WEBP_DIMENSION ||
      dstW * dstH > MAX_CANVAS_PIXELS
    ) {
      return { base64Data, ext, compressed: false, savedBytes: 0 };
    }

    const canvas = document.createElement("canvas");
    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return { base64Data, ext, compressed: false, savedBytes: 0 };
    }
    ctx.drawImage(img, 0, 0, dstW, dstH);

    const encoded = canvas.toDataURL("image/webp", quality);
    const prefix = "data:image/webp;base64,";
    if (!encoded.startsWith(prefix)) {
      return { base64Data, ext, compressed: false, savedBytes: 0 };
    }
    const nextBase64 = encoded.slice(prefix.length);
    const origBytes = estimateBase64Bytes(base64Data);
    const nextBytes = estimateBase64Bytes(nextBase64);

    if (nextBytes === 0 || nextBytes >= origBytes) {
      return { base64Data, ext, compressed: false, savedBytes: 0 };
    }

    return {
      base64Data: nextBase64,
      ext: "webp",
      compressed: true,
      savedBytes: origBytes - nextBytes,
    };
  } catch {
    return { base64Data, ext, compressed: false, savedBytes: 0 };
  }
}
