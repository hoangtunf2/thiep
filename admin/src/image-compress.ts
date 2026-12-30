export const MAX_UPLOAD_BYTES = 512 * 1024;
export const ALLOWED_IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

export interface PreparedImageUpload {
  file: File;
  compressed: boolean;
  orientationNormalized: boolean;
  originalBytes: number;
  finalBytes: number;
}

/**
 * Parses JPEG APP1 EXIF Orientation tag (0x0112). Returns 1..8 (defaults to 1 if absent or non-JPEG).
 */
export function readJpegExifOrientation(bytes: Uint8Array): number {
  if (bytes.length < 12 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 2;
  while (pos + 4 <= bytes.length) {
    if (bytes[pos] !== 0xff) break;
    while (pos < bytes.length && bytes[pos] === 0xff) pos++;
    if (pos >= bytes.length) break;
    const marker = bytes[pos++]!;
    if (marker === 0xd9 || marker === 0xda) break;
    if (pos + 2 > bytes.length) break;
    const segLen = view.getUint16(pos, false);
    if (segLen < 2 || pos + segLen > bytes.length) break;

    // APP1 with "Exif\0\0"
    if (
      marker === 0xe1 &&
      segLen >= 16 &&
      bytes[pos + 2] === 0x45 &&
      bytes[pos + 3] === 0x78 &&
      bytes[pos + 4] === 0x69 &&
      bytes[pos + 5] === 0x66 &&
      bytes[pos + 6] === 0x00 &&
      bytes[pos + 7] === 0x00
    ) {
      const tiffStart = pos + 8;
      if (tiffStart + 8 > pos + segLen) return 1;
      const littleEndian =
        bytes[tiffStart] === 0x49 && bytes[tiffStart + 1] === 0x49; // "II"
      const bigEndian =
        bytes[tiffStart] === 0x4d && bytes[tiffStart + 1] === 0x4d; // "MM"
      if (!littleEndian && !bigEndian) return 1;
      const ifdOffset = view.getUint32(tiffStart + 4, littleEndian);
      const ifdStart = tiffStart + ifdOffset;
      if (ifdStart + 2 > pos + segLen) return 1;
      const entries = view.getUint16(ifdStart, littleEndian);
      for (let i = 0; i < entries; i++) {
        const entryOff = ifdStart + 2 + i * 12;
        if (entryOff + 12 > pos + segLen) break;
        const tag = view.getUint16(entryOff, littleEndian);
        if (tag === 0x0112) {
          const val = view.getUint16(entryOff + 8, littleEndian);
          return val >= 1 && val <= 8 ? val : 1;
        }
      }
      return 1;
    }
    pos += segLen;
  }
  return 1;
}

/**
 * Computes upright pixel dimensions after applying EXIF orientation 1..8.
 * Orientations 5, 6, 7, 8 swap width and height.
 */
export function computeOrientedDimensions(
  width: number,
  height: number,
  orientation: number,
): { width: number; height: number } {
  if (orientation >= 5 && orientation <= 8) {
    return { width: height, height: width };
  }
  return { width, height };
}

/**
 * Applies canvas 2D transform matrix for EXIF orientation 1..8 so raw un-oriented pixels
 * draw upright into a canvas of size `computeOrientedDimensions(rawW, rawH, orientation)`.
 */
export function applyExifOrientationTransform(
  ctx: Pick<CanvasRenderingContext2D, "transform">,
  outW: number,
  outH: number,
  orientation: number,
): void {
  switch (orientation) {
    case 2: // flip horizontal
      ctx.transform(-1, 0, 0, 1, outW, 0);
      break;
    case 3: // rotate 180
      ctx.transform(-1, 0, 0, -1, outW, outH);
      break;
    case 4: // flip vertical
      ctx.transform(1, 0, 0, -1, 0, outH);
      break;
    case 5: // transpose
      ctx.transform(0, 1, 1, 0, 0, 0);
      break;
    case 6: // rotate 90 CW
      ctx.transform(0, 1, -1, 0, outW, 0);
      break;
    case 7: // transverse
      ctx.transform(0, -1, -1, 0, outW, outH);
      break;
    case 8: // rotate 270 CW (90 CCW)
      ctx.transform(0, -1, 1, 0, 0, outH);
      break;
    default: // 1 (normal)
      ctx.transform(1, 0, 0, 1, 0, 0);
      break;
  }
}

/**
 * Computes aspect-ratio-preserving target dimensions (never upscales, never stretches).
 */
export function fitDimensionsKeepingAspect(
  width: number,
  height: number,
  maxEdge: number,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 1, height: 1 };
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width, height };
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

