import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const paths = [".env", "apps/api/.env", "apps/web/.env.local"];
if (paths.some(path => existsSync(path))) {
  throw new Error("Local configuration exists. Edit the existing files instead of overwriting them.");
}
const token = () => randomBytes(32).toString("hex");
const password = token();
const database = "postgresql://campusfix:" + password + "@localhost:5432/";
const values = {
  POSTGRES_PASSWORD: password,
  DATABASE_URL: database + "campusfix?schema=public",
  DIRECT_URL: database + "campusfix?schema=public",
  TEST_DATABASE_URL: database + "campusfix_test?schema=public",
  JWT_ACCESS_SECRET: token(),
  JWT_REFRESH_SECRET: token(),
  QR_SIGNING_SECRET: token(),
  SEED_DEMO_PASSWORD: "Cf9" + token().slice(0, 18),
  SEED_JOIN_CODE: randomBytes(5).toString("hex").toUpperCase(),
  S3_ACCESS_KEY: token().slice(0, 18),
  S3_SECRET_KEY: token(),
};
const config = readFileSync(".env.example", "utf8").replace(/^([A-Z0-9_]+)=$/gm,
  (line, key) => Object.hasOwn(values, key) ? key + "=" + values[key] : line);
for (const path of paths) {
  const content = path === "apps/web/.env.local" ? "NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1\n" : config;
  writeFileSync(path, content, { flag: "wx", mode: 0o600 });
}
console.log("Local files created. Keep them private and use demo data only.");
