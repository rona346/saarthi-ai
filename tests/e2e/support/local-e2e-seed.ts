import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { and, eq, or, sql } from "drizzle-orm";
import {
  drizzle,
  type NodePgClient,
  type NodePgDatabase,
} from "drizzle-orm/node-postgres";
import { Pool, type PoolClient } from "pg";
import { authEmailOptions } from "../../../src/server/auth/email-options";
import { authOptions } from "../../../src/server/auth/options";
import {
  assessmentAttempts,
  assessmentQuestions,
  assessmentResponses,
  assessmentSkillEvidence,
} from "../../../src/server/db/schema/assessment";
import * as authSchema from "../../../src/server/db/schema/auth";
import {
  studentCareerGoals,
  studentProfiles,
} from "../../../src/server/db/schema/student";
import {
  roadmapMilestones,
  roadmapTasks,
  roadmapVersions,
  studentRoadmaps,
} from "../../../src/server/db/schema/roadmap";

export const LOCAL_E2E_DATABASE_NAME = "saarthi_e2e_local";
export const LOCAL_E2E_DATABASE_USER = "saarthi_e2e";
export const LOCAL_E2E_DATABASE_HOST = "127.0.0.1";
export const LOCAL_E2E_DATABASE_PORT = 5432;
export const LOCAL_E2E_RATE_LIMIT_NETWORK = "192.0.2";
const allocatedRateLimitIps = new Set<string>();

type MarkerCandidate = {
  questionId: string;
  fieldId: string;
  questionSkill: string;
  fieldLabel: string;
  fieldPoints: number;
};

function readMarkerCandidates(): readonly MarkerCandidate[] {
  const bankPath = process.env.SAARTHI_FRONTEND_BANK_PATH;
  if (!bankPath || !isAbsolute(bankPath)) {
    fail("the local assessment bank is unavailable for E2E seeding");
  }
  try {
    const artifact = JSON.parse(readFileSync(bankPath, "utf8")) as {
      questions?: unknown;
    };
    if (!Array.isArray(artifact.questions)) {
      fail("the local assessment bank is invalid for E2E seeding");
    }
    const candidates: MarkerCandidate[] = [];
    for (const question of artifact.questions) {
      if (!question || typeof question !== "object") continue;
      const questionId = (question as { id?: unknown }).id;
      const fields = (question as { fields?: unknown }).fields;
      if (typeof questionId !== "string" || !Array.isArray(fields)) continue;
      for (const field of fields) {
        if (!field || typeof field !== "object") continue;
        const fieldId = (field as { id?: unknown }).id;
        const fieldLabel = (field as { label?: unknown }).label;
        const fieldPoints = (field as { points?: unknown }).points;
        const questionSkill = (question as { skill?: unknown }).skill;
        if (
          typeof fieldId === "string" &&
          typeof fieldLabel === "string" &&
          typeof fieldPoints === "number" &&
          Number.isInteger(fieldPoints) &&
          fieldPoints > 0 &&
          typeof questionSkill === "string"
        ) {
          candidates.push({
            questionId,
            fieldId,
            questionSkill,
            fieldLabel,
            fieldPoints,
          });
        }
      }
    }
    if (!candidates.length) fail("the local assessment bank has no usable fields");
    return candidates;
  } catch {
    fail("the local assessment bank is unreadable for E2E seeding");
  }
}

function createSyntheticAccounts(runId: string) {
  return [
    {
      id: `e2e-${runId}-student-a`,
      name: "Synthetic Student A",
      email: `student-a+${runId}@example.test`,
      accountId: `e2e-${runId}-account-a`,
    },
    {
      id: `e2e-${runId}-student-b`,
      name: "Synthetic Student B",
      email: `student-b+${runId}@example.test`,
      accountId: `e2e-${runId}-account-b`,
    },
  ] as const;
}

export type LocalE2EAccount = ReturnType<typeof createSyntheticAccounts>[number] & {
  password: string;
};

export type LocalE2EResources = {
  assessmentAttemptIds: { a: string; b: string };
  submittedAssessmentAttemptIds: { a: string; b: string };
  roadmapVersionIds: { a: string; b: string };
  studentAPrivateAnswerMarker: string;
  studentAPrivateRoadmapMarker: string;
  studentAPrivateTutorMarker: string;
  studentAPrivateProgressMarker: string;
};

function fail(message: string): never {
  throw new Error(`Local E2E setup refused: ${message}`);
}

