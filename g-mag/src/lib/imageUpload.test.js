import { compressImage, uploadImage } from "./imageUpload";
import { supabase } from "./supabase";

jest.mock("./supabase", () => ({ supabase: { storage: { from: jest.fn() } } }));

const originalImage = window.Image;
const drawImage = jest.fn();
const webp = new Blob(["photo"], { type: "image/webp" });
beforeEach(() => {
  window.Image = class {
    naturalWidth = 800;
    naturalHeight = 2000;
    set src(value) { this.onload(); }
  };
  URL.createObjectURL = jest.fn(() => "blob:photo");
  URL.revokeObjectURL = jest.fn();
  Object.defineProperty(window, "crypto", { configurable: true, value: { randomUUID: () => "unique" } });
  jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage, fillRect: jest.fn() });
  jest.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(callback => callback(webp));
});

afterEach(() => {
  window.Image = originalImage;
  jest.restoreAllMocks();
});

test.each([["avatar", 205, 512, "gmag-avatars"], ["article", 640, 1600, "gmag-article-images"]])(
  "resizes and stores %s with a unique reporter prefix", async (kind, width, height, bucket) => {
    const blob = await compressImage({ type: "image/jpeg" }, kind);
    expect(drawImage).toHaveBeenLastCalledWith(expect.anything(), 0, 0, width, height);
    expect(HTMLCanvasElement.prototype.toBlob).toHaveBeenCalledWith(expect.any(Function), "image/webp", 0.82);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:photo");
    const upload = jest.fn(async () => ({}));
    supabase.storage.from.mockReturnValue({ upload, getPublicUrl: path => ({ data: { publicUrl: "/" + path } }) });
    expect(await uploadImage("writer", blob, kind)).toBe("/writer/unique.webp");
    expect(supabase.storage.from).toHaveBeenCalledWith(bucket);
    expect(upload).toHaveBeenCalledWith("writer/unique.webp", webp, { cacheControl: "31536000", contentType: "image/webp" });
  }
);

test.each(["png", "null", "throw"])("falls back to article JPEG when WebP returns %s", async result => {
  const jpeg = new Blob(["photo"], { type: "image/jpeg" });
  HTMLCanvasElement.prototype.toBlob.mockImplementationOnce(cb => {
    if (result === "throw") throw new Error("unsupported");
    cb(result === "png" ? { type: "image/png", size: 6 * 1024 * 1024 } : null);
  }).mockImplementationOnce(cb => cb(jpeg));
  const blob = await compressImage(webp, "article");
  expect(HTMLCanvasElement.prototype.toBlob).toHaveBeenLastCalledWith(expect.any(Function), "image/jpeg", 0.85);
  const store = jest.fn();
  await uploadImage("writer", blob, "article", store);
  expect(store).toHaveBeenCalledWith("gmag-article-images", "writer/unique.jpg", jpeg);
});

test("uses a PNG extension on unsupported browsers without upscaling", async () => {
  window.Image = class {
    naturalWidth = 100;
    naturalHeight = 50;
    set src(value) { this.onload(); }
  };
  const png = new Blob(["photo"], { type: "image/png" });
  HTMLCanvasElement.prototype.toBlob.mockImplementationOnce(cb => cb(null)).mockImplementationOnce(cb => cb(png));
  const blob = await compressImage(png, "avatar");
  expect(drawImage).toHaveBeenLastCalledWith(expect.anything(), 0, 0, 100, 50);
  const store = jest.fn();
  await uploadImage("writer", blob, "avatar", store);
  expect(store).toHaveBeenCalledWith("gmag-avatars", "writer/unique.png", png);
});

test.each([["avatar", 2], ["article", 5]])("validates input type, output limit and storage prefix for %s", async (kind, mib) => {
  await expect(compressImage({ type: "image/svg+xml" }, kind)).rejects.toThrow("JPEG");
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  HTMLCanvasElement.prototype.toBlob.mockImplementation(cb => cb({ type: "image/webp", size: mib * 1024 * 1024 + 1 }));
  await expect(compressImage(webp, kind)).rejects.toThrow(mib + "MiB");
  await expect(uploadImage("../other", webp, kind)).rejects.toThrow();
});
