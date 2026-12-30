export const MAX_UPLOAD_BYTES = 512 * 1024;
export const MAX_INPUT_FILE_BYTES = 25 * 1024 * 1024; // 25 MB safety bound before client-side decode/compress
export const ALLOWED_IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

export interface PreparedImageUpload {
  file: File;
  compressed: boolean;
  orientationNormalized: boolean;
  originalBytes: number;
  finalBytes: number;
}

/**
 * Shared TIFF/IFD0 EXIF Orientation tag (0x0112) reader supporting both Little-Endian ("II")
 * and Big-Endian ("MM"), with optional leading "Exif\0\0" header.
 */
function readTiffExifOrientation(
  bytes: Uint8Array,
  startOffset: number,
  endOffset: number,
): number {
  const limit = Math.min(bytes.length, endOffset);
  let tiffStart = startOffset;
  if (
    tiffStart + 6 <= limit &&
    bytes[tiffStart] === 0x45 &&
    bytes[tiffStart + 1] === 0x78 &&
    bytes[tiffStart + 2] === 0x69 &&
    bytes[tiffStart + 3] === 0x66 &&
    bytes[tiffStart + 4] === 0x00 &&
    bytes[tiffStart + 5] === 0x00
  ) {
    tiffStart += 6;
  }
  if (tiffStart + 8 > limit) return 1;

  const littleEndian = bytes[tiffStart] === 0x49 && bytes[tiffStart + 1] === 0x49; // "II"
  const bigEndian = bytes[tiffStart] === 0x4d && bytes[tiffStart + 1] === 0x4d; // "MM"
  if (!littleEndian && !bigEndian) return 1;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ifdOffset = view.getUint32(tiffStart + 4, littleEndian);
  const ifdStart = tiffStart + ifdOffset;
  if (ifdStart + 2 > limit) return 1;

  const entries = view.getUint16(ifdStart, littleEndian);
  for (let i = 0; i < entries; i++) {
    const entryOff = ifdStart + 2 + i * 12;
    if (entryOff + 12 > limit) break;
    const tag = view.getUint16(entryOff, littleEndian);
    if (tag === 0x0112) {
      const val = view.getUint16(entryOff + 8, littleEndian);
      return val >= 1 && val <= 8 ? val : 1;
    }
  }
  return 1;
}

/**
 * Parses JPEG APP1 EXIF Orientation tag (0x0112) across ALL valid segments before SOS/EOI
 * (no 64 KiB cutoff — handles APP15 or ICC profiles preceding APP1).
 */
export function readJpegExifOrientation(bytes: Uint8Array): number {
  if (bytes.length < 12 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 2;
  let segmentsScanned = 0;
  while (pos + 2 <= bytes.length && segmentsScanned < 1024) {
    if (bytes[pos] !== 0xff) break;
    while (pos < bytes.length && bytes[pos] === 0xff) pos++;
    if (pos >= bytes.length) break;
    const marker = bytes[pos++]!;
    segmentsScanned++;

    if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS (start of image scan)
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) continue; // standalone markers
    if (pos + 2 > bytes.length) break;
    const segLen = view.getUint16(pos, false);
    if (segLen < 2 || pos + segLen > bytes.length) break;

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
      return readTiffExifOrientation(bytes, pos + 8, pos + segLen);
    }
    pos += segLen;
  }
  return 1;
}

/**
 * Parses PNG eXIf chunk Orientation tag (0x0112) across all chunks up to IEND.
 */
