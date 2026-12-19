/**
 * Shared text-catalog primitives and top-level HUD / system / app text keys (ARCH-17).
 */

export interface LabelTip {
  readonly label: string;
  readonly tip: string;
}

/** Texts inside the opened debug sheet. */
export type DebugTextKey =
  | 'seed'
  | 'currentSeed'
  | 'newMap'
  | 'randomMap'
  | 'timeSkip'
  | 'addResource'
  | 'damage'
  | 'colonist'
  | 'damageAmount'
  | 'physicalDamage'
  | 'thermalDamage'
  | 'fps'
  | 'tick'
  | 'reservations'
  | 'rooms'
  | 'indoorRooms'
  | 'hourUnit'
  | 'dayUnit'
  /** W2-4 RES-24 developer research completion (debugCompleteResearch). */
  | 'completeResearch';
export const DEBUG_TEXT_KEYS: readonly DebugTextKey[] = [
  'seed',
  'currentSeed',
  'newMap',
  'randomMap',
  'timeSkip',
  'addResource',
  'damage',
  'colonist',
  'damageAmount',
  'physicalDamage',
  'thermalDamage',
  'fps',
  'tick',
  'reservations',
  'rooms',
  'indoorRooms',
  'hourUnit',
  'dayUnit',
  'completeResearch',
];

/** PR-W3-3B ≡ › 시스템 › 설정 page texts (sound toggle). */
export type SettingsTextKey = 'sound' | 'soundOn' | 'soundOff' | 'soundHint';
export const SETTINGS_TEXT_KEYS: readonly SettingsTextKey[] = ['sound', 'soundOn', 'soundOff', 'soundHint'];

/** Texts inside the opened save sheet. */
export type SaveTextKey =
  | 'autoSlot'
  | 'manualSlot'
  | 'empty'
  | 'corrupt'
  | 'save'
  | 'load'
  | 'remove'
  | 'exportJson'
  | 'importFile'
  | 'importText'
  | 'importApply'
  | 'saved'
  | 'loaded'
  | 'persistHint'
  /** W2-6 AI-36 시스템 › 저장 [새 게임] -> the start screen. */
  | 'newGame'
  | 'newGameHint'
  /** PR-S S2 WLD-98 "새 버전 — 새 게임" dialog (a load failed with saveVersionMismatch). */
  | 'versionDialogTitle'
  | 'versionDialogBody'
  | 'versionDialogNewGame'
  | 'versionDialogCancel';
export const SAVE_TEXT_KEYS: readonly SaveTextKey[] = [
  'autoSlot',
  'manualSlot',
  'empty',
  'corrupt',
  'save',
  'load',
  'remove',
  'exportJson',
  'importFile',
  'importText',
  'importApply',
  'saved',
  'loaded',
  'persistHint',
  'newGame',
  'newGameHint',
  'versionDialogTitle',
  'versionDialogBody',
  'versionDialogNewGame',
  'versionDialogCancel',
];

/**
 * Text templates: `{name}` placeholders are filled by `formatTemplate` (src/ui/hudModel.ts).
 * speedTip (UX-06): "현재 N× · 누르면 M×" with {current} {next}; colonistName with {n} (1-based roster index).
 */
/**
 * speedTip {current} {next}; colonistName {n}; W2-1: powerTip {used} {total} {stored} {capacity} {hours} (⚡ long press),
 * tempTip {outdoor} {count} (temperature long press), tileCount {n} (room size), celsius {t} (sheet values).
 */
export type TemplateKey = 'speedTip' | 'colonistName' | 'powerTip' | 'tempTip' | 'tileCount' | 'celsius' | 'dayClock';
export const TEMPLATE_KEYS: readonly TemplateKey[] = ['speedTip', 'colonistName', 'powerTip', 'tempTip', 'tileCount', 'celsius', 'dayClock'];

/** W2-2 P1a-06 roster badge long-press tips (the temp badge uses `illnesses`). */
export type RosterBadgeTextKey = 'hunger' | 'rest';
export const ROSTER_BADGE_TEXT_KEYS: readonly RosterBadgeTextKey[] = ['hunger', 'rest'];

/** App-level texts (outside the field HUD). */
export type AppTextKey = 'title' | 'rotateDevice' | 'close';
export const APP_TEXT_KEYS: readonly AppTextKey[] = ['title', 'rotateDevice', 'close'];

/** 개편 R1 WLD-176 defeat banner buttons ([새 게임] · [불러오기]) — label shown, tip = long press. */
export type BannerButtonId = 'newGame' | 'load';
export const BANNER_BUTTON_IDS: readonly BannerButtonId[] = ['newGame', 'load'];

