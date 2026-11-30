export const DEFAULT_TEST_DATABASE_URL = "postgresql://esaad:esaad@localhost:5432/esaad_pay_test?schema=public";

/** Resolves the integration test database and refuses anything that does not look like one. */
export function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL || DEFAULT_TEST_DATABASE_URL;
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!/_test$/.test(name)) {
    throw new Error(`Refusing to run integration tests: TEST_DATABASE_URL database "${name}" must end with "_test".`);
  }
  return url;
}
