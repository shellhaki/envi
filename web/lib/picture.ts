import { toBase64Url } from "@/lib/password";

const SIZE = 256; // what Envi Auth keeps

// readPicture crops an image file to a small square, so a phone photo uploads quickly, and returns it as base64url.
export async function readPicture(file: File): Promise<string> {
  const image = await createImageBitmap(file).catch(() => null);
  if (!image) throw new Error("Use a PNG, JPEG or WebP picture.");
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const side = Math.min(image.width, image.height);
  canvas.getContext("2d")!.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  image.close();
  // Safari can't write WebP and gives a PNG instead, which is fine here.
  const small = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/webp", 0.9));
  if (!small) throw new Error("We couldn't read that picture. Try another.");
  return toBase64Url(new Uint8Array(await small.arrayBuffer()));
}
