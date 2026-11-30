/**
 * Production-safe reference data bootstrap (roles, permissions, system ledger accounts, default settings).
 * Usage: npm run db:bootstrap   (run after `npm run db:deploy` on every deployment)
 */
import { bootstrapReferenceData } from "@/database/bootstrap";
import { prisma } from "@/database/client";

bootstrapReferenceData()
  .then(() => console.log("✔ Reference data is up to date"))
  .catch((error) => {
    console.error("✖ Bootstrap failed", error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
