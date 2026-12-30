export const MAX_UPLOAD_BYTES = 512 * 1024;
export const ALLOWED_IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

export interface PreparedImageUpload {
  file: File;
  compressed: boolean;
  originalBytes: number;
  finalBytes: number;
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

async function decodeImageDimensionsAndSource(
  file: File,
): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; cleanup: () => void }> {
  if (typeof createImageBitmap === "function") {
    const bmp = await createImageBitmap(file);
    return {
      width: bmp.width,
      height: bmp.height,
      draw: (ctx, w, h) => ctx.drawImage(bmp, 0, 0, w, h),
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
 * - Preserves exact aspect ratio (zero distortion).
 * - Automatically compresses large camera images via canvas (which also strips EXIF/GPS metadata).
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
  if (file.size <= maxBytes) {
    return {
      file,
      compressed: false,
      originalBytes: file.size,
      finalBytes: file.size,
    };
  }
  if (typeof document === "undefined") {
    throw new Error("Dung lượng ảnh vượt quá giới hạn 512 KB.");
  }

  const decoded = await decodeImageDimensionsAndSource(file);
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Trình duyệt không hỗ trợ nén ảnh.");

    const maxEdges = [1600, 1280, 1024, 800, 640];
    const qualities = [0.84, 0.72, 0.6, 0.48];
    const targetMimes = ["image/webp", "image/jpeg"];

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
            const compressedFile = new File([blob], `${baseName}.${ext}`, { type: blob.type });
            return {
              file: compressedFile,
              compressed: true,
              originalBytes: file.size,
              finalBytes: compressedFile.size,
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
