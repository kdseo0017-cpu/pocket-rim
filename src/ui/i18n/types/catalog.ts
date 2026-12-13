/**
 * Full player-facing text Catalog interface (ARCH-17).
 */

import type { ChipCauseKey, FacilityCategoryId, LensId, StockpilePresetId, ZoomPresetId } from '../../../data/viewConfig';
import type { BillMode, RecipeId, StoveHygiene } from '../../../sim/food/types';
import type { ItemCategory, ItemKindId } from '../../../sim/items/types';
import type { MalnutritionStage } from '../../../sim/needs/types';
import type { FoodPolicy } from '../../../sim/orders/types';
import type { ColonistActivity, PowerLensState } from '../../../render/types';
import type { IllnessKind, RoomTempStatus, WeatherKind } from '../../../sim/temp/types';
import type { BodyPartId, DeathCause } from '../../../sim/health/types';
import type { MoodBand, MoodFactorId } from '../../../sim/mood/types';
import type {
  ResearchGroupId,
  ResearchNodeId,
  ResearchNodeStatus,
  ResearchUpcomingUnlockKey,
} from '../../../sim/research/types';
import type {
  BuildingKindId,
  DesignationRejectReason,
  MapObjectId,
  PlacementRejectReason,
  ResourceId,
  StockpilePriority,
} from '../../../sim/map/types';
import type { CommandRejectReason, LifeState, SimEventKind, WorldBuildingRejectReason } from '../../../sim/world/types';
import type { SaveErrorKey } from '../../../save/types';
import type { AmmoKindId, BaseSupportKind } from '../../../sim/combat/types';
import type { HeroAction, SpellCardId } from '../../types/combat';
import type {
  BuildingHeaderStatus,
  ColonistsPageId,
  HubTabId,
  HudButtonId,
  ModeId,
  ProductionPageId,
  ResearchPageId,
  StatusItemId,
  StockPageId,
  SystemPageId,
  ToolId,
} from '../../types';
import type { OccupationKey, SchedulePresetId, ScheduleSlot, SkillId, SkillTalent } from '../../../sim/ai/types';
import type {
  AlertTextKey,
  AppTextKey,
  BannerButtonId,
  CombatButtonId,
  CombatScreenButtonId,
  CombatScreenTextKey,
  CombatTextKey,
  DebugTextKey,
  LabelTip,
  RosterBadgeTextKey,
  SaveTextKey,
  SettingsTextKey,
  StartSetupButtonId,
  StartSetupTextKey,
  TemplateKey,
} from './keys';
import type {
  BuildingSheetTextKey,
  ColonistSheetTextKey,
  ColonyHubTextKey,
  GridWorkTypeId,
  MoodBlockTextKey,
  NeedsFoodSheetTextKey,
  ProductionTabTextKey,
  ResearchTabTextKey,
  ObjectSheetTextKey,
  RoomSheetTextKey,
} from './sheets';

