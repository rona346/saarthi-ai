import "server-only";

import {
  validateAuthEnv,
  validateDatabaseEnv,
  validateMailEnv,
} from "./env-validation";

export function getDatabaseEnv() {
  return validateDatabaseEnv(process.env);
}

export function getAuthEnv() {
  return validateAuthEnv(process.env);
}

export function getMailEnv() {
  return validateMailEnv(process.env);
}