async function decodeUprightImageSource(
  file: File,
  orientation: number,
): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  cleanup: () => void;
}> {
  // Prefer createImageBitmap with explicit imageOrientation:"none" + deterministic EXIF transform
  // so orientations 1..8 produce identical upright pixels across Chrome, Safari iPhone, and Firefox.
  if (typeof createImageBitmap === "function") {
    try {
      const rawBmp = await createImageBitmap(file, { imageOrientation: "none" });
      const oriented = computeOrientedDimensions(rawBmp.width, rawBmp.height, orientation);
      return {
        width: oriented.width,
        height: oriented.height,
        draw: (ctx, w, h) => {
          ctx.save();
          applyExifOrientationTransform(ctx, w, h, orientation);
          if (orientation >= 5 && orientation <= 8) {
            ctx.drawImage(rawBmp, 0, 0, h, w);
          } else {
            ctx.drawImage(rawBmp, 0, 0, w, h);
          }
          ctx.restore();
        },
        cleanup: () => rawBmp.close(),
      };
    } catch {
      // Fallback for older browsers not supporting imageOrientation option
      const bmp = await createImageBitmap(file);
      return {
        width: bmp.width,
        height: bmp.height,
        draw: (ctx, w, h) => ctx.drawImage(bmp, 0, 0, w, h),
        cleanup: () => bmp.close(),
      };
    }
  }
  const objUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Không thể đọc dữ liệu ảnh."));
      el.src = objUrl;
    });
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => URL.revokeObjectURL(objUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objUrl);
    throw err;
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), mime, quality));
}

/**
 * Prepares an image file selected from disk or pasted from clipboard for Free-Tier D1 upload (<= 512 KB).
 * - ALWAYS bakes EXIF orientation (1..8) into upright pixels & strips EXIF/GPS for JPEGs even when <= 512 KB,
 *   preventing sideways phone photos after server-side metadata stripping.
 * - Preserves exact aspect ratio (zero distortion) and auto-compresses large photos <= 512 KB.
 */
export async function prepareImageFileForUpload(
  file: File,
  maxBytes = MAX_UPLOAD_BYTES,
): Promise<PreparedImageUpload> {
  if (!ALLOWED_IMAGE_MIMES.has(file.type)) {
    throw new Error("Chỉ hỗ trợ ảnh định dạng JPG, PNG hoặc WebP.");
  }
  if (file.size <= 0) {
    throw new Error("Tệp ảnh trống hoặc không hợp lệ.");
  }

  let orientation = 1;
  if (file.type === "image/jpeg") {
    const headBuf = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
    orientation = readJpegExifOrientation(headBuf);
  }

  const needsNormalization = file.type === "image/jpeg" || orientation !== 1;
  const needsCompression = file.size > maxBytes;

  if (!needsNormalization && !needsCompression) {
    return {
      file,
      compressed: false,
      orientationNormalized: false,
      originalBytes: file.size,
      finalBytes: file.size,
    };
  }
  if (typeof document === "undefined") {
    if (needsCompression) {
      throw new Error("Dung lượng ảnh vượt quá giới hạn 512 KB.");
    }
    return {
      file,
      compressed: false,
      orientationNormalized: false,
      originalBytes: file.size,
      finalBytes: file.size,
    };
  }

  const decoded = await decodeUprightImageSource(file, orientation);
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Trình duyệt không hỗ trợ xử lý ảnh.");

    const maxEdges = needsCompression ? [1600, 1280, 1024, 800, 640] : [Math.max(decoded.width, decoded.height), 1600, 1280];
    const qualities = needsCompression ? [0.84, 0.72, 0.6, 0.48] : [0.92, 0.84, 0.72];
    const targetMimes = file.type === "image/jpeg" ? ["image/jpeg", "image/webp"] : ["image/webp", "image/jpeg"];

    for (const maxEdge of maxEdges) {
      const { width, height } = fitDimensionsKeepingAspect(decoded.width, decoded.height, maxEdge);
      canvas.width = width;
      canvas.height = height;
      ctx.clearRect(0, 0, width, height);
      decoded.draw(ctx, width, height);

      for (const mime of targetMimes) {
        for (const q of qualities) {
          const blob = await canvasToBlob(canvas, mime, q);
          if (blob && blob.size > 0 && blob.size <= maxBytes && ALLOWED_IMAGE_MIMES.has(blob.type)) {
            const ext = blob.type === "image/webp" ? "webp" : "jpg";
            const baseName = (file.name || "photo").replace(/\.[^.]+$/, "");
            const processedFile = new File([blob], `${baseName}.${ext}`, { type: blob.type });
            return {
              file: processedFile,
              compressed: needsCompression || processedFile.size < file.size,
              orientationNormalized: needsNormalization,
              originalBytes: file.size,
              finalBytes: processedFile.size,
            };
          }
        }
      }
    }
    throw new Error("Ảnh quá lớn ngay cả sau khi nén tự động. Vui lòng chọn ảnh nhẹ hơn.");
  } finally {
    decoded.cleanup();
  }
}
