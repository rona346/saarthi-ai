import { randomUUID, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

export const runtime = "nodejs";

const ENABLED_FLAG = "true";
const TOKEN_HEADER = "x-p2-01-diagnostic-token";
const RESERVED_SENTINELS = {
  realIp: "192.0.2.10",
  forwardedFor: "198.51.100.20",
  forwarded: "for=203.0.113.30",
} as const;

type Classification = "missing" | "single-valid" | "comma-ambiguous" | "malformed";

function noStoreHeaders() {
  return { "Cache-Control": "no-store" };
}

function disabledResponse() {
  return new Response(null, { status: 404, headers: noStoreHeaders() });
}

function methodRejectedResponse() {
  return new Response(null, {
    status: 405,
    headers: { ...noStoreHeaders(), Allow: "GET" },
  });
}

function tokenMatches(provided: string | null, expected: string | undefined) {
  if (!provided || !expected || expected.length > 4096) return false;
  const receivedBytes = Buffer.from(provided, "utf8");
  const expectedBytes = Buffer.from(expected, "utf8");
  if (receivedBytes.length !== expectedBytes.length) return false;
  return timingSafeEqual(receivedBytes, expectedBytes);
}

function isDiagnosticEnabled(request: Request) {
  return (
    process.env.P2_01_DIAGNOSTIC_ENABLED === ENABLED_FLAG &&
    tokenMatches(request.headers.get(TOKEN_HEADER), process.env.P2_01_DIAGNOSTIC_TOKEN)
  );
}

function classify(value: string | null, validateIp: boolean) {
  if (value === null || value.length === 0) {
    return {
      present: false,
      classification: "missing" as Classification,
      commaPresent: false,
    };
  }
  const commaPresent = value.includes(",");
  if (commaPresent) {
    return {
      present: true,
      classification: "comma-ambiguous" as Classification,
      commaPresent,
    };
  }
  const valid = validateIp ? isIP(value) !== 0 : value.trim() === value;
  return {
    present: true,
    classification: valid
      ? ("single-valid" as Classification)
      : ("malformed" as Classification),
    commaPresent,
  };
}

export async function GET(request: Request) {
  if (!isDiagnosticEnabled(request)) return disabledResponse();

  const realIp = request.headers.get("x-real-ip");
  const forwardedFor = request.headers.get("x-forwarded-for");
  const forwarded = request.headers.get("forwarded");
  const correlationId = randomUUID();
  const realIpMetadata = classify(realIp, true);
  const forwardedForMetadata = classify(forwardedFor, false);
  const forwardedMetadata = classify(forwarded, false);

  return Response.json(
    {
      correlationId,
      headers: {
        xRealIp: {
          ...realIpMetadata,
          matchesReservedSentinel: realIp === RESERVED_SENTINELS.realIp,
        },
        xForwardedFor: {
          ...forwardedForMetadata,
          matchesReservedSentinel: forwardedFor === RESERVED_SENTINELS.forwardedFor,
        },
        forwarded: {
          ...forwardedMetadata,
          matchesReservedSentinel: forwarded === RESERVED_SENTINELS.forwarded,
        },
      },
    },
    { status: 200, headers: noStoreHeaders() },
  );
}

export function POST(request: Request) {
  if (!isDiagnosticEnabled(request)) return disabledResponse();
  return methodRejectedResponse();
}
