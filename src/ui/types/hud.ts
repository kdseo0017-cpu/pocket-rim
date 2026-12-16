import type { BuildingKindId, ResourceId } from '../../sim/map/types';
import type { GameTime } from '../../sim/world/types';
import type { ModeId, ToolId } from './tools';

// ---------------------------------------------------------------------------
// HUD (UX v1 P0 layout, ARCH-15: field buttons are icon only)
// ---------------------------------------------------------------------------

export type SignalLevel = 'green' | 'yellow' | 'red';

/**
 * Field HUD buttons (icon only, ARCH-15). Long press shows the ko.ts tip (UX-15).
 * Bottom-left [건설][명령] + [기지 복귀] chip (UX-07) · right [일시정지][배속] (UX-06) ·
 * top-right [렌즈][≡] (UX-04) · tool tray [되돌리기][확정][비우기] (UX-07).
 * W2-1: top-left temperature group / ⚡ row hit boxes (UX-02: tap = lens, long press = tooltip + lens preview),
 * lens bar [전력][온도] (UX-04), build tray [설비 ▸] catalog and [회전] while placing (UX-07).
 * W2-2: `[식량 n일]` status item (statusFood, P1a-01). Overhaul R0: lens bar [구역] and build tray [구역 ▸] deleted.
 */
export type HudButtonId =
  | 'modeBuild'
  | 'modeDesignate'
  | 'baseReturn'
  | 'pause'
  | 'speed'
  | 'lens'
  | 'hub'
  | 'undo'
  | 'confirm'
  | 'clear'
  | 'statusTemp'
  | 'statusPower'
  | 'lensPower'
  | 'lensTemp'
  | 'facility'
  | 'rotate'
  | 'statusFood'
  /** CoC build UI (director 2026-12-13) bottom-centre context buttons: placement [비우기], wall [줄 선택] [제거]. */
  | 'placeClear'
  | 'lineSelect'
  | 'lineRemove'
  /** PR-S S2: build tray [방어 ▸] category, rampart / gate outward-side context button (auto → N → E → S → W). */
  | 'fortTools'
  | 'outward';
export const HUD_BUTTON_IDS: readonly HudButtonId[] = [
  'modeBuild',
  'modeDesignate',
  'baseReturn',
  'pause',
  'speed',
  'lens',
  'hub',
  'undo',
  'confirm',
  'clear',
  'statusTemp',
  'statusPower',
  'lensPower',
  'lensTemp',
  'facility',
  'rotate',
  'statusFood',
  'placeClear',
  'lineSelect',
  'lineRemove',
  'fortTools',
  'outward',
];

/** Top-left indicator items (UX-02): day + time; outdoor temperature + trend; indoor summary dot; ⚡ used / total. */
export type StatusItemId = 'dayTime' | 'outdoorTemp' | 'indoorTemp' | 'power' | 'food';
export const STATUS_ITEM_IDS: readonly StatusItemId[] = ['dayTime', 'outdoorTemp', 'indoorTemp', 'power', 'food'];

/** Current-speed icons (UX-06): one per WorldConfig.speedOptions entry. */
export type SpeedIconId = 'speed1' | 'speed3' | 'speed6' | 'speed12';
export const SPEED_ICON_IDS: readonly SpeedIconId[] = ['speed1', 'speed3', 'speed6', 'speed12'];