export function validateLocalE2EDatabaseUrl(value: string | undefined): string {
  if (!value) fail("E2E_DATABASE_URL is required");

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    fail("E2E_DATABASE_URL is invalid");
  }

  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== LOCAL_E2E_DATABASE_HOST ||
    url.port !== String(LOCAL_E2E_DATABASE_PORT) ||
    url.username !== LOCAL_E2E_DATABASE_USER ||
    !url.password ||
    url.pathname !== `/${LOCAL_E2E_DATABASE_NAME}` ||
    url.hash
  ) {
    fail("E2E_DATABASE_URL is not the approved local target");
  }

  const parameters = [...url.searchParams.entries()];
  if (
    parameters.length !== 1 ||
    parameters[0]?.[0] !== "sslmode" ||
    parameters[0]?.[1] !== "verify-full"
  ) {
    fail("E2E_DATABASE_URL must use only sslmode=verify-full");
  }

  return value;
}

export function validateLocalE2EOrigin(value: string | undefined): string {
  if (!value || !/^http:\/\/127\.0\.0\.1:\d+$/.test(value))
    fail("E2E_APP_ORIGIN must be an explicit local loopback origin");
  const port = Number(new URL(value).port);
  if (!Number.isInteger(port) || port < 1 || port > 65_535)
    fail("E2E_APP_ORIGIN must use a valid local port");
  return value;
}

export function validateLocalE2ERateLimitIp(value: string | undefined): string {
  const match = value?.match(
    new RegExp(`^${LOCAL_E2E_RATE_LIMIT_NETWORK}\\.([0-9]{1,3})$`),
  );
  if (!match) fail("E2E_RATE_LIMIT_IP must be an RFC 5737 documentation-range address");
  const lastOctet = Number(match[1]);
  if (
    !Number.isInteger(lastOctet) ||
    lastOctet < 1 ||
    lastOctet > 254 ||
    String(lastOctet) !== match[1]
  )
    fail("E2E_RATE_LIMIT_IP must use a host address in 192.0.2.0/24");
  return `${LOCAL_E2E_RATE_LIMIT_NETWORK}.${lastOctet}`;
}

export function createLocalE2ERateLimitIdentity() {
  for (let attempt = 0; attempt < 254; attempt += 1) {
    const candidate = validateLocalE2ERateLimitIp(
      `${LOCAL_E2E_RATE_LIMIT_NETWORK}.${((randomBytes(1)[0] ?? 0) % 254) + 1}`,
    );
    if (allocatedRateLimitIps.has(candidate)) continue;
    allocatedRateLimitIps.add(candidate);
    return {
      ip: candidate,
      browserHeaders: { "x-real-ip": candidate },
      serverEnv: { E2E_RATE_LIMIT_IP: candidate },
    } as const;
  }
  fail("no unused local E2E rate-limit identity is available");
}

export function rateLimitKeyBelongsToRun(key: string, ip: string): boolean {
  return key.startsWith(`${validateLocalE2ERateLimitIp(ip)}|`);
}

export async function preserveSetupError<T>(
  originalError: unknown,
  committed: boolean,
  cleanup: () => Promise<void>,
  shutdown: () => Promise<T>,
): Promise<never> {
  try {
    if (committed) await cleanup();
  } catch {
    console.error("Local E2E setup cleanup failed.");
  } finally {
    try {
      await shutdown();
    } catch {
      console.error("Local E2E setup pool shutdown failed.");
    }
  }
  throw originalError;
}

export async function closeWithPreservedError<T>(
  cleanup: () => Promise<void>,
  shutdown: () => Promise<T>,
): Promise<void> {
  let cleanupError: unknown;
  try {
    await cleanup();
  } catch (error) {
    cleanupError = error;
  }
  try {
    await shutdown();
  } catch (error) {
    if (!cleanupError) throw error;
    console.error("Local E2E pool shutdown failed after cleanup failure.");
  }
  if (cleanupError) throw cleanupError;
}

function readE2EAuthSecret(value = process.env.BETTER_AUTH_SECRET): string {
  if (!value || value.trim().length < 32)
    fail("BETTER_AUTH_SECRET must be an ephemeral test secret");
  return value;
}

function createE2EAuthOrigin(value = process.env.E2E_APP_ORIGIN): string {
  return validateLocalE2EOrigin(value);
}

function createTestAuth<
  TSchema extends Record<string, unknown>,
  TClient extends NodePgClient,
