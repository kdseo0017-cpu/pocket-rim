import type { Catalog } from '../types';

/** Korean start-screen catalog entries (ARCH-17): W2-6 [해치 개방] colonist reroll (docs/spec/ai.md AI-37). */
export const KO_SETUP: Pick<Catalog, 'startSetup'> = {
  startSetup: {
    buttons: {
      reroll: { label: '다시 뽑기', tip: '잠그지 않은 정착민을 모두 다시 뽑아요' },
      confirm: { label: '해치 개방', tip: '이 정착민들로 1일차 아침을 시작해요' },
      cancel: { label: '닫기', tip: '지금 게임으로 돌아가요' },
      lock: { label: '잠금', tip: '다시 뽑아도 이 정착민을 남겨요 · 1명만' },
      unlock: { label: '해제', tip: '잠금을 풀어요' },
    },
    texts: {
      title: '첫 정착민',
      hint: '자물쇠로 1명을 남기고 몇 번이든 다시 뽑아요',
      age: '{n}세',
    },
  },
};