/**
 * 개편 R1 HLT-52 one-line health text: hp {hp} (active colonist HP), bleeding (출혈 중), downBleeding (행동불능 ·
 * 출혈 악화 중), downRecovering {pct} (행동불능 · 회복 중 n%).
 */
export type HealthLineTextKey = 'hp' | 'bleeding' | 'downBleeding' | 'downRecovering';
export const HEALTH_LINE_TEXT_KEYS: readonly HealthLineTextKey[] = ['hp', 'bleeding', 'downBleeding', 'downRecovering'];

/**
 * W2-5 alert texts (WLD-118 / 119): chipTip {cause} {n} {event} (chip long press: cause label, count, the target
 * event's KO.events text); defeatTitle (개편 R1 WLD-176 defeat banner head).
 */
export type AlertTextKey = 'chipTip' | 'defeatTitle' | 'gateWarning' | 'relayChip' | 'caravanChip' | 'foodCrisis' | 'powerCrisis';
export const ALERT_TEXT_KEYS: readonly AlertTextKey[] = ['chipTip', 'defeatTitle', 'gateWarning', 'relayChip', 'caravanChip', 'foodCrisis', 'powerCrisis'];

/**
 * W2-6 AI-37 start-screen buttons. reroll / confirm show their label (letters without spaces <= 4: 다시 뽑기 · 해치 개방,
 * director-fixed wording); cancel / lock / unlock are icon-only (label = aria / tooltip head, <= 4).
 */
export type StartSetupButtonId = 'reroll' | 'confirm' | 'cancel' | 'lock' | 'unlock';
export const START_SETUP_BUTTON_IDS: readonly StartSetupButtonId[] = ['reroll', 'confirm', 'cancel', 'lock', 'unlock'];

/** W2-6 AI-37 start-screen texts: title + hint (header line), age template {n} (card head). */
export type StartSetupTextKey = 'title' | 'hint' | 'age';
export const START_SETUP_TEXT_KEYS: readonly StartSetupTextKey[] = ['title', 'hint', 'age'];

/**
 * PR-W3-3A combat HUD buttons. Field buttons are icon only (ARCH-15: label = aria / tooltip head, <= 4 characters);
 * draft / undraft and the ammo kinds are sheet / popup buttons that show their label.
 */
export type CombatButtonId = 'support' | 'aimCancel' | 'raidWarning' | 'raidSign' | 'raidCombat' | 'draft' | 'undraft' | 'resultClose';
export const COMBAT_BUTTON_IDS: readonly CombatButtonId[] = [
  'support',
  'aimCancel',
  'raidWarning',
  'raidSign',
  'raidCombat',
  'draft',
  'undraft',
  'resultClose',
];

/**
 * PR-W3-3A combat texts: popup title / battery line {available} {stored} {capacity} / reserve line {pct} / pulse cost
 * {cost} / block reasons (cooldown {s}) / ammo row title / aim hint {pulse} / result banners {killed} {injured} {spent}
 * / the quick raid test start (start screen + developer page).
 */
export type CombatTextKey =
  | 'supportTitle'
  | 'battery'
  | 'reserve'
  | 'pulseCost'
  | 'coolingDown'
  | 'insufficientEnergy'
  | 'ammoTitle'
  | 'aimHint'
  /** CoC build UI (director 2026-12-13): label above the support-aim ring {pulse} {cost}. */
  | 'aimLabel'
  | 'resultRepelled'
  | 'resultRetreated'
  | 'resultMoppedUp'
  | 'resultWiped'
  | 'quickStart'
  | 'quickStartTip'
  /**
   * PR-W3-3B UX-08 [전투 준비 시트] {s} {n} / [소집해제] confirm / two-layer tooltip numbers {swap} {s} {cost} {r} {cd}
   * {d} {pct} {mult} {pen} {n} / result card (UX-14) {item} {n}.
   */
  | 'musterTitle'
  /** 개편 R5 WLD-213 single [전투 소집] + checkboxes; first-raid locker chip; demolish relocateOnly hint. */
  | 'musterGo'
  | 'musterGoHint'
  | 'musterPowerSwitch'
  | 'musterPowerSwitchHint'
  | 'musterPowerLocked'
  | 'musterEvacuate'
  | 'musterNoLocker'
  | 'firstRaidLockerWarning'
  | 'musterEta'
  | 'musterEtaNone'
  | 'musterWaveWarning'
  | 'musterWaveCombat'
  | 'musterWaveSign'
  | 'musterWaveImminent'
  | 'musterCommander'
  | 'ammoStock'
  | 'ammoUnlimited'
  | 'dismissConfirm'
  | 'dismissYes'
  | 'dismissNo'
  | 'tipMore'
  | 'tipMusterGo'
  | 'tipMusterEvacuate'
  | 'tipMusterNone'
  | 'tipPulse'
  | 'tipDisrupt'
  | 'tipAmmo'
  | 'tipAmmoStock'
  | 'tipAmmoUnlimited'
  | 'resultTitleRepelled'
  | 'resultTitleRetreated'
  | 'resultTitleMoppedUp'
  | 'resultTitleWiped'
  | 'resultKills'
  | 'resultInjured'
  | 'resultEnergy'
  | 'resultLoot'
  | 'resultLootNone'
  | 'resultLootItem'
  | 'resultConfirm';
