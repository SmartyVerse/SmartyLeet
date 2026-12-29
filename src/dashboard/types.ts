import type { ExtensionState, SyncRecord } from '../types';

export interface PageProps {
  state: ExtensionState;
  history: SyncRecord[];
  historyLoaded: boolean;
  applyState: (state: ExtensionState) => void;
  refresh: () => Promise<void>;
}