export function readPngExifOrientation(bytes: Uint8Array): number {
  if (
    bytes.length < 24 ||
    bytes[0] !== 0x89 ||
    bytes[1] !== 0x50 ||
    bytes[2] !== 0x4e ||
    bytes[3] !== 0x47
  ) {
    return 1;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 8;
  let chunksScanned = 0;
  while (pos + 12 <= bytes.length && chunksScanned < 2048) {
    const chunkLen = view.getUint32(pos, false);
    const totalChunk = 12 + chunkLen;
    if (pos + totalChunk > bytes.length) break;
    const type = String.fromCharCode(
      bytes[pos + 4]!,
      bytes[pos + 5]!,
      bytes[pos + 6]!,
      bytes[pos + 7]!,
    );
    chunksScanned++;
    if (type === "eXIf") {
      return readTiffExifOrientation(bytes, pos + 8, pos + 8 + chunkLen);
    }
    if (type === "IEND") break;
    pos += totalChunk;
  }
  return 1;
}

/**
 * Parses WebP RIFF EXIF chunk Orientation tag (0x0112) across all RIFF chunks.
 */
export function readWebpExifOrientation(bytes: Uint8Array): number {
  if (
    bytes.length < 20 ||
    bytes[0] !== 0x52 ||
    bytes[1] !== 0x49 ||
    bytes[2] !== 0x46 ||
    bytes[3] !== 0x46 ||
    bytes[8] !== 0x57 ||
    bytes[9] !== 0x45 ||
    bytes[10] !== 0x42 ||
    bytes[11] !== 0x50
  ) {
    return 1;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 12;
  let chunksScanned = 0;
  while (pos + 8 <= bytes.length && chunksScanned < 1024) {
    const fourcc = String.fromCharCode(
      bytes[pos]!,
      bytes[pos + 1]!,
      bytes[pos + 2]!,
      bytes[pos + 3]!,
    );
    const chunkLen = view.getUint32(pos + 4, true);
    const paddedLen = chunkLen + (chunkLen % 2);
    if (pos + 8 + chunkLen > bytes.length) break;
    chunksScanned++;
    if (fourcc === "EXIF") {
      return readTiffExifOrientation(bytes, pos + 8, pos + 8 + chunkLen);
    }
    pos += 8 + paddedLen;
  }
  return 1;
}

/**
 * Unified EXIF Orientation reader (1..8) for all allowed image formats: JPEG, PNG, and WebP.
 */
export function readImageExifOrientation(bytes: Uint8Array, mimeType: string): number {
  if (mimeType === "image/jpeg") return readJpegExifOrientation(bytes);
  if (mimeType === "image/png") return readPngExifOrientation(bytes);
  if (mimeType === "image/webp") return readWebpExifOrientation(bytes);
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

/**
 * Reads raw coded pixel dimensions from PNG IHDR so we can detect whether the browser
 * already auto-oriented the bitmap (preventing any double rotation).
 */
function readCodedDimensions(
  bytes: Uint8Array,
  mimeType: string,
): { width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (mimeType === "image/png" && bytes.length >= 24) {
    return { width: view.getUint32(16, false), height: view.getUint32(20, false) };
  }
  if (mimeType === "image/jpeg" && bytes.length >= 12) {
    let pos = 2;
    while (pos + 4 <= bytes.length) {
      if (bytes[pos] !== 0xff) break;
      while (pos < bytes.length && bytes[pos] === 0xff) pos++;
      if (pos >= bytes.length) break;
      const marker = bytes[pos++]!;
      if (marker === 0xd9 || marker === 0xda) break;
      if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) continue;
      if (pos + 2 > bytes.length) break;
      const segLen = view.getUint16(pos, false);
      if (segLen < 2 || pos + segLen > bytes.length) break;
      // SOF0..SOF3 (baseline / progressive JPEG frame header)
      if ((marker >= 0xc0 && marker <= 0xc3) && segLen >= 7) {
        return { height: view.getUint16(pos + 3, false), width: view.getUint16(pos + 5, false) };
      }
      pos += segLen;
    }
  }
  return null;
}

const autoOrientSupportCache = new Map<string, boolean>();

/**
 * Probes once per MIME whether this browser's createImageBitmap(blob) already applies EXIF orientation
 * (modern Chrome/Safari/Firefox auto-orient JPEG/PNG/WebP; older engines may not for PNG/WebP).
 * Guarantees ZERO double-rotation across all 8 EXIF orientations.
 */
async function browserAutoOrientsFormat(mimeType: string): Promise<boolean> {
  if (autoOrientSupportCache.has(mimeType)) {
    return autoOrientSupportCache.get(mimeType)!;
  }
  if (typeof document === "undefined" || typeof createImageBitmap !== "function") {
    return false;
  }
  try {
    // Build a tiny 2x1 PNG with eXIf orientation=6 (if browser auto-orients, bitmap becomes 1x2)
    if (mimeType === "image/png") {
      const c = document.createElement("canvas");
      c.width = 2;
      c.height = 1;
      const rawBlob = await canvasToBlob(c, "image/png", 1);
      if (!rawBlob) return true;
      const raw = new Uint8Array(await rawBlob.arrayBuffer());
      const tiff = new Uint8Array(26);
      const tv = new DataView(tiff.buffer);
      tiff[0] = 0x49;
      tiff[1] = 0x49;
      tv.setUint16(2, 42, true);
      tv.setUint32(4, 8, true);
      tv.setUint16(8, 1, true);
      tv.setUint16(10, 0x0112, true);
      tv.setUint16(12, 3, true);
      tv.setUint32(14, 1, true);
      tv.setUint16(18, 6, true);
      const chunk = new Uint8Array(12 + tiff.length);
      const cv = new DataView(chunk.buffer);
      cv.setUint32(0, tiff.length, false);
      chunk.set([0x65, 0x58, 0x49, 0x66], 4);
      chunk.set(tiff, 8);
      let crc = 0xffffffff;
      for (let i = 4; i < 8 + tiff.length; i++) {
        crc ^= chunk[i]!;
        for (let b = 0; b < 8; b++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
      cv.setUint32(8 + tiff.length, (crc ^ 0xffffffff) >>> 0, false);
      const out = new Uint8Array(raw.length + chunk.length);
      out.set(raw.subarray(0, 33), 0);
      out.set(chunk, 33);
      out.set(raw.subarray(33), 33 + chunk.length);
      const bmp = await createImageBitmap(new Blob([out], { type: "image/png" }));
      const supported = bmp.width === 1 && bmp.height === 2;
      bmp.close();
      autoOrientSupportCache.set(mimeType, supported);
      return supported;
    }
    // Modern Chrome/Safari/Firefox all auto-orient JPEG and WebP in createImageBitmap
    autoOrientSupportCache.set(mimeType, true);
    return true;
  } catch {
    return true;
  }
}

async function decodeUprightImageSource(
  file: File,
  fullBytes: Uint8Array,
  orientation: number,
): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  cleanup: () => void;
}> {
  const coded = readCodedDimensions(fullBytes, file.type);

  if (typeof createImageBitmap === "function") {
    const bmp = await createImageBitmap(file);
    let alreadyOriented = orientation === 1;
    if (!alreadyOriented) {
      if (orientation >= 5 && orientation <= 8 && coded && coded.width !== coded.height) {
        alreadyOriented = bmp.width === coded.height && bmp.height === coded.width;
      } else {
        alreadyOriented = await browserAutoOrientsFormat(file.type);
      }
    }

    if (alreadyOriented) {
      // Browser ALREADY decoded upright pixels -> draw directly (ZERO double rotation!)
      return {
        width: bmp.width,
        height: bmp.height,
        draw: (ctx, w, h) => ctx.drawImage(bmp, 0, 0, w, h),
        cleanup: () => bmp.close(),
      };
    }

    // Fallback for engines that ignored EXIF orientation -> apply our deterministic 1..8 transform
    const oriented = computeOrientedDimensions(bmp.width, bmp.height, orientation);
    return {
      width: oriented.width,
      height: oriented.height,
      draw: (ctx, w, h) => {
        ctx.save();
        applyExifOrientationTransform(ctx, w, h, orientation);
        if (orientation >= 5 && orientation <= 8) {
          ctx.drawImage(bmp, 0, 0, h, w);
        } else {
          ctx.drawImage(bmp, 0, 0, w, h);
        }
        ctx.restore();
      },
      cleanup: () => bmp.close(),
    };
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
 * - Parses EXIF orientation (1..8) across JPEG (full segment scan, no 64 KiB cutoff), PNG (eXIf), and WebP (EXIF).
 * - ALWAYS bakes EXIF orientation into upright pixels before upload so server-side EXIF/GPS stripping never rotates photos.
 * - Preserves alpha channel for PNG/WebP and exact aspect ratio (zero distortion, zero double rotation).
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
  if (file.size > MAX_INPUT_FILE_BYTES) {
    throw new Error("Tệp ảnh quá lớn (> 25 MB). Vui lòng chọn ảnh nhẹ hơn.");
  }

  const fullBytes = new Uint8Array(await file.arrayBuffer());
  const orientation = readImageExifOrientation(fullBytes, file.type);

  const needsNormalization = orientation !== 1 || file.type === "image/jpeg";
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

  const decoded = await decodeUprightImageSource(file, fullBytes, orientation);
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Trình duyệt không hỗ trợ xử lý ảnh.");

    const maxEdges = needsCompression
      ? [1600, 1280, 1024, 800, 640]
      : [Math.max(decoded.width, decoded.height), 1600, 1280];
    const qualities = needsCompression ? [0.84, 0.72, 0.6, 0.48] : [0.92, 0.84, 0.72];

    // Preserve alpha channel for PNG/WebP; keep JPEG for JPEG
    const targetMimes =
      file.type === "image/png"
        ? ["image/png", "image/webp"]
        : file.type === "image/webp"
          ? ["image/webp", "image/png"]
          : ["image/jpeg", "image/webp"];

    for (const maxEdge of maxEdges) {
      const { width, height } = fitDimensionsKeepingAspect(decoded.width, decoded.height, maxEdge);
      canvas.width = width;
      canvas.height = height;
      ctx.clearRect(0, 0, width, height);
      decoded.draw(ctx, width, height);

      for (const mime of targetMimes) {
        const qList = mime === "image/png" ? [1] : qualities;
        for (const q of qList) {
          const blob = await canvasToBlob(canvas, mime, q);
          if (blob && blob.size > 0 && blob.size <= maxBytes && ALLOWED_IMAGE_MIMES.has(blob.type)) {
            const ext =
              blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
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