export const COMBAT_TEXT_KEYS: readonly CombatTextKey[] = [
  'supportTitle',
  'battery',
  'reserve',
  'pulseCost',
  'coolingDown',
  'insufficientEnergy',
  'ammoTitle',
  'aimHint',
  'aimLabel',
  'resultRepelled',
  'resultRetreated',
  'resultMoppedUp',
  'resultWiped',
  'quickStart',
  'quickStartTip',
  'musterTitle',
  'musterGo',
  'musterGoHint',
  'musterPowerSwitch',
  'musterPowerSwitchHint',
  'musterPowerLocked',
  'musterEvacuate',
  'musterNoLocker',
  'firstRaidLockerWarning',
  'musterEta',
  'musterEtaNone',
  'musterWaveWarning',
  'musterWaveCombat',
  'musterWaveSign',
  'musterWaveImminent',
  'musterCommander',
  'ammoStock',
  'ammoUnlimited',
  'dismissConfirm',
  'dismissYes',
  'dismissNo',
  'tipMore',
  'tipMusterGo',
  'tipMusterEvacuate',
  'tipMusterNone',
  'tipPulse',
  'tipDisrupt',
  'tipAmmo',
  'tipAmmoStock',
  'tipAmmoUnlimited',
  'resultTitleRepelled',
  'resultTitleRetreated',
  'resultTitleMoppedUp',
  'resultTitleWiped',
  'resultKills',
  'resultInjured',
  'resultEnergy',
  'resultLoot',
  'resultLootNone',
  'resultLootItem',
  'resultConfirm',
];

/**
 * Combat screen HUD v4 (UX-12 v4, director 2026-12-13): small aux / slot buttons (icon only on the field — label =
 * aria / tooltip head).
 */
export type CombatScreenButtonId = 'smoke' | 'tend' | 'work' | 'build' | 'buildClose' | 'mopUp' | 'pauseSpeed';
export const COMBAT_SCREEN_BUTTON_IDS: readonly CombatScreenButtonId[] = [
  'smoke',
  'tend',
  'work',
  'build',
  'buildClose',
  'mopUp',
  'pauseSpeed',
];

/**
 * Combat screen HUD v4 texts: timer lines {clock} (UX-12 v4 — 교전 / 돌격까지 / 도착까지), top-band tooltips, the three
 * director-approved card words (엄폐 overlay · 대기 · 임시), short notices, the wrench hint {name}, card tooltips {name}
 * {s} {cost}.
 */
export type CombatScreenTextKey =
  | 'timerArrival'
  | 'timerAssault'
  | 'timerEngaged'
  | 'enemiesTip'
  | 'commanderTip'
  | 'moraleTip'
  | 'batteryTip'
  | 'timerTip'
  | 'cover'
  | 'waiting'
  | 'provisional'
  | 'cardTip'
  | 'crisisTip'
  | 'downTip'
  | 'noticeCover'
  | 'noticeSmoke'
  | 'noticeSmokeEmpty'
  | 'noticeRescue'
  | 'noticeTreat'
  | 'noticeWorkNone'
  | 'workHint'
  | 'spellCost'
  | 'spellCooling'
  | 'spellEnergy'
  | 'spellLocked'
  | 'spellNoFortPower'
  | 'noticeSpellLocked'
  | 'ammoStockTip'
  | 'stripMore';
export const COMBAT_SCREEN_TEXT_KEYS: readonly CombatScreenTextKey[] = [
  'timerArrival',
  'timerAssault',
  'timerEngaged',
  'enemiesTip',
  'commanderTip',
  'moraleTip',
  'batteryTip',
  'timerTip',
  'cover',
  'waiting',
  'provisional',
  'cardTip',
  'crisisTip',
  'downTip',
  'noticeCover',
  'noticeSmoke',
  'noticeSmokeEmpty',
  'noticeRescue',
  'noticeTreat',
  'noticeWorkNone',
  'workHint',
  'spellCost',
  'spellCooling',
  'spellEnergy',
  'spellLocked',
  'spellNoFortPower',
  'noticeSpellLocked',
  'ammoStockTip',
  'stripMore',
];
