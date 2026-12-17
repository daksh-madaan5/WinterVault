/**
 * Shared TypeScript structural validation utilities powered by Ajv Draft 2020-12.
 *
 * Uses the generated canonical JSON Schema (contracts/schema/wintervault.0.1.schema.json)
 * extracted from GEMINI.md without maintaining a separate schema definition.
 */

import Ajv2020, { type ErrorObject, type ValidateFunction } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import type {
  ErrorDetail,
  OptimizationRequest,
  OptimizationResult,
  Plan,
} from "./models.js";

type Ajv2020Constructor = new (opts?: Record<string, unknown>) => {
  compile: (schema: Record<string, unknown>) => ValidateFunction;
  getSchema: <T = unknown>(keyRef: string) => ValidateFunction<T> | undefined;
};
type AddFormatsFn = (
  ajv: unknown,
  options?: { mode?: string; formats?: string[] }
) => unknown;

const Ajv2020Ctor = (
  (Ajv2020 as unknown as { default?: Ajv2020Constructor }).default ?? Ajv2020
) as unknown as Ajv2020Constructor;
const applyFormats = (
  (addFormats as unknown as { default?: AddFormatsFn }).default ?? addFormats
) as AddFormatsFn;

export const CANONICAL_SCHEMA_ID = "urn:wintervault:contract:0.1";
export const ID_REGEX = /^[A-Za-z0-9_-]{1,64}$/;
export const STRICT_UTC_SUFFIX_REGEX = /T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|\+00:00)$/;

export interface StructuralValidationResult<T> {
  valid: boolean;
  value: T | null;
  errors: ErrorDetail[];
}

export interface ContractValidators {
  validateRoot: ValidateFunction;
  validateOptimizationRequest: ValidateFunction<OptimizationRequest>;
  validateOptimizationResult: ValidateFunction<OptimizationResult>;
  validatePlan: ValidateFunction<Plan>;
}

function toErrorDetails(errors: ErrorObject[] | null | undefined): ErrorDetail[] {
  if (!errors || errors.length === 0) {
    return [];
  }
  return errors.map((err) => ({
    path: err.instancePath || "/",
    reason: err.message ?? "Schema validation failed",
  }));
}

export function createContractValidators(
  canonicalSchema: Record<string, unknown>
): ContractValidators {
  const ajv = new Ajv2020Ctor({
    strict: true,
    allErrors: true,
    validateFormats: true,
  });
  applyFormats(ajv, { mode: "full", formats: ["date-time"] });

  const validateRoot = ajv.compile(canonicalSchema);
  const validateOptimizationRequest = ajv.getSchema<OptimizationRequest>(
    `${CANONICAL_SCHEMA_ID}#/$defs/OptimizationRequest`
  );
  const validateOptimizationResult = ajv.getSchema<OptimizationResult>(
    `${CANONICAL_SCHEMA_ID}#/$defs/OptimizationResult`
  );
  const validatePlan = ajv.getSchema<Plan>(
    `${CANONICAL_SCHEMA_ID}#/$defs/Plan`
  );

  if (!validateOptimizationRequest || !validateOptimizationResult || !validatePlan) {
    throw new Error(
      `Failed to resolve expected $defs from ${CANONICAL_SCHEMA_ID}`
    );
  }

  return {
    validateRoot,
    validateOptimizationRequest,
    validateOptimizationResult,
    validatePlan,
  };
}

export function runValidator<T>(
  validator: ValidateFunction<T>,
  payload: unknown
): StructuralValidationResult<T> {
  const valid = Boolean(validator(payload));
  if (!valid) {
    return {
      valid: false,
      value: null,
      errors: toErrorDetails(validator.errors),
    };
  }
  return {
    valid: true,
    value: payload as T,
    errors: [],
  };
}

export function isValidId(value: string): boolean {
  return ID_REGEX.test(value);
}

export function isStrictUtcTimestamp(value: string): boolean {
  if (!STRICT_UTC_SUFFIX_REGEX.test(value)) {
    return false;
  }
  const ms = Date.parse(value);
  return Number.isFinite(ms);
}
