import type { Catalog } from '../types';

/**
 * Korean alert catalog entries (ARCH-17): W2-5 cause chips (P1a-02, UX-05) and the colonistDied emergency banner
 * (docs/spec/world.md WLD-117~119).
 */
export const KO_ALERTS: Pick<Catalog, 'alerts' | 'deathCauses'> = {
  alerts: {
    chips: {
      power: { label: '전력', tip: '전력 문제 · 탭하면 현장과 전력 렌즈' },
      temp: { label: '온도', tip: '온도 문제 · 탭하면 현장과 온도 렌즈' },
      food: { label: '식량', tip: '식량 문제 · 탭하면 현장과 구역 렌즈' },
      mood: { label: '무드', tip: '무드 위기 · 탭하면 그 정착민으로' },
      injury: { label: '부상', tip: '부상·사망 · 탭하면 그 정착민으로' },
    },
    bannerButtons: {
      jump: { label: '현장', tip: '사망한 곳으로 카메라를 옮겨요' },
      confirm: { label: '확인', tip: '배너를 닫아요 · 일시정지는 ▶로 풀어요' },
    },
    texts: {
      chipTip: '{cause} {n}건 · {event}',
      deathTitle: '{name} 사망',
    },
  },
  deathCauses: {
    headDestroyed: '머리 파괴',
    torsoDestroyed: '몸통 파괴',
    bloodLoss: '과다 출혈',
    hypothermia: '저체온',
    heatstroke: '열사병',
    starvation: '아사',
    legDestroyed: '다리 파괴',
    painShock: '통증 쇼크',
    exhaustion: '탈진',
  },
};
