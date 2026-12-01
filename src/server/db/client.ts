import "server-only";

import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { getDatabaseEnv } from "../env";
import * as schema from "./schema";

function createDatabase() {
  const pool = new Pool({
    connectionString: getDatabaseEnv().DATABASE_URL,
    connectionTimeoutMillis: 12_000,
    enableChannelBinding: true,
  });

  pool.on("error", () => {
    console.error("An idle database connection failed.");
  });

  return drizzle({ client: pool, schema });
}

type Database = ReturnType<typeof createDatabase>;
const devGlobal = globalThis as typeof globalThis & { saarthiDatabase?: Database };
let database: Database | undefined;

export function getDatabase(): Database {
  if (process.env.NODE_ENV === "development") {
    return (devGlobal.saarthiDatabase ??= createDatabase());
  }
  return (database ??= createDatabase());
}
