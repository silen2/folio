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

function mimeForExt(ext: string): string {
  const lower = ext.toLowerCase();
  if (lower === "jpg" || lower === "jpeg") return "image/jpeg";
  if (lower === "webp") return "image/webp";
  if (lower === "bmp") return "image/bmp";
  return "image/png";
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