/** Every icon in src/ui/icons.ts. */
export type IconId =
  | ToolId
  | ResourceId
  | SpeedIconId
  | BuildingKindId
  | 'lensPower'
  | 'lensTemp'
  | 'facility'
  | 'bolt'
  | 'thermometer'
  | 'trendRising'
  | 'trendSteady'
  | 'trendFalling'
  | 'overdrive'
  | 'autoRefuel'
  | 'powerToggle'
  | 'repair'
  | 'targetUp'
  | 'targetDown'
  | 'hypothermia'
  | 'heatstroke'
  | 'room'
  | 'weatherRain'
  | 'weatherHeatwave'
  | 'weatherColdSnap'
  | 'modeBuild'
  | 'modeDesignate'
  | 'baseReturn'
  | 'pause'
  | 'play'
  | 'undo'
  | 'confirm'
  | 'clear'
  | 'lens'
  | 'hub'
  | 'zoomTactical'
  | 'zoomBase'
  | 'zoomStrategic'
  | 'colonist'
  | 'system'
  | 'save'
  | 'debug'
  | 'day'
  | 'close'
  | 'expand'
  | 'collapse'
  | 'rotate'
  /** CoC build UI: curved-arrow [회전] context button (CoC Rotate), [줄 선택] and [제거]. */
  | 'rotateCw'
  | 'lineSelect'
  | 'lineRemove'
  /** PR-S S2: [방어 ▸] category and the outward-side context button faces (auto = ring arrows out, N/E/S/W arrow). */
  | 'fortTools'
  | 'outwardAuto'
  | 'outwardNorth'
  | 'outwardEast'
  | 'outwardSouth'
  | 'outwardWest'
  /** Hub [창고] tab (was the [구역] stockpile tool icon; the tool is gone with zones in overhaul R0). */
  | 'stockpile'
  | 'food'
  | 'hunger'
  | 'rest'
  /** W2-3 (AI-41) locked work-grid column. */
  | 'lock'
  /** W2-5 (P1a-02 / WLD-117~119) mood and injury cause chips, the death banner head, the banner [현장 점프]. */
  | 'mood'
  | 'injury'
  | 'death'
  | 'jump'
  /** W2-6 (AI-37) start screen: [다시 뽑기] and the unlocked state of the colonist-card lock toggle. */
  | 'reroll'
  | 'unlock'
  /** PR-W3-0 (MAP-03 / OQ-316 ⑧) indestructible outer bedrock: catalog key for tile info / map legend (ARCH-17). */
  | 'bedrock'
  /**
   * PR-W3-3A combat HUD: raid banner (siren / raider / commander alive · down), [기지 지원] and its two pulses, the
   * shared ammo toggle, the colonist draft toggle.
   */
  | 'raid'
  | 'enemy'
  | 'commander'
  | 'commanderDown'
  | 'support'
  | 'weakPulse'
  | 'strongPulse'
  | 'ammo'
  | 'draft'
  /** PR-W3-3B ≡ › 시스템 › 설정 page and its sound toggle (on / muted). */
  | 'settings'
  | 'soundOn'
  | 'soundOff'
  /**
   * Combat screen HUD v4 (UX-12 v4, director 2026-12-13): cover shield, wrench work order, personal smoke, bleed drop,
   * wave morale flag, the barrier pulse (wall + straight burst) / emergency reinforce (wall + field waves — it slows the
   * incoming metal; no shield or dome, which would read as the deleted 방어막 spell) spell cards, the mop-up broom, and
   * the bullet layers (case / tip / band) the ammo buttons stack in different colours.
   */
  | 'cover'
  | 'wrench'
  | 'smoke'
  | 'bleed'
  | 'morale'
  | 'emPulse'
  | 'barrierPulse'
  | 'reinforce'
  | 'mopUp'
  | 'bulletCase'
  | 'bulletTip'
  | 'bulletBand';
/** PR-W3-3A combat HUD icon ids (catalog completeness, ARCH-17). */
export const COMBAT_ICON_IDS: readonly IconId[] = [
  'raid',
  'enemy',
  'commander',
  'commanderDown',
  'support',
  'weakPulse',
  'strongPulse',
  'ammo',
  'draft',
];

/** Combat screen HUD v4 icon ids (catalog completeness, ARCH-17). */
export const COMBAT_SCREEN_ICON_IDS: readonly IconId[] = [
  'cover',
  'wrench',
  'smoke',
  'bleed',
  'morale',
  'emPulse',
  'barrierPulse',
  'reinforce',
  'mopUp',
  'bulletCase',
  'bulletTip',
  'bulletBand',
];

/**
 * One SVG icon: path data for a 24x24 viewBox. Rendered as
 * <svg viewBox="0 0 24 24"><path d=... /></svg> with `currentColor` (stroke, or fill when `filled`).
 */
export interface IconDef {
  readonly paths: readonly string[];
  readonly filled: boolean;
}

// ---------------------------------------------------------------------------
// ESC / right click cascade (src/ui/escape.ts)
// ---------------------------------------------------------------------------

export interface EscapeContext {
  readonly hubOpen: boolean;
  readonly lensOpen: boolean;
  /** A tile paint-select drag is in progress. */
  readonly dragging: boolean;
  /** Tiles of the 2-step selection waiting for [확정]. */
  readonly pendingTiles: number;
  /** A colonist, object, building or room is selected (slim sheet open). */
  readonly hasTarget: boolean;
  readonly mode: ModeId;
}

/** One ESC press undoes exactly one level, in this order. */
export type EscapeAction = 'closeHub' | 'closeLens' | 'cancelDrag' | 'clearTiles' | 'deselect' | 'exitMode' | 'none';

/** AI-44 HUD calendar (implemented in src/ui/hudModel.ts, phase 2). */
export interface DayClockUiApi {
  /** WLD-16 `Day N · HH:MM`: formatTemplate(KO.templates.dayClock, { day: time.day, clock: formatClock(time) }). */
  formatDayClock(time: GameTime): string;
}
