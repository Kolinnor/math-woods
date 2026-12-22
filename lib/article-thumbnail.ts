import sharp from "sharp";
import { CONTENT_LIMITS } from "./content-limits.ts";

// Keep only a small, re-encoded image behind the article's own access checks.
// The general upload service would make the original accessible by public URL.
const articleImageTypes = ["image/jpeg", "image/png", "image/webp", "image/avif"];

export async function makeArticleThumbnail(file: File) {
  if (!file.size || file.size > CONTENT_LIMITS.articleImageBytes || !articleImageTypes.includes(file.type)) {
    throw new Error("Invalid exploration image");
  }
  const input = sharp(Buffer.from(await file.arrayBuffer()), { animated: false, limitInputPixels: 25_000_000 });
  const { format } = await input.metadata();
  if (format !== (file.type === "image/avif" ? "heif" : file.type.slice(6))) {
    throw new Error("Unexpected exploration image format");
  }
  const bytes = await input.rotate().resize(384, 288, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82 }).toBuffer();
  return "data:image/webp;base64," + bytes.toString("base64");
}
