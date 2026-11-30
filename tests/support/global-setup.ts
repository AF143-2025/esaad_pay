import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { testDatabaseUrl } from "./test-db";

/**
 * Recreates the dedicated integration test database (name must end in "_test"), applies every
 * migration with `prisma migrate deploy` and loads reference data (roles, permissions, system
 * ledger accounts, default settings).
 */
export default async function setup() {
  await import("./env");
  const url = testDatabaseUrl();
  const dbName = new URL(url).pathname.replace(/^\//, "");
  const maintenance = new URL(url);
  maintenance.pathname = "/postgres";
  maintenance.search = "";

  const admin = new PrismaClient({ datasourceUrl: maintenance.toString() });
  try {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${dbName}"`);
  } finally {
    await admin.$disconnect();
  }

  const prismaBin = path.resolve(__dirname, "../../node_modules/.bin/prisma");
  execFileSync(prismaBin, ["migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });

  process.env.DATABASE_URL = url;
  rmSync(process.env.UPLOAD_DIR!, { recursive: true, force: true });
  const { bootstrapReferenceData } = await import("../../src/database/bootstrap");
  await bootstrapReferenceData();
  const { prisma } = await import("../../src/database/client");
  await prisma.$disconnect();
}