>(db: NodePgDatabase<TSchema> & { $client: TClient }, secret: string) {
  const origin = createE2EAuthOrigin();
  const deliver = async () => {
    fail("email delivery is not available in local E2E setup");
  };

  return betterAuth({
    ...authOptions,
    ...authEmailOptions(origin, deliver),
    baseURL: origin,
    secret,
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: authSchema,
      transaction: true,
    }),
  });
}

type LocalE2EAuth = ReturnType<typeof createTestAuth>;

async function verifyLocalDatabase(client: Pool | PoolClient) {
  const result = await client.query<{
    database: string;
    role: string;
    address: string | null;
    port: number;
    ssl: boolean;
  }>(`SELECT
      current_database() AS database,
      current_user AS role,
      host(inet_server_addr()) AS address,
      inet_server_port() AS port,
      COALESCE((
        SELECT ssl
        FROM pg_stat_ssl
        WHERE pid = pg_backend_pid()
      ), false) AS ssl`);
  const identity = result.rows[0];
  if (
    !identity ||
    identity.database !== LOCAL_E2E_DATABASE_NAME ||
    identity.role !== LOCAL_E2E_DATABASE_USER ||
    identity.address !== LOCAL_E2E_DATABASE_HOST ||
    identity.port !== LOCAL_E2E_DATABASE_PORT ||
    identity.ssl !== true
  ) {
    fail("database identity or TLS state is not the approved local target");
  }
}

async function refuseExistingRecords(
  client: Pool | PoolClient,
  syntheticAccounts: readonly LocalE2EAccount[],
) {
  const ids = syntheticAccounts.map(({ id }) => id);
  const emails = syntheticAccounts.map(({ email }) => email);
  const accounts = syntheticAccounts.map(({ accountId }) => accountId);
  const result = await client.query(
    `SELECT 1 FROM "user" WHERE id = ANY($1::text[]) OR email = ANY($2::text[])
     UNION ALL
     SELECT 1 FROM "account" WHERE id = ANY($3::text[])`,
    [ids, emails, accounts],
  );
  if (result.rowCount) fail("synthetic account records already exist");
}

function accountMatch(account: LocalE2EAccount) {
  return and(
    eq(authSchema.user.id, account.id),
    eq(authSchema.user.email, account.email),
  );
}

