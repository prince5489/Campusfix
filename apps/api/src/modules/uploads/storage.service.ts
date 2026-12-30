import { prisma } from "../../config/prisma.js";
import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { env } from "../../config/env.js";
import { AppError } from "../../config/errors.js";

const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

const ALLOWED_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".pdf"]);

const LOCAL_UPLOAD_ROOT = path.resolve(process.cwd(), "uploads");

let s3Client: S3Client | null = null;
function getS3Client(): S3Client {
  if (!s3Client) {
    s3Client = new S3Client({
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials:
        env.S3_ACCESS_KEY && env.S3_SECRET_KEY
          ? { accessKeyId: env.S3_ACCESS_KEY, secretAccessKey: env.S3_SECRET_KEY }
          : undefined,
    });
  }
  return s3Client;
}

/**
 * Verifies file magic bytes match claimed MIME type so disguised executables are rejected.
 */
export function verifyMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 4) return false;
  if (mimeType === "image/jpeg") {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === "image/png") {
    return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  }
  if (mimeType === "image/webp") {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  if (mimeType === "application/pdf") {
    return buffer.subarray(0, 4).toString("ascii") === "%PDF";
  }
  return false;
}

export function validateUploadFile(file: {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}) {
  const maxBytes = env.MAX_UPLOAD_SIZE_MB * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new AppError(
      "FILE_TOO_LARGE",
      `File exceeds maximum allowed size of ${env.MAX_UPLOAD_SIZE_MB} MB.`,
      400,
    );
  }

  const ext = path.extname(file.originalname).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext) || !ALLOWED_MIME_TYPES.has(file.mimetype)) {
    throw new AppError(
      "INVALID_FILE_TYPE",
      "Only JPEG, PNG, WebP images and PDF files are allowed.",
      400,
    );
  }

  if (!verifyMagicBytes(file.buffer, file.mimetype)) {
    throw new AppError(
      "INVALID_FILE_CONTENT",
      "File content does not match the declared file type.",
      400,
    );
  }
}

export async function storeFile(
  buffer: Buffer,
  mimeType: string,
  originalName: string,
): Promise<string> {
  const ext = path.extname(originalName).toLowerCase();
  const storageKey = `${new Date().getUTCFullYear()}/${crypto.randomUUID()}${ext}`;

  if (env.STORAGE_MODE === "database") {
    await prisma.storedFile.create({ data: { key: storageKey, data: new Uint8Array(buffer) }, select: { key: true } });
    return storageKey;
  }

  if (env.STORAGE_MODE === "s3" && env.S3_BUCKET) {
    await getS3Client().send(
      new PutObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: storageKey,
        Body: buffer,
        ContentType: mimeType,
      }),
    );
    return storageKey;
  }

  const targetPath = path.join(LOCAL_UPLOAD_ROOT, storageKey);
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.writeFile(targetPath, buffer);
  return storageKey;
}

export async function readStoredFile(storageKey: string): Promise<Buffer> {
  if (env.STORAGE_MODE === "database") {
    const file = await prisma.storedFile.findUnique({ where: { key: storageKey } });
    if (!file) throw new AppError("FILE_NOT_FOUND", "Attachment file missing.", 404);
    return Buffer.from(file.data);
  }
  // Prevent path traversal
  const normalized = path.normalize(storageKey).replace(/^(\.\.(\/|\\|$))+/, "");

  // Attachments saved before enabling S3 remain on this machine.
  const local = localPath(normalized);
  if (env.STORAGE_MODE === "s3" && env.S3_BUCKET) {
    try {
      return await fs.readFile(local);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    const out = await getS3Client().send(
      new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: normalized }),
    );
    const bytes = await out.Body?.transformToByteArray();
    if (!bytes) throw new AppError("FILE_NOT_FOUND", "Attachment file missing.", 404);
    return Buffer.from(bytes);
  }

  return fs.readFile(local);
}

function localPath(key: string) {
  const target = path.resolve(LOCAL_UPLOAD_ROOT, key);
  if (!target.startsWith(LOCAL_UPLOAD_ROOT + path.sep))
    throw new AppError("FORBIDDEN", "Invalid attachment.", 403);
  return target;
}

export async function deleteStoredFile(key: string) {
  if (env.STORAGE_MODE === "database") {
    await prisma.storedFile.deleteMany({ where: { key } });
    return;
  }
  try {
    await fs.unlink(localPath(key));
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  if (env.STORAGE_MODE === "s3")
    await getS3Client().send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
}
