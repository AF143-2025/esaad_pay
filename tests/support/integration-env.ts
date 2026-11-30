import { testDatabaseUrl } from "./test-db";

// Every Prisma client in the integration run talks to the dedicated test database only.
process.env.DATABASE_URL = testDatabaseUrl();
