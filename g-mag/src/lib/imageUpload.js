import { supabase } from "./supabase";
import { requestError } from "./requestError";

const limits = {
  avatar: { bucket: "gmag-avatars", pixels: 512, mib: 2 },
  article: { bucket: "gmag-article-images", pixels: 1600, mib: 5 },
};
const extensions = new Map([["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"]]);

function encode(canvas, type, quality = 0.82) {
  return new Promise(resolve => canvas.toBlob(resolve, type, quality));
}

export async function compressImage(file, kind) {
  const { pixels, mib } = limits[kind];
  if (!extensions.has(file?.type)) throw new Error("JPEG, PNG, WebP 사진만 사용할 수 있습니다.");
  const image = new Image();
  const url = URL.createObjectURL(file);
  try {
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error("사진을 읽을 수 없습니다."));
      image.src = url;
    });
    const scale = Math.min(1, pixels / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    // Unsupported canvas formats normally produce PNG, sometimes null.
    let blob = await encode(canvas, "image/webp").catch(() => null);
    if (blob?.type !== "image/webp" && kind === "article") {
      // JPEG has no alpha channel. Composite transparent areas over white.
      context.globalCompositeOperation = "destination-over";
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      blob = await encode(canvas, "image/jpeg", 0.85);
      if (blob?.type !== "image/jpeg") throw new Error("사진을 JPEG로 변환할 수 없습니다.");
    } else if (!blob) {
      blob = await encode(canvas, "image/png");
    }
    if (!blob?.size || !extensions.has(blob.type)) throw new Error("사진을 변환할 수 없습니다.");
    if (blob.size > mib * 1024 * 1024) throw new Error(`변환한 사진이 ${mib}MiB를 초과합니다. 작은 사진을 선택해 주세요.`);
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function storeImage(bucket, path, blob) {
  const storage = supabase.storage.from(bucket);
  const { error } = await storage.upload(path, blob, { contentType: blob.type, cacheControl: "31536000" });
  if (error) throw new Error(requestError(error, "사진을 업로드하지 못했습니다. 다시 시도해 주세요."));
  return storage.getPublicUrl(path).data.publicUrl;
}

// Keep the encoded blob for local preview until the user saves.
export async function uploadImage(reporterId, blob, kind, store = storeImage) {
  const extension = extensions.get(blob.type);
  const { bucket, mib } = limits[kind];
  if (!/^[a-z0-9_-]+$/i.test(reporterId || "") || !extension || !blob.size || blob.size > mib * 1024 * 1024) {
    throw new Error("사진 형식이나 용량을 확인해 주세요.");
  }
  const path = `${reporterId}/${crypto.randomUUID()}.${extension}`;
  return store(bucket, path, blob);
}
