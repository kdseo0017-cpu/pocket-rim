import type { Catalog } from '../types';

/**
 * Korean alert catalog entries (ARCH-17): W2-5 cause chips (P1a-02, UX-05) and the 개편 R1 defeat banner
 * (docs/spec/world.md WLD-117~118, WLD-176).
 */
export const KO_ALERTS: Pick<Catalog, 'alerts'> = {
  alerts: {
    chips: {
      power: { label: '전력', tip: '전력 문제 · 탭하면 현장과 전력 렌즈' },
      temp: { label: '온도', tip: '온도 문제 · 탭하면 현장과 온도 렌즈' },
      food: { label: '식량', tip: '식량 문제 · 탭하면 현장으로' },
      mood: { label: '사기', tip: '사기 위기 · 탭하면 그 정착민으로' },
      injury: { label: '부상', tip: '부상·행동불능 · 탭하면 그 정착민으로' },
    },
    bannerButtons: {
      newGame: { label: '새 게임', tip: '새 정착지를 시작해요' },
      load: { label: '불러오기', tip: '저장한 게임을 불러와요' },
    },
    texts: {
      chipTip: '{cause} {n}건 · {event}',
      defeatTitle: '전원 행동불능 — 패배',
      gateWarning: '성문이 없어요 — 방벽 성채에 성문을 지으세요',
      relayChip: '구시대 중계기 접속 % · 탭하면 중계기로',
      caravanChip: '유랑 상단 정박 중 · 남은 시간 · 탭하면 교역',
      foodCrisis: '식량 위기 — 해치에 먹을 것이 거의 없어요',
      powerCrisis: '전력 위기 — 전기가 모자라 설비를 끄고 있고 축전기도 비었어요',
    },
  },
};
