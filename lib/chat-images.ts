import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import {
  CHAT_IMAGE_MAX_DIMENSION,
  CHAT_IMAGE_MAX_INPUT_BYTES,
  CHAT_IMAGE_MAX_OUTPUT_BYTES
} from "@/lib/chat-image-config";
import {
  buildChatImageObjectKey,
  createPresignedImageDelete,
  createPresignedImageUpload,
  getChatImageStorageConfig,
  PRIVATE_IMAGE_CACHE_CONTROL,
  type ImageStorageConfig
} from "@/lib/image-storage";

const CHAT_IMAGE_ALLOWED_FORMATS = new Set(["jpeg", "png", "webp"]);

export { CHAT_IMAGE_ROLLING_WINDOW_MS } from "@/lib/chat-image-config";

export type StoredChatImage = {
  key: string;
  width: number;
  height: number;
  bytes: number;
};

export async function storeChatImage(userId: number, image: File): Promise<StoredChatImage> {
  if (image.size <= 0 || image.size > CHAT_IMAGE_MAX_INPUT_BYTES) {
    throw new Error("Choose a JPEG, PNG, or WebP image smaller than 5 MB.");
  }

  const source = Buffer.from(await image.arrayBuffer());
  const input = sharp(source, { animated: false, limitInputPixels: 25_000_000 });
  const metadata = await input.metadata();
  if (!metadata.format || !CHAT_IMAGE_ALLOWED_FORMATS.has(metadata.format)) {
    throw new Error("Only JPEG, PNG, and WebP images are supported.");
  }

  let processed = await sharp(source, { animated: false, limitInputPixels: 25_000_000 })
    .rotate()
    .resize(CHAT_IMAGE_MAX_DIMENSION, CHAT_IMAGE_MAX_DIMENSION, {
      fit: "inside",
      withoutEnlargement: true
    })
    .webp({ quality: 82, effort: 4 })
    .toBuffer({ resolveWithObject: true });

  if (processed.data.byteLength > CHAT_IMAGE_MAX_OUTPUT_BYTES) {
    processed = await sharp(source, { animated: false, limitInputPixels: 25_000_000 })
      .rotate()
      .resize(1_600, 1_600, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 70, effort: 4 })
      .toBuffer({ resolveWithObject: true });
  }
  if (
    processed.data.byteLength > CHAT_IMAGE_MAX_OUTPUT_BYTES
    || !processed.info.width
    || !processed.info.height
  ) {
    throw new Error("This image is too complex to compress safely. Try a smaller image.");
  }

  const config = getChatImageStorageConfig();
  if (!config) {
    if (!developmentChatImagesEnabled()) throw new Error("Private chat image storage is not configured.");
    return {
      key: await writeDevelopmentChatImage(processed.data),
      width: processed.info.width,
      height: processed.info.height,
      bytes: processed.data.byteLength
    };
  }
  const key = buildChatImageObjectKey({ userId });
  const upload = createPresignedImageUpload(
    config,
    key,
    "image/webp",
    new Date(),
    PRIVATE_IMAGE_CACHE_CONTROL
  );
  const response = await fetch(upload.url, {
    method: upload.method,
    headers: upload.headers,
    body: Uint8Array.from(processed.data).buffer
  });
  if (!response.ok) throw new Error("Image storage rejected the upload.");

  return {
    key,
    width: processed.info.width,
    height: processed.info.height,
    bytes: processed.data.byteLength
  };
}

export async function deleteStoredChatImage(config: ImageStorageConfig, key: string) {
  if (isDevelopmentChatImageKey(key)) return deleteDevelopmentChatImage(key);
  const deletion = createPresignedImageDelete(config, key);
  const response = await fetch(deletion.url, { method: deletion.method });
  return response.ok || response.status === 404;
}

// Local development has no private bucket: chat images are kept under runtime/ and
// served only through the friend-checked chat image route. Never used in production.
const DEVELOPMENT_CHAT_IMAGE_PREFIX = "dev-chat/";
const developmentChatImageDirectory = () => path.join(process.cwd(), "runtime", "development-images", "chat");

function developmentChatImagesEnabled() {
  return process.env.NODE_ENV === "development";
}

/** Whether the chat image button should be offered: a private bucket, or local development. */
export function chatImagesEnabled() {
  return Boolean(getChatImageStorageConfig()) || developmentChatImagesEnabled();
}

export function isDevelopmentChatImageKey(key: string) {
  return key.startsWith(DEVELOPMENT_CHAT_IMAGE_PREFIX);
}

function developmentChatImagePath(key: string) {
  const filename = key.slice(DEVELOPMENT_CHAT_IMAGE_PREFIX.length);
  if (!/^[0-9a-f-]{36}\.webp$/.test(filename)) return null;
  return path.join(developmentChatImageDirectory(), filename);
}

async function writeDevelopmentChatImage(body: Buffer) {
  const filename = `${randomUUID()}.webp`;
  await mkdir(developmentChatImageDirectory(), { recursive: true });
  await writeFile(path.join(developmentChatImageDirectory(), filename), body, { flag: "wx" });
  return `${DEVELOPMENT_CHAT_IMAGE_PREFIX}${filename}`;
}

export async function readDevelopmentChatImage(key: string) {
  const file = developmentChatImagesEnabled() ? developmentChatImagePath(key) : null;
  if (!file) return null;
  try {
    return await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function deleteDevelopmentChatImage(key: string) {
  const file = developmentChatImagesEnabled() ? developmentChatImagePath(key) : null;
  if (!file) return true;
  await unlink(file).catch(() => undefined);
  return true;
}
