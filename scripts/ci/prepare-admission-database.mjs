import { readFile } from "node:fs/promises";
import { Pool } from "pg";

const connectionString = process.env.CI_ADMISSION_DATABASE_URL;
if (!connectionString) throw new Error("CI_ADMISSION_DATABASE_URL is required");

if (process.env.GITHUB_ACTIONS !== "true")
  throw new Error("This migration preparation script is CI-only");

let connection;
try {
  connection = new URL(connectionString);
} catch {
  throw new Error("CI_ADMISSION_DATABASE_URL is not a valid PostgreSQL URL");
}

if (
  !["postgres:", "postgresql:"].includes(connection.protocol) ||
  connection.hostname !== "127.0.0.1" ||
  connection.port !== "5432" ||
  !connection.username ||
  !connection.password ||
  connection.pathname !== "/saarthi_ci" ||
  connection.search ||
  connection.hash
)
  throw new Error("CI_ADMISSION_DATABASE_URL does not match the disposable CI service");

const pool = new Pool({ connectionString });
try {
  // 0000-0004 establish the disposable application baseline. 0005 is the
  // only migration under test in this job and is applied explicitly last.
  for (const index of ["0000", "0001", "0002", "0003", "0004", "0005"]) {
    const sql = await readFile(
      `drizzle/${index}_${
        {
          "0000": "identity",
          "0001": "student_onboarding",
          "0002": "frontend_diagnostic",
          "0003": "roadmap_persistence",
          "0004": "auth_rate_limit",
          "0005": "tutor_shared_admission",
        }[index]
      }.sql`,
      "utf8",
    );
    await pool.query(sql);
  }
} finally {
  await pool.end();
}
