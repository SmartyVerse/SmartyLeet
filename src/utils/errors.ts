import type { PublicError, SyncError } from '../types';
import { redactSecrets } from './validation';

export type ErrorCode =
  | 'GITHUB_NOT_CONNECTED'
  | 'GITHUB_AUTH_INVALID'
  | 'GITHUB_TOKEN_FORMAT'
  | 'GITHUB_PERMISSION_DENIED'
  | 'GITHUB_NOT_FOUND'
  | 'GITHUB_REPO_NOT_FOUND'
  | 'GITHUB_REPO_EMPTY'
  | 'GITHUB_RATE_LIMITED'
  | 'GITHUB_VALIDATION_FAILED'
  | 'GITHUB_CONFLICT'
  | 'GITHUB_SERVER_ERROR'
  | 'GITHUB_NETWORK_ERROR'
  | 'GITHUB_UNEXPECTED_RESPONSE'
  | 'REPO_NOT_CONNECTED'
  | 'REPO_PUSH_PERMISSION_MISSING'
  | 'INVALID_SUBMISSION'
  | 'INVALID_METADATA'
  | 'INVALID_SUBMISSION_ID'
  | 'INVALID_SLUG'
  | 'UNSUPPORTED_LANGUAGE'
  | 'CODE_UNAVAILABLE'
  | 'SUBMISSION_DETAILS_UNAVAILABLE'
  | 'NOT_ACCEPTED'
  | 'NO_SESSION'
  | 'USER_MISMATCH'
  | 'FILE_CONFLICT'
  | 'DUPLICATE_SKIPPED'
  | 'QUEUE_FULL'
  | 'JOB_NOT_FOUND'
  | 'NOTHING_TO_RETRY'
  | 'LEETCODE_TAB_UNAVAILABLE'
  | 'CONTENT_SCRIPT_UNAVAILABLE'
  | 'INVALID_MESSAGE'
  | 'FORBIDDEN'
  | 'INVALID_SETTINGS'
  | 'CONFIRMATION_REQUIRED'
  | 'NO_ACTIVE_TAB'
  | 'STORAGE_ERROR'
  | 'UNKNOWN_ERROR';

export interface AppErrorOptions {
  detail?: string;
  retryable?: boolean;
  retryAfterMs?: number;
  cause?: unknown;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly detail?: string;
  readonly retryable: boolean;
  readonly retryAfterMs?: number;

  constructor(code: ErrorCode, message: string, options: AppErrorOptions = {}) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.detail = options.detail;
    this.retryable = options.retryable ?? false;
    this.retryAfterMs = options.retryAfterMs;
    if (options.cause !== undefined) {
      (this as { cause?: unknown }).cause = options.cause;
    }
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

export function toAppError(error: unknown): AppError {
  if (isAppError(error)) return error;
  if (error instanceof Error) {
    return new AppError('UNKNOWN_ERROR', 'Something went wrong. Please try again.', {
      detail: `${error.name}: ${error.message}`,
      retryable: false,
    });
  }
  return new AppError('UNKNOWN_ERROR', 'Something went wrong. Please try again.', {
    detail: String(error),
    retryable: false,
  });
}

/** Converts any error into a safe, JSON-serializable public error. */
export function toPublicError(error: unknown, secrets: Array<string | null | undefined> = []): PublicError {
  const appError = toAppError(error);
  const publicError: PublicError = {
    code: appError.code,
    message: redactSecrets(appError.message, secrets),
  };
  if (appError.detail) {
    publicError.detail = redactSecrets(appError.detail, secrets).slice(0, 1000);
  }
  return publicError;
}

export function toSyncError(error: unknown, secrets: Array<string | null | undefined> = []): SyncError {
  const appError = toAppError(error);
  return {
    ...toPublicError(appError, secrets),
    retryable: appError.retryable,
  };
}
