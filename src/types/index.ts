export type Difficulty = 'Easy' | 'Medium' | 'Hard';
export type ProblemDifficulty = Difficulty | 'Unknown';

export type ThemePreference = 'system' | 'light' | 'dark';
export type DuplicateStrategy = 'keep-both' | 'overwrite' | 'skip';
export type FolderStructure = 'difficulty' | 'language' | 'flat';
export type SubmissionSource = 'auto' | 'manual';
export type UploadStatus = 'pending' | 'synced' | 'failed';
export type JobStatus = 'pending' | 'processing' | 'retrying' | 'failed';
export type ToastTone = 'success' | 'error' | 'info';

export interface Settings {
  autoSync: boolean;
  notifications: boolean;
  theme: ThemePreference;
  duplicateStrategy: DuplicateStrategy;
  folderStructure: FolderStructure;
}

/**
 * Submission information captured in the LeetCode page, after the submission
 * has been confirmed as Accepted. `code` is kept byte-for-byte as returned by
 * LeetCode and is never transformed before upload.
 */
export interface SubmissionPayload {
  submissionId: string;
  problemSlug: string;
  title: string;
  difficulty: ProblemDifficulty;
  language: string;
  languageId: string;
  code: string;
  descriptionExcerpt: string;
  topics: string[];
  submittedAt: string;
  submissionStatus: 'Accepted';
}

export type RetrievalErrorCode = 'CODE_UNAVAILABLE' | 'SUBMISSION_DETAILS_UNAVAILABLE';

export interface PublicError {
  code: string;
  message: string;
  detail?: string;
}

export interface SyncError extends PublicError {
  retryable?: boolean;
}

export interface SyncJob {
  id: string;
  submission: SubmissionPayload;
  source: SubmissionSource;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: number;
  createdAt: number;
  updatedAt: number;
  retrievalError?: {
    code: RetrievalErrorCode;
    message: string;
  };
  targetPath?: string;
  solutionAction?: 'create' | 'overwrite' | 'identical';
  syncedAt?: number;
  commitSha?: string;
  commitUrl?: string;
  lastError?: SyncError;
}

export interface SyncedFiles {
  solution: string;
  readme: string;
  metadata: string;
}

export interface GitHubSyncResult {
  path: string;
  url: string;
  fileName: string;
  commitSha: string;
  commitUrl: string;
  files: SyncedFiles;
}

export interface SyncRecord {
  submissionId: string;
  problemSlug: string;
  title: string;
  difficulty: ProblemDifficulty;
  language: string;
  languageId: string;
  status: UploadStatus;
  source: SubmissionSource;
  createdAt: number;
  updatedAt: number;
  syncedAt?: number;
  attempts: number;
  error?: SyncError;
  github?: GitHubSyncResult;
}

export interface GitHubAccount {
  login: string;
  id: number;
  avatarUrl: string;
  htmlUrl: string;
}

export interface GitHubRepo {
  owner: string;
  name: string;
  fullName: string;
  htmlUrl: string;
  defaultBranch: string;
  private: boolean;
  canPush: boolean;
}

/** Stored only in chrome.storage.local and read exclusively by the service worker. */
export interface StoredGitHubConnection {
  token: string;
  account: GitHubAccount;
  repo: GitHubRepo | null;
  needsReauth: boolean;
  connectedAt: number;
  lastVerifiedAt?: number;
}

export interface PublicGitHubState {
  connected: boolean;
  needsReauth: boolean;
  account: GitHubAccount | null;
  repo: GitHubRepo | null;
  connectedAt?: number;
  lastVerifiedAt?: number;
}

export interface RepositoryOption {
  owner: string;
  name: string;
  fullName: string;
  htmlUrl: string;
  defaultBranch: string;
  private: boolean;
  canPush: boolean;
  updatedAt: string | null;
}

export interface Stats {
  /** Distinct problems with at least one synced submission. */
  totalProblems: number;
  easy: number;
  medium: number;
  hard: number;
  syncedSubmissions: number;
  failedSubmissions: number;
  pendingSubmissions: number;
  /** Percentage (0-100) of finished submissions that synced successfully. */
  syncRate: number;
  lastSyncedAt: number | null;
}

export interface QueueSummary {
  pending: number;
  retrying: number;
  processing: number;
  failed: number;
  total: number;
}

export interface ExtensionState {
  settings: Settings;
  github: PublicGitHubState;
  stats: Stats;
  queue: QueueSummary;
  lastSyncAttemptAt: number | null;
  version: string;
}

export interface StorageMeta {
  installedAt: number;
  lastSyncAttemptAt?: number;
  lastAuthNotificationAt?: number;
}

export interface SyncNowResult {
  state: ExtensionState;
  queued: number;
  processed: number;
  message: string;
}

export interface ManualSyncResult {
  state: ExtensionState;
  submissionId: string;
  message: string;
}

export interface TestConnectionResult {
  state: ExtensionState;
  testedAt: number;
  message: string;
}

export interface ExportedQueueJob {
  submissionId: string;
  problemSlug: string;
  title: string;
  language: string;
  status: JobStatus;
  attempts: number;
  source: SubmissionSource;
  createdAt: number;
  updatedAt: number;
  nextAttemptAt: number;
  lastError?: SyncError;
  codeIncluded: false;
}

export interface ExportBundle {
  exportedAt: string;
  extensionVersion: string;
  settings: Settings;
  github: PublicGitHubState;
  history: SyncRecord[];
  queue: ExportedQueueJob[];
  note: string;
}

export interface ProcessSummary {
  processed: number;
  synced: number;
  failed: number;
  retried: number;
  blocked?: 'not-connected' | 'needs-reauth';
  authFailed?: boolean;
}

export interface SubmissionCandidate {
  submissionId: string;
  problemSlug: string;
  title?: string;
  timestamp?: number;
}
