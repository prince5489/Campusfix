import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  campusfixPrisma?: PrismaClient;
};

export const prisma =
  globalForPrisma.campusfixPrisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.campusfixPrisma = prisma;
}
