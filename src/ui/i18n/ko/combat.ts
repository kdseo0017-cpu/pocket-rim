import type { Catalog } from '../types';

/**
 * Korean combat HUD catalog entries (ARCH-17, PR-W3-3A): raid banner / [기지 지원] / hero (UX-08, OQ-118 2 labels) /
 * base-support popup / result banner / colonist draft toggle / the quick raid test start.
 */
export const KO_COMBAT: Pick<Catalog, 'combat'> = {
  combat: {
    buttons: {
      support: { label: '기지 지원', tip: '축전기 방전 펄스·공용 탄약 · 여는 동안 일시정지' },
      aimCancel: { label: '취소', tip: '펄스 조준을 취소해요' },
      raidWarning: { label: '습격', tip: '습격 예고 · 남은 시간과 적 수 · 탭하면 협곡 입구로' },
      raidCombat: { label: '교전', tip: '교전 중 · 남은 적 수 · 탭하면 적 쪽으로' },
      draft: { label: '징집', tip: '이 정착민을 징집해요' },
      undraft: { label: '해제', tip: '징집을 풀어요' },
      resultClose: { label: '확인', tip: '결과를 닫아요' },
    },
    hero: {
      muster: { label: '전투준비', tip: '진형 위치로 전투 대형 소집 · 사물함 환복 · 비전투원 대피' },
      dismiss: { label: '소집해제', tip: '소집을 풀고 평시로 돌아가요' },
    },
    pulses: {
      weakPulse: { label: '약 펄스', tip: '좁은 범위의 적을 잠시 교란해요' },
      strongPulse: { label: '강 펄스', tip: '넓은 범위의 적을 잠시 교란해요' },
    },
    ammo: {
      standard: { label: '표준탄', tip: '기본 탄약 · 무제한' },
      armorPiercing: { label: '철갑탄', tip: '방어구를 더 잘 뚫어요 · 무제한' },
      emp: { label: 'EMP탄', tip: '피해는 약하지만 맞은 적의 장비를 잠시 교란해요 · 재고 소모' },
    },
    texts: {
      supportTitle: '기지 지원',
      battery: '🔋 {available} 사용 가능 · {stored}/{capacity}',
      reserve: '예비 {pct}%',
      pulseCost: '🔋 {cost}',
      coolingDown: '재충전 {s}초',
      insufficientEnergy: '🔋 부족',
      ammoTitle: '공용 탄약',
      aimHint: '지도를 탭하면 그 자리에 {pulse} 발동',
      resultRepelled: '습격 격퇴! 적 {killed}명 처치 · 아군 부상 {injured} · 소모 🔋 {spent}',
      resultRetreated: '적 퇴각! 적 {killed}명 처치 · 아군 부상 {injured} · 소모 🔋 {spent}',
      resultMoppedUp: '소탕 완료! 적 {killed}명 처치 · 아군 부상 {injured} · 소모 🔋 {spent}',
      resultWiped: '아군 전멸 — 모든 정착민이 쓰러졌어요 · 적 {killed}명 처치',
      quickStart: '전투 테스트 바로 시작',
      quickStartTip: '습격 직전 완성 기지에서 바로 시작해요',
    },
  },
};
