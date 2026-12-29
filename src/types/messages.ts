import type {
  ExportBundle,
  ExtensionState,
  ManualSyncResult,
  PublicError,
  RepositoryOption,
  Settings,
  SubmissionCandidate,
  SubmissionPayload,
  SyncNowResult,
  SyncRecord,
  TestConnectionResult,
  RetrievalErrorCode,
} from './index';

/** Messages sent from extension pages (popup / dashboard) to the service worker. */
export type UiRequest =
  | { type: 'GET_STATE' }
  | { type: 'GET_HISTORY' }
  | { type: 'CONNECT_GITHUB'; token: string }
  | { type: 'LIST_REPOSITORIES' }
  | { type: 'SELECT_REPOSITORY'; owner: string; name: string }
  | { type: 'CREATE_REPOSITORY'; name: string; isPrivate: boolean; confirmed: true }
  | { type: 'TEST_CONNECTION' }
  | { type: 'DISCONNECT_GITHUB' }
  | { type: 'UPDATE_SETTINGS'; patch: Partial<Settings> }
  | { type: 'RETRY_JOB'; submissionId: string }
  | { type: 'SYNC_NOW' }
  | { type: 'MANUAL_SYNC'; submissionId?: string; problemSlug?: string }
  | { type: 'CLEAR_LOCAL_DATA'; confirm: true }
  | { type: 'EXPORT_DATA' };

/** Messages sent from the isolated LeetCode content script to the service worker. */
export type ContentReport =
  | { type: 'SUBMISSION_ACCEPTED'; payload: SubmissionPayload }
  | {
      type: 'SUBMISSION_RETRIEVAL_FAILED';
      submissionId: string;
      problemSlug: string;
      title?: string;
      error: { code: RetrievalErrorCode; message: string };
    };

/** Messages sent from the service worker to the LeetCode content script. */
export type ContentRequest =
  | { type: 'SL_SCAN_LATEST'; problemSlug?: string }
  | { type: 'SL_FETCH_SUBMISSION'; submissionId: string; problemSlug?: string };

export type ContentResponse =
  | { ok: true; candidates: SubmissionCandidate[] }
  | { ok: true; submission: SubmissionPayload }
  | { ok: false; error: PublicError };

export interface RequestDataMap {
  GET_STATE: ExtensionState;
  GET_HISTORY: SyncRecord[];
  CONNECT_GITHUB: ExtensionState;
  LIST_REPOSITORIES: RepositoryOption[];
  SELECT_REPOSITORY: ExtensionState;
  CREATE_REPOSITORY: ExtensionState;
  TEST_CONNECTION: TestConnectionResult;
  DISCONNECT_GITHUB: ExtensionState;
  UPDATE_SETTINGS: ExtensionState;
  RETRY_JOB: { state: ExtensionState; message: string };
  SYNC_NOW: SyncNowResult;
  MANUAL_SYNC: ManualSyncResult;
  CLEAR_LOCAL_DATA: ExtensionState;
  EXPORT_DATA: ExportBundle;
  SUBMISSION_ACCEPTED: { queued: boolean; duplicate: boolean; message: string };
  SUBMISSION_RETRIEVAL_FAILED: { queued: boolean; duplicate: boolean; message: string };
}

export type ApiResponse<T> = { ok: true; data: T } | { ok: false; error: PublicError };
