/** PR-S S2 WLD-98 / overhaul R0 WLD-161: a load that fails with legacySaveReset opens the "새 버전 — 새 게임" dialog (no error line). */
import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../data/worldConfig';
import { importSaveJson } from '../save';
import { SaveError } from '../save/types';
import { createWorld } from '../sim/world';
import { serializeWorld } from '../sim/world/save';
import { KO } from './i18n/ko';
import { saveFailureView } from './saveFailure';

const caught = (run: () => unknown): unknown => {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('expected a throw');
};

describe('WLD-98 / WLD-161 save failure view', () => {
  it('legacySaveReset → the version dialog; other save errors → their message; anything else → storage unavailable', () => {
    expect(saveFailureView(new SaveError('legacySaveReset'))).toEqual({ kind: 'versionDialog' });
    expect(saveFailureView(new SaveError('invalidSave'))).toEqual({ kind: 'message', text: KO.saveErrors.invalidSave });
    expect(saveFailureView(new Error('quota'))).toEqual({ kind: 'message', text: KO.saveErrors.storageUnavailable });
  });

  it('importing a pre-overhaul save text (v1 / v12 / v13, no pocketRim_v2 sentinel) opens the dialog; a broken text shows the error line', () => {
    const world = (serializeWorld(createWorld(5, SIM_CONFIG)) as { world: unknown }).world;
    for (const schemaVersion of [1, 12, 13]) {
      const text = JSON.stringify({ schemaVersion, world });
      expect(saveFailureView(caught(() => importSaveJson(text, SIM_CONFIG))), `v${schemaVersion}`).toEqual({ kind: 'versionDialog' });
    }
    expect(saveFailureView(caught(() => importSaveJson('{not json', SIM_CONFIG)))).toEqual({
      kind: 'message',
      text: KO.saveErrors.invalidSave,
    });
  });

  it('the dialog wording is the WLD-98 text', () => {
    expect(KO.save.versionDialogTitle).toBe('새 버전 — 새 게임');
    expect(KO.save.versionDialogBody).toBe('저장한 게임이 예전 버전이라 열 수 없어요. 새 게임을 시작할게요.');
    expect(KO.save.versionDialogNewGame).toBe('새 게임 시작');
    expect(KO.save.versionDialogCancel).toBe('취소');
  });
});
