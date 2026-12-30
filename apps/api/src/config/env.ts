import "dotenv/config";
import { z } from "zod";

const optionalString = () =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().min(1).optional());

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_HOST: optionalString(),
  OLLAMA_URL: optionalString(),
  OLLAMA_MODEL: z.string().default("qwen2.5:0.5b"),
  WHISPER_BIN: optionalString(),
  WHISPER_HINDI_MODEL: optionalString(),
  WHISPER_MODEL: optionalString(),
  API_PORT: z.coerce.number().int().positive().default(4000),
  WEB_URL: z.string().url().default("http://localhost:3000"),
  CORS_ORIGIN: z.string().default("http://localhost:3000"),
  DATABASE_URL: optionalString(),
  DIRECT_URL: optionalString(),
  REDIS_URL: optionalString(),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  QR_SIGNING_SECRET: z.string().min(32),
  ACCESS_TOKEN_TTL: z.string().default("15m"),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  COOKIE_SECURE: z
    .string()
    .transform((v) => v === "true")
    .default("false"),
  STORAGE_MODE: z.enum(["local", "s3", "database"]).default("local"),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default("ap-south-1"),
  S3_BUCKET: z.string().default("campusfix-attachments"),
  S3_ACCESS_KEY: z.string().optional(),
  S3_SECRET_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: z
    .string()
    .transform((v) => v === "true")
    .default("true"),
  MAX_UPLOAD_SIZE_MB: z.coerce.number().int().min(1).max(25).default(8),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default("gemini-2.0-flash"),
  EMAIL_MODE: z.enum(["simulation", "smtp"]).default("simulation"),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().default("CampusFix Alerts <no-reply@campusfix.example>"),
});

export const env = envSchema.parse(process.env);
