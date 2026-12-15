/**
 * PR-S S2 WLD-98: what the save panel shows for a failed save action (pure — the hook only applies it).
 * saveVersionMismatch (an old or newer save — not converted, director 2026-12-14) opens the "새 버전 — 새 게임" dialog
 * instead of an error line; any other SaveError shows its message; anything else = storage unavailable.
 */
import { SaveError } from '../save/types';
import { KO } from './i18n/ko';

export type SaveFailureView = { readonly kind: 'versionDialog' } | { readonly kind: 'message'; readonly text: string };

export function saveFailureView(error: unknown): SaveFailureView {
  if (error instanceof SaveError) {
    return error.key === 'saveVersionMismatch' ? { kind: 'versionDialog' } : { kind: 'message', text: KO.saveErrors[error.key] };
  }
  return { kind: 'message', text: KO.saveErrors.storageUnavailable };
}