export interface Catalog {
  readonly tools: Readonly<Record<ToolId, LabelTip>>;
  readonly modes: Readonly<Record<ModeId, LabelTip>>;
  readonly hudButtons: Readonly<Record<HudButtonId, LabelTip>>;
  readonly zoomPresets: Readonly<Record<ZoomPresetId, LabelTip>>;
  readonly resources: Readonly<Record<ResourceId, LabelTip>>;
  readonly status: Readonly<Record<StatusItemId, LabelTip>>;
  /** Roster portrait (UX-03): tip = tap / double tap / long press summary. */
  readonly roster: LabelTip;
  /** Management hub (UX-13): tab and page labels <= 4 characters. */
  readonly hub: {
    readonly tabs: Readonly<Record<HubTabId, LabelTip>>;
    /** W2-3 AI-41/42. */
    readonly colonistsPages: Readonly<Record<ColonistsPageId, LabelTip>>;
    /** W2-4 RES-30 (one page; the sub-tab row is hidden). */
    readonly researchPages: Readonly<Record<ResearchPageId, LabelTip>>;
    /** W2-4 RES-40 (one page; the sub-tab row is hidden). */
    readonly productionPages: Readonly<Record<ProductionPageId, LabelTip>>;
    /** W2-3 AI-43. */
    readonly stockPages: Readonly<Record<StockPageId, LabelTip>>;
    readonly systemPages: Readonly<Record<SystemPageId, LabelTip>>;
  };
  /** Natural / map object names (slim sheet headers). */
  /** Target-sheet titles: labels up to ViewConfig.hud.sheetTitleMaxChars (not the 4-character menu limit). */
  readonly objects: Readonly<Record<MapObjectId, LabelTip>>;
  /** W2-1 building names (sheet header, catalog tile long press). */
  readonly buildings: Readonly<Record<BuildingKindId, LabelTip>>;
  /** UX-07 facility catalog sections. */
  readonly facilityCategories: Readonly<Record<FacilityCategoryId, LabelTip>>;
  /** UX-04 lenses. */
  readonly lenses: Readonly<Record<LensId, LabelTip>>;
  readonly buildingSheet: Readonly<Record<BuildingSheetTextKey, string>>;
  readonly roomSheet: Readonly<Record<RoomSheetTextKey, string>>;
  readonly roomStatus: Readonly<Record<RoomTempStatus, string>>;
  readonly illnesses: Readonly<Record<IllnessKind, string>>;
  readonly weather: Readonly<Record<WeatherKind, string>>;
  /** Power lens legend. */
  readonly powerLensStates: Readonly<Record<PowerLensState, string>>;
  /** MAP-53 building placement rejections (facility preview) + W2-4 WLD-115 'researchLocked' (world command guard). */
  readonly buildingRejected: Readonly<Record<WorldBuildingRejectReason, string>>;
  readonly objectSheet: Readonly<Record<ObjectSheetTextKey, string>>;
  readonly colonistSheet: Readonly<Record<ColonistSheetTextKey, string>>;
  readonly lifeStates: Readonly<Record<LifeState, string>>;
  readonly activities: Readonly<Record<ColonistActivity, string>>;
  readonly templates: Readonly<Record<TemplateKey, string>>;
  readonly bodyParts: Readonly<Record<BodyPartId, string>>;
  readonly debug: Readonly<Record<DebugTextKey, string>>;
  readonly save: Readonly<Record<SaveTextKey, string>>;
  /** PR-W3-3B ≡ › 시스템 › 설정. */
  readonly settings: Readonly<Record<SettingsTextKey, string>>;
  readonly saveErrors: Readonly<Record<SaveErrorKey, string>>;
  readonly commandRejected: Readonly<Record<CommandRejectReason, string>>;
  readonly placementRejected: Readonly<Record<PlacementRejectReason, string>>;
  readonly designationRejected: Readonly<Record<DesignationRejectReason, string>>;
  readonly events: Readonly<Record<SimEventKind, string>>;
  readonly app: Readonly<Record<AppTextKey, string>>;
  /** W2-2 item names (stockpile item filters, bills, food events) in ITEM_KIND_IDS order. */
  readonly items: Readonly<Record<ItemKindId, string>>;
  /** W2-2 stockpile filter categories (MAP-60). */
  readonly itemCategories: Readonly<Record<ItemCategory, string>>;
  readonly stockpilePriorities: Readonly<Record<StockpilePriority, string>>;
  /** OQ-126 stockpile presets (sheet chips): label <= 4 characters. */
  readonly stockpilePresets: Readonly<Record<StockpilePresetId, LabelTip>>;
  readonly recipes: Readonly<Record<RecipeId, string>>;
  readonly billModes: Readonly<Record<BillMode, string>>;
  readonly stoveHygiene: Readonly<Record<StoveHygiene, string>>;
  /** NDS-20 food policies (1-tap chips on the colonist sheet): label <= 4 characters. */
  readonly foodPolicies: Readonly<Record<FoodPolicy, LabelTip>>;
  readonly malnutritionStages: Readonly<Record<MalnutritionStage, string>>;
  readonly rosterBadges: Readonly<Record<RosterBadgeTextKey, string>>;
  /** W2-1 memo: building sheet header status (buildingHeaderStatus). */
  readonly buildingHeaderStatus: Readonly<Record<Exclude<BuildingHeaderStatus, null>, string>>;
  readonly needsFoodSheet: Readonly<Record<NeedsFoodSheetTextKey, string>>;
  /** W2-3 AI-41 work grid columns (OQ-111: no firefighting column, so no firefighting text): label <= 4 characters. */
  readonly workTypes: Readonly<Record<GridWorkTypeId, LabelTip>>;
  /** W2-3 AI-42 schedule preset buttons (표준 · 야간 · 휴양 · 비상): label <= 4 characters. */
  readonly schedulePresets: Readonly<Record<SchedulePresetId, LabelTip>>;
  /** W2-3 AI-42 timeline slot legend (수면 · 자유 · 작업 · 오락). */
  readonly scheduleSlots: Readonly<Record<ScheduleSlot, string>>;
  /** W2-3 AI-41 skill rows (GDD §2-1). */
  readonly skills: Readonly<Record<SkillId, string>>;
  /** W2-3 AI-30 talent names (icons ★ / ✨ come from the icon catalog). */
  readonly talents: Readonly<Record<SkillTalent, string>>;
  /** W2-3 AI-31 occupation names (ai.md §4-4 table). */
  readonly occupations: Readonly<Record<OccupationKey, string>>;
  readonly colonyHub: Readonly<Record<ColonyHubTextKey, string>>;
  /** W2-4 RES-01 node names (research tab rows, researchCompleted toast, catalog locks). */
  readonly researchNodes: Readonly<Record<ResearchNodeId, string>>;
  /** W2-4 RES-01 groups (입문 · 전력 · 3주차 대비). */
  readonly researchGroups: Readonly<Record<ResearchGroupId, string>>;
  /** W2-4 RES-30 status badges (완료 · 진행중 · 연구가능 · 선행미달 · 4주차): label <= 4 characters. */
  readonly researchStatuses: Readonly<Record<ResearchNodeStatus, LabelTip>>;
  /** W2-4 RES-05 display-only upcoming unlock names. */
  readonly researchUnlocks: Readonly<Record<ResearchUpcomingUnlockKey, string>>;
  readonly researchTab: Readonly<Record<ResearchTabTextKey, string>>;
  readonly productionTab: Readonly<Record<ProductionTabTextKey, string>>;
  /** W2-4 MOOD-10~16 factor chip labels (`라벨 ±N`). */
  readonly moodFactors: Readonly<Record<MoodFactorId, LabelTip>>;
  /** W2-4 MOOD-22 band names (ring colour legend / accessibility). */
  readonly moodBands: Readonly<Record<MoodBand, string>>;
  readonly moodBlock: Readonly<Record<MoodBlockTextKey, string>>;
  /** W2-5 P1a-02 / WLD-117~119 cause chips (label <= 4: aria / tooltip head — the chip itself shows no text) and banner. */
  readonly alerts: {
    readonly chips: Readonly<Record<ChipCauseKey, LabelTip>>;
    readonly bannerButtons: Readonly<Record<BannerButtonId, LabelTip>>;
    readonly texts: Readonly<Record<AlertTextKey, string>>;
  };
  /** W2-5 WLD-119 death causes (HLT-17 / HLT-21 / HLT-28) shown by the emergency banner. */
  readonly deathCauses: Readonly<Record<DeathCause, string>>;
  /**
   * PR-W3-3A minimal combat HUD: icon buttons, the UX-08 hero labels (전투준비 / 소집해제, OQ-118), pulse / ammo names
   * and the popup / banner texts.
   */
  readonly combat: {
    readonly buttons: Readonly<Record<CombatButtonId, LabelTip>>;
    readonly hero: Readonly<Record<HeroAction, LabelTip>>;
    readonly pulses: Readonly<Record<BaseSupportKind, LabelTip>>;
    readonly ammo: Readonly<Record<AmmoKindId, LabelTip>>;
    readonly texts: Readonly<Record<CombatTextKey, string>>;
  };
  /**
   * Combat screen HUD v4 (UX-12 v4, director 2026-12-13): aux / slot buttons, the three spell cards (names are
   * tooltip heads — the field cards draw icons), timer lines, card words and notices.
   */
  readonly combatScreen: {
    readonly buttons: Readonly<Record<CombatScreenButtonId, LabelTip>>;
    readonly spells: Readonly<Record<SpellCardId, LabelTip>>;
    readonly texts: Readonly<Record<CombatScreenTextKey, string>>;
  };
  /** W2-6 AI-37 start screen [해치 개방] (colonist reroll). */
  readonly startSetup: {
    readonly buttons: Readonly<Record<StartSetupButtonId, LabelTip>>;
    readonly texts: Readonly<Record<StartSetupTextKey, string>>;
  };
}