export async function seedLocalE2EAccounts(databaseUrl = process.env.E2E_DATABASE_URL) {
  const connectionString = validateLocalE2EDatabaseUrl(databaseUrl);
  const runRateLimitIp = validateLocalE2ERateLimitIp(process.env.E2E_RATE_LIMIT_IP);
  const syntheticAccounts = createSyntheticAccounts(randomUUID());
  const accounts = syntheticAccounts.map((account) => ({
    ...account,
    password: randomBytes(24).toString("base64url"),
  }));
  let committed = false;
  const pool = new Pool({
    connectionString,
    connectionTimeoutMillis: 5_000,
    max: 4,
    enableChannelBinding: true,
  });
  pool.on("error", () => undefined);

  try {
    const client = await pool.connect();
    let auth: LocalE2EAuth;
    let seededResources: LocalE2EResources;
    try {
      const db = drizzle({
        client,
        schema: {
          ...authSchema,
          assessmentAttempts,
          assessmentResponses,
          assessmentSkillEvidence,
          studentCareerGoals,
          studentProfiles,
          roadmapMilestones,
          roadmapTasks,
          roadmapVersions,
          studentRoadmaps,
        },
      });
      auth = createTestAuth(db, readE2EAuthSecret());
      const passwordContext = await auth.$context;
      const hashes = new Map(
        await Promise.all(
          accounts.map(
            async (account) =>
              [
                account.id,
                await passwordContext.password.hash(account.password),
              ] as const,
          ),
        ),
      );
      const resources: LocalE2EResources = {
        assessmentAttemptIds: { a: randomUUID(), b: randomUUID() },
        submittedAssessmentAttemptIds: { a: randomUUID(), b: randomUUID() },
        roadmapVersionIds: { a: randomUUID(), b: randomUUID() },
        studentAPrivateAnswerMarker: `student-a-private-answer-${randomUUID()}`,
        studentAPrivateRoadmapMarker: `student-a-private-roadmap-${randomUUID()}`,
        studentAPrivateTutorMarker: `student-a-private-tutor-${randomUUID()}`,
        studentAPrivateProgressMarker: String(
          100_000 + Math.floor(Math.random() * 899_999),
        ),
      };
      const markerCandidates = readMarkerCandidates();
      await db.transaction(async (tx) => {
        await verifyLocalDatabase(client);
        await refuseExistingRecords(client, accounts);
        for (const account of accounts) {
          await tx.insert(authSchema.user).values({
            id: account.id,
            name: account.name,
            email: account.email,
            emailVerified: true,
          });
          await tx.insert(authSchema.account).values({
            id: account.accountId,
            accountId: account.id,
            providerId: "credential",
            userId: account.id,
            password: hashes.get(account.id),
          });
          await tx.insert(studentProfiles).values({
            userId: account.id,
            educationLevel: "undergraduate",
            program: "Synthetic E2E QA",
            academicStatus: "year-2",
            completedStep: 1,
          });
        }
        await tx.insert(studentCareerGoals).values(
          accounts.map((account) => ({
            userId: account.id,
            roleSlug: "frontend-developer",
          })),
        );
        await tx.insert(assessmentAttempts).values(
          accounts.map((account, index) => ({
            id:
              index === 0
                ? resources.assessmentAttemptIds.a
                : resources.assessmentAttemptIds.b,
            userId: account.id,
            versionId: "frontend-v1",
            attemptNumber: 1,
          })),
        );
        const submittedAt = new Date();
        await tx.insert(assessmentAttempts).values(
          accounts.map((account, index) => ({
            id:
              index === 0
                ? resources.submittedAssessmentAttemptIds.a
                : resources.submittedAssessmentAttemptIds.b,
            userId: account.id,
            versionId: "frontend-v1",
            attemptNumber: 2,
            submittedAt,
            totalPoints: 0,
            maxPoints: 1,
          })),
        );
        const existingQuestions = await tx
          .select({ id: assessmentQuestions.questionId })
          .from(assessmentQuestions)
          .where(eq(assessmentQuestions.versionId, "frontend-v1"));
        const existingQuestionIds = new Set(existingQuestions.map(({ id }) => id));
        const marker = markerCandidates.find(({ questionId }) =>
          existingQuestionIds.has(questionId),
        );
        if (!marker)
          fail("no configured assessment question is available for E2E seeding");
        await tx.insert(assessmentResponses).values({
          attemptId: resources.assessmentAttemptIds.a,
          versionId: "frontend-v1",
          questionId: marker.questionId,
          answers: { [marker.fieldId]: resources.studentAPrivateAnswerMarker },
        });
        await tx.insert(assessmentResponses).values({
          attemptId: resources.submittedAssessmentAttemptIds.a,
          versionId: "frontend-v1",
          questionId: marker.questionId,
          answers: { [marker.fieldId]: resources.studentAPrivateAnswerMarker },
          awardedPoints: 0,
          feedback: [
            {
              label: marker.fieldLabel,
              answer: resources.studentAPrivateAnswerMarker,
              awarded: 0,
              maximum: marker.fieldPoints,
              explanation: "Synthetic E2E result.",
            },
          ],
        });
        await tx.insert(assessmentSkillEvidence).values({
          attemptId: resources.submittedAssessmentAttemptIds.a,
          skillSlug: marker.questionSkill,
          awardedPoints: 0,
          maxPoints: marker.fieldPoints,
          questionCount: 1,
        });

        const roadmapRows = accounts.map((account, index) => {
          const roadmapId = randomUUID();
          const versionId =
            index === 0 ? resources.roadmapVersionIds.a : resources.roadmapVersionIds.b;
          const roadmapMarker =
            index === 0
              ? resources.studentAPrivateRoadmapMarker
              : `student-b-private-roadmap-${randomUUID()}`;
          const tutorMarker =
            index === 0
              ? resources.studentAPrivateTutorMarker
              : `student-b-private-tutor-${randomUUID()}`;
          return {
            account,
            roadmapId,
            versionId,
            revision: index === 0 ? Number(resources.studentAPrivateProgressMarker) : 1,
            roadmapMarker,
            tutorMarker,
          };
        });
        await tx.insert(studentRoadmaps).values(
          roadmapRows.map(({ account, roadmapId }) => ({
            id: roadmapId,
            ownerId: account.id,
            targetRoleSlug: "frontend-developer",
          })),
        );
        await tx.insert(roadmapVersions).values(
          roadmapRows.map(({ account, roadmapId, versionId, revision }) => ({
            id: versionId,
            ownerId: account.id,
            roadmapId,
            revision,
            planningVersion: 1,
            catalogVersion: 1,
            targetRoleLabel: "Frontend Developer",
            generatedAt: submittedAt,
            contentHash: "a".repeat(64),
            saveRequestId: randomUUID(),
          })),
        );
        await tx.insert(roadmapMilestones).values(
          roadmapRows.map(({ account, versionId, roadmapMarker }) => ({
            id: randomUUID(),
            ownerId: account.id,
            versionId,
            milestoneKey: "core" as const,
            position: 1,
            goal: `Synthetic roadmap ${roadmapMarker}`,
          })),
        );
        const milestoneRows = await tx
          .select({
            id: roadmapMilestones.id,
            ownerId: roadmapMilestones.ownerId,
            versionId: roadmapMilestones.versionId,
          })
          .from(roadmapMilestones)
          .where(
            or(
              ...roadmapRows.map(({ account, versionId }) =>
                and(
                  eq(roadmapMilestones.ownerId, account.id),
                  eq(roadmapMilestones.versionId, versionId),
                ),
              ),
            ),
          );
        await tx.insert(roadmapTasks).values(
          roadmapRows.map(({ account, versionId, roadmapMarker, tutorMarker }) => {
            const milestone = milestoneRows.find(
              (row) => row.ownerId === account.id && row.versionId === versionId,
            );
            if (!milestone) fail("roadmap milestone was not created for E2E seeding");
            return {
              id: randomUUID(),
              ownerId: account.id,
              versionId,
              milestoneId: milestone.id,
              taskKey: "frontend-developer:html:gather-evidence",
              skillSlug: "html",
              purpose: "gather-evidence" as const,
              position: 1,
              objective: `${roadmapMarker} ${tutorMarker}`,
              activity: "Complete this synthetic accessibility activity.",
              completionCriteria: ["Synthetic evidence recorded."],
              evidence: {
                assessment: null,
                selfReported: null,
                limitation: "no-assessment-evidence" as const,
              },
              explanation: {
                roleRationale: "Synthetic E2E roadmap evidence.",
                source: {
                  title: "MDN Core learning modules",
                  url: "https://developer.mozilla.org/en-US/docs/Learn_web_development/Core",
                },
                evidenceReason: "Synthetic E2E fixture.",
              },
            };
          }),
        );
      });
      committed = true;
      seededResources = resources;
    } finally {
      client.release();
    }

    let cleaned = false;
    const resetRateLimit = async () => {
      const resetClient = await pool.connect();
      try {
        const resetDb = drizzle({ client: resetClient, schema: authSchema });
        await resetDb.transaction(async (tx) => {
          await verifyLocalDatabase(resetClient);
          await tx
            .delete(authSchema.rateLimit)
            .where(sql`${authSchema.rateLimit.key} LIKE ${`${runRateLimitIp}|%`}`);
        });
      } finally {
        resetClient.release();
      }
    };
    const cleanup = async () => {
      if (cleaned) return;
      await deleteSyntheticUsers(pool, accounts);
      cleaned = true;
    };
    const close = async () => {
      await closeWithPreservedError(cleanup, () => pool.end());
    };

    return {
      accounts,
      auth,
      cleanup,
      close,
      resetRateLimit,
      resources: seededResources,
    };
  } catch (error) {
    return preserveSetupError(
      error,
      committed,
      () => deleteSyntheticUsers(pool, accounts),
      () => pool.end(),
    );
  }
}

async function deleteSyntheticUsers(pool: Pool, accounts: readonly LocalE2EAccount[]) {
  const cleanupClient = await pool.connect();
  try {
    const cleanupDb = drizzle({
      client: cleanupClient,
      schema: {
        ...authSchema,
        assessmentAttempts,
        assessmentResponses,
        studentProfiles,
      },
    });
    await cleanupDb.transaction(async (tx) => {
      await verifyLocalDatabase(cleanupClient);
      await tx.delete(authSchema.user).where(or(...accounts.map(accountMatch)));
    });
  } finally {
    cleanupClient.release();
  }
}

export async function signInLocalE2EStudent(
  auth: LocalE2EAuth,
  account: LocalE2EAccount,
) {
  return auth.api.signInEmail({
    body: { email: account.email, password: account.password },
    headers: new Headers({ Origin: createE2EAuthOrigin() }),
    asResponse: true,
  });
}
