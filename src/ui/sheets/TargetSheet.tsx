import { FOOD_STRUCTURE_TOOL_IDS } from '../../data/viewConfig';
import { RESOURCE_IDS } from '../../sim/map/types';
import type { ColonistId, SimCommand, SimConfig, WorldState } from '../../sim/world/types';
import { colonistActivity, colonistAppearances } from '../../render/look';
import { formatTemplate } from '../hudModel';
import { KO } from '../i18n/ko';
import { buildingHeaderStatus, stoveSheetModel } from '../needsFood';
import { buildingSheetCommands, buildingSheetModel, hubSheetCommands, roomSheetModel } from '../powerTemp';
import { beamNodeSheetModel, objectSheetModel, tileCropCommands, tileModuleCommands, tileSheetModel } from '../targets';
import { combatControlsModel, draftCommand, draftToggleModel } from '../combatHud';
import type {
  BuildingHeaderStatus,
  BuildingSheetAction,
  BuildingSheetModel,
  ObjectSheetAction,
  ObjectSheetModel,
  RoomSheetModel,
  SheetDetent,
  StoveSheetModel,
  TargetRef,
  TileSheetModel,
} from '../types';
import { Icon } from '../Icon';
import { HealthLine } from './HealthLine';
import { MoodBlock } from './MoodBlock';
import { StoveSection } from './StoveSection';
import { NeedsBlock } from './NeedsBlock';
import '../panels.css';

function BuildingSheet(props: {
  readonly model: BuildingSheetModel;
  readonly detent: SheetDetent;
  readonly headerStatus: BuildingHeaderStatus;
  readonly stove: StoveSheetModel | null;
  readonly config: SimConfig;
  readonly world: WorldState;
  readonly onCommands: (commands: readonly SimCommand[]) => void;
  readonly onDetent: (d: SheetDetent) => void;
  readonly onAction: (model: BuildingSheetModel, action: BuildingSheetAction) => void;
  readonly onRelocate: (buildingId: number) => void;
  /** 개편 R7 WLD-265 (R7 독립 검수): the relay panel's [특송] opens the trade sheet (pod rows while the relay runs). */
  readonly onOpenTrade: () => void;
  readonly onClose: () => void;
}): React.JSX.Element {
  const model = props.model;
  const hub = model.hub;
  const recipeLabel = (id: import('../../sim/world/types').LockerRecipeId): string =>
    id === 'parts'
      ? KO.buildingSheet.recipeParts
      : id === 'empAmmo'
        ? KO.buildingSheet.recipeEmpAmmo
        : KO.buildingSheet.recipeFirstAidKit;
  const upgradeReasonText =
    hub?.locker?.upgradeRejected === 'requiresPowerPanel'
      ? KO.buildingSheet.hubUpgradeNeedsPanel
      : hub?.locker?.upgradeRejected === 'tierMax'
        ? KO.buildingSheet.hubUpgradeTierMax
        : hub?.locker?.upgradeRejected === 'hubBusy'
          ? KO.buildingSheet.hubUpgradeBusy
          : hub?.locker?.upgradeRejected === 'notUpgradable'
            ? KO.commandRejected.notUpgradable
            : null;
  const powerWord = model.broken
    ? KO.buildingSheet.broken
    : model.shed
      ? KO.buildingSheet.shed
      : model.powered
        ? KO.buildingSheet.powered
        : KO.buildingSheet.unpowered;
  const toggleWord = model.enabled ? KO.buildingSheet.on : KO.buildingSheet.off;
  const toggle =
    props.detent === 'half' ? (
      <button
        type="button"
        className="target-sheet-toggle"
        aria-label={KO.objectSheet.expand}
        onClick={() => props.onDetent('full')}
      >
        <Icon id="expand" size={24} />
      </button>
    ) : (
      <button
        type="button"
        className="target-sheet-toggle"
        aria-label={KO.objectSheet.collapse}
        onClick={() => props.onDetent('half')}
      >
        <Icon id="collapse" size={24} />
      </button>
    );
  const close = (
    <button type="button" className="target-sheet-close" aria-label={KO.app.close} onClick={props.onClose}>
      <Icon id="close" size={24} />
    </button>
  );
  return (
    <div data-sheet="target" data-target-kind="building" className={`target-sheet detent-${props.detent}`}>
      <div className="target-sheet-header">
        <span className="target-sheet-icon">
          <Icon id={model.kind} size={24} />
        </span>
        <span className="target-sheet-title">{KO.buildings[model.kind].label}</span>
        <span className="target-sheet-state">
          {powerWord}
          {props.headerStatus !== null ? (
            <span className="target-sheet-header-status">
              <span className="sheet-status-dot" data-status={props.headerStatus} />
              <span>{KO.buildingHeaderStatus[props.headerStatus]}</span>
            </span>
          ) : null}
          {model.repairRequested ? ` · ${KO.buildingSheet.repairRequested}` : null}
        </span>
        {toggle}
        {close}
      </div>
      <div className="target-sheet-values">
        {model.role === 'fuelGenerator' || model.role === 'solar' ? (
          <div className="target-sheet-row">
            <span className="target-sheet-row-label">{KO.buildingSheet.output}</span>
            <span className="target-sheet-row-value">
              <Icon id="bolt" size={16} />
              <span>{Math.round(model.output)}</span>
            </span>
          </div>
        ) : null}
        {model.role === 'consumer' ? (
          <div className="target-sheet-row">
            <span className="target-sheet-row-label">{KO.buildingSheet.consumption}</span>
            <span className="target-sheet-row-value">
              <Icon id="bolt" size={16} />
              <span>{Math.round(model.consumption)}</span>
            </span>
          </div>
        ) : null}
        {model.generator !== null ? (
          <div className="target-sheet-row">
            <span className="target-sheet-row-label">{KO.buildingSheet.fuel}</span>
            <span className="target-sheet-row-value">
              {Math.round(model.generator.fuel)}/{model.generator.fuelCapacity}
            </span>
          </div>
        ) : null}
        {model.generator !== null ? (
          <div className="target-sheet-row">
            <span className="target-sheet-row-label">{KO.buildingSheet.heat}</span>
            <span className={`target-sheet-row-value${model.generator.heatWarn ? ' heat-warn' : ''}`}>
              {Math.round(model.generator.heat * 100)}%
            </span>
          </div>
        ) : null}
        {model.battery !== null ? (
          <div className="target-sheet-row">
            <span className="target-sheet-row-label">{KO.buildingSheet.stored}</span>
            <span className="target-sheet-row-value">
              {Math.round(model.battery.stored)}/{model.battery.capacity}
            </span>
          </div>
        ) : null}
      </div>
      <div className="target-sheet-verbs">
        {model.canToggle ? (
          <button
            type="button"
            data-sheet-verb="toggleEnabled"
            className="sheet-button"
            onClick={() => props.onAction(model, 'toggleEnabled')}
          >
            <Icon id="powerToggle" size={16} />
            <span>
              {KO.buildingSheet.power} {toggleWord}
            </span>
          </button>
        ) : null}
        {model.generator !== null ? (
          <button
            type="button"
            data-sheet-verb="toggleOverdrive"
            className="sheet-button"
            aria-pressed={model.generator.overdrive}
            onClick={() => props.onAction(model, 'toggleOverdrive')}
          >
            <Icon id="overdrive" size={16} />
            <span>{KO.buildingSheet.overdrive}</span>
          </button>
        ) : null}
        {model.generator !== null ? (
          <button
            type="button"
            data-sheet-verb="toggleAutoRefuel"
            className="sheet-button"
            aria-pressed={model.generator.autoRefuel}
            onClick={() => props.onAction(model, 'toggleAutoRefuel')}
          >
            <Icon id="autoRefuel" size={16} />
            <span>{KO.buildingSheet.autoRefuel}</span>
          </button>
        ) : null}
        {model.broken && !model.repairRequested ? (
          <button
            type="button"
            data-sheet-verb="repair"
            className="sheet-button"
            onClick={() => props.onAction(model, 'repair')}
          >
            <Icon id="repair" size={16} />
            <span>{KO.buildingSheet.repair}</span>
          </button>
        ) : null}
      </div>
      {model.relay !== null ? (
        <div className="target-sheet-verbs" data-relay-panel={model.relay.completed ? 'completed' : model.relay.activated ? 'active' : 'idle'}>
          {model.relay.activated ? (
            <span className="target-sheet-line" data-relay-progress={Math.floor(model.relay.progress * 100)}>
              {model.relay.completed
                ? KO.buildingSheet.relayCompleted
                : formatTemplate(KO.buildingSheet.relayProgress, { p: Math.floor(model.relay.progress * 100) })}
              {model.relay.nextWaveSeconds !== null && !model.relay.completed
                ? ` · ${formatTemplate(KO.buildingSheet.relayNextWave, { s: model.relay.nextWaveSeconds })}`
                : ''}
            </span>
          ) : null}
          {model.relay.activated && !model.relay.completed ? (
            <button type="button" className="sheet-button sheet-button-major" data-relay-action="pod" onClick={props.onOpenTrade}>
              <span>{KO.buildingSheet.relayPod}</span>
            </button>
          ) : null}
          {model.relay.activated ? null : (
            <button
              type="button"
              className="sheet-button sheet-button-major"
              data-relay-action="activate"
              onClick={() => props.onCommands(buildingSheetCommands(model, 'activateRelay', props.config))}
            >
              <span>{KO.buildingSheet.relayActivate}</span>
            </button>
          )}
        </div>
      ) : null}
      {hub !== null ? (
        <div className="target-sheet-body" data-hub-sheet="true">
          {hub.busy ? (
            <div className="target-sheet-row" data-hub-busy={hub.relocating ? 'relocating' : 'upgrading'}>
              <span className="target-sheet-row-value">
                {hub.relocating ? KO.buildingSheet.hubRelocating : KO.buildingSheet.hubUpgrading}
              </span>
            </div>
          ) : null}
          {hub.locker !== null ? (
            <>
              <div className="target-sheet-row" data-hub-tier={hub.locker.tier}>
                <span className="target-sheet-row-label">{KO.buildingSheet.craftSlots}</span>
                <span className="target-sheet-row-value">
                  {formatTemplate(KO.buildingSheet.hubTier, { tier: hub.locker.tier })}
                </span>
              </div>
              <div className="target-sheet-verbs">
                <button
                  type="button"
                  className="sheet-button"
                  data-hub-action="upgrade"
                  disabled={hub.busy || hub.locker.upgradeRejected !== null}
                  onClick={() =>
                    props.onCommands(hubSheetCommands(props.world, model, { kind: 'upgrade' }, props.config))
                  }
                >
                  <span>{KO.buildingSheet.hubUpgrade}</span>
                </button>
                {hub.locker.upgradeCost !== null ? (
                  <span className="target-sheet-tag">
                    {RESOURCE_IDS.filter((r) => (hub.locker!.upgradeCost![r] ?? 0) > 0)
                      .map((r) => `${KO.items[r]} ${hub.locker!.upgradeCost![r] ?? 0}`)
                      .join(' · ')}
                  </span>
                ) : null}
                {upgradeReasonText !== null ? (
                  <span className="target-sheet-tag" data-hub-upgrade-reason={hub.locker.upgradeRejected}>
                    {upgradeReasonText}
                  </span>
                ) : null}
              </div>
              {hub.locker.craftPaused ? (
                <div className="target-sheet-row" data-craft-paused="true">
                  <span className="target-sheet-row-value">{KO.buildingSheet.craftPaused}</span>
                </div>
              ) : null}
              {hub.locker.slots.map((slot, index) => {
                const slotIndex = index as 0 | 1;
                const key = String(slotIndex);
                return (
                  <div key={key} className="target-sheet-row" data-craft-slot={slotIndex}>
                    <span className="target-sheet-row-label">
                      {slot.recipe === null ? KO.buildingSheet.craftEmpty : recipeLabel(slot.recipe)}
                    </span>
                    <span className="target-sheet-row-value">
                      {slot.recipe === null
                        ? '—'
                        : `${formatTemplate(KO.buildingSheet.craftCount, { n: slot.count })} · ${Math.floor(slot.workDone)}`}
                    </span>
                    <span className="target-sheet-verbs">
                      {hub.locker!.recipes.map((recipe) => (
                        <button
                          key={recipe}
                          type="button"
                          className="sheet-chip"
                          data-craft-recipe={recipe}
                          aria-pressed={slot.recipe === recipe}
                          onClick={() =>
                            props.onCommands(
                              hubSheetCommands(
                                props.world,
                                model,
                                {
                                  kind: 'setCraft',
                                  slot: slotIndex,
                                  recipe,
                                  count: slot.recipe === recipe && slot.count > 0 ? slot.count : 1,
                                },
                                props.config,
                              ),
                            )
                          }
                        >
                          {recipeLabel(recipe)}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="sheet-chip"
                        data-craft-empty={slotIndex}
                        onClick={() =>
                          props.onCommands(
                            hubSheetCommands(
                              props.world,
                              model,
                              { kind: 'setCraft', slot: slotIndex, recipe: null, count: 0 },
                              props.config,
                            ),
                          )
                        }
                      >
                        {KO.buildingSheet.craftEmpty}
                      </button>
                    </span>
                  </div>
                );
              })}
            </>
          ) : null}
          {hub.panel !== null ? (
            <div className="target-sheet-verbs">
              <button
                type="button"
                className="sheet-button"
                data-hub-action="toggleCombatPower"
                onClick={() =>
                  props.onCommands(hubSheetCommands(props.world, model, { kind: 'toggleCombatPower' }, props.config))
                }
              >
                <span>
                  {KO.buildingSheet.combatPower} ·{' '}
                  {hub.panel.pendingTarget !== null
                    ? KO.buildingSheet.combatPowerPending
                    : hub.panel.combatPowerOn
                      ? KO.buildingSheet.combatPowerOn
                      : KO.buildingSheet.combatPowerOff}
                </span>
              </button>
            </div>
          ) : null}
          <div className="target-sheet-verbs">
            <button
              type="button"
              className="sheet-button"
              data-hub-action="relocate"
              disabled={!hub.canRelocate}
              onClick={() => props.onRelocate(model.id)}
            >
              <span>{KO.buildingSheet.hubRelocate}</span>
            </button>
          </div>
        </div>
      ) : null}
      {props.stove !== null ? (
        <div className="target-sheet-body">
          <StoveSection model={props.stove} />
        </div>
      ) : null}
    </div>
  );
}

function RoomSheet(props: {
  readonly model: RoomSheetModel;
  readonly detent: SheetDetent;
  readonly onDetent: (d: SheetDetent) => void;
  readonly onClose: () => void;
}): React.JSX.Element {
  const model = props.model;
  const toggle =
    props.detent === 'half' ? (
      <button
        type="button"
        className="target-sheet-toggle"
        aria-label={KO.objectSheet.expand}
        onClick={() => props.onDetent('full')}
      >
        <Icon id="expand" size={24} />
      </button>
    ) : (
      <button
        type="button"
        className="target-sheet-toggle"
        aria-label={KO.objectSheet.collapse}
        onClick={() => props.onDetent('half')}
      >
        <Icon id="collapse" size={24} />
      </button>
    );
  const close = (
    <button type="button" className="target-sheet-close" aria-label={KO.app.close} onClick={props.onClose}>
      <Icon id="close" size={24} />
    </button>
  );
  return (
    <div data-sheet="target" data-target-kind="room" className={`target-sheet detent-${props.detent}`}>
      <div className="target-sheet-header">
        <span className="target-sheet-icon">
          <Icon id="room" size={24} />
        </span>
        <span className="target-sheet-title">{KO.roomSheet.title}</span>
        {toggle}
        {close}
      </div>
      <div className="target-sheet-values">
        <div className="target-sheet-row">
          <span className="target-sheet-row-label">{KO.roomSheet.size}</span>
          <span className="target-sheet-row-value">{formatTemplate(KO.templates.tileCount, { n: model.tileCount })}</span>
        </div>
      </div>
    </div>
  );
}

/**
 * Overhaul R3 field / rack tile sheet (foodLogistics.md "UI 최소 틀"): field = crop + growth + [벼] [고구마] (MAP-111);
 * mushroom rack = growth + power + [켜기] [끄기] (PWR-60); freezer rack = power + cooling; storage rack = title only.
 * Existing sheet rows / buttons only (message AF decision 4).
 */
function TileSheet(props: {
  readonly model: TileSheetModel;
  readonly width: number;
  readonly detent: SheetDetent;
  readonly toggle: React.JSX.Element;
  readonly close: React.JSX.Element;
  readonly onCommands: (commands: readonly SimCommand[]) => void;
}): React.JSX.Element {
  const model = props.model;
  const tool = FOOD_STRUCTURE_TOOL_IDS.find((id) => id === model.kind) ?? null;
  const power = model.power;
  const powerWord =
    power === null
      ? null
      : !power.enabled
        ? KO.tileSheet.manualOff
        : power.powered
          ? KO.buildingSheet.powered
          : KO.buildingSheet.unpowered;
  return (
    <div
      data-sheet="target"
      data-target-kind="tile"
      data-tile-kind={model.kind}
      className={`target-sheet detent-${props.detent}`}
    >
      <div className="target-sheet-header">
        <span className="target-sheet-icon">{tool !== null ? <Icon id={tool} size={24} /> : null}</span>
        <span className="target-sheet-title">{tool !== null ? KO.tools[tool].label : model.kind}</span>
        {props.toggle}
        {props.close}
      </div>
      <div className="target-sheet-values">
        {model.crop !== null ? (
          <div className="target-sheet-row" data-tile-growth={model.growthPct ?? 'empty'}>
            <span className="target-sheet-row-label">{KO.tileSheet.crop}</span>
            <span className="target-sheet-row-value">
              {KO.items[model.crop]} ·{' '}
              {model.growthPct === null
                ? KO.tileSheet.empty
                : formatTemplate(KO.tileSheet.growth, { pct: model.growthPct })}
            </span>
          </div>
        ) : null}
        {powerWord !== null ? (
          <div className="target-sheet-row">
            <span className="target-sheet-row-label">{KO.tileSheet.power}</span>
            <span className="target-sheet-row-value">{powerWord}</span>
          </div>
        ) : null}
        {model.coolingPct !== null ? (
          <div className="target-sheet-row">
            <span className="target-sheet-row-value">{formatTemplate(KO.tileSheet.cooling, { pct: model.coolingPct })}</span>
          </div>
        ) : null}
      </div>
      {model.fieldCrops.length > 0 ? (
        <div className="target-sheet-verbs" role="group" aria-label={KO.tileSheet.switchCrop} title={KO.tileSheet.switchCrop}>
          {model.fieldCrops.map((crop) => {
            const commands = tileCropCommands(model, crop, props.width);
            return (
              <button
                key={crop}
                type="button"
                className="sheet-chip"
                data-field-crop={crop}
                aria-pressed={model.crop === crop}
                onClick={() => {
                  if (commands.length > 0) props.onCommands(commands);
                }}
              >
                {KO.items[crop]}
              </button>
            );
          })}
        </div>
      ) : null}
      {power !== null && power.manualToggle ? (
        <div className="target-sheet-verbs">
          {[true, false].map((enabled) => {
            const commands = tileModuleCommands(model, enabled, props.width);
            return (
              <button
                key={String(enabled)}
                type="button"
                className="sheet-chip"
                data-tile-module={enabled ? 'on' : 'off'}
                aria-pressed={power.enabled === enabled}
                onClick={() => {
                  if (commands.length > 0) props.onCommands(commands);
                }}
              >
                {enabled ? KO.tileSheet.on : KO.tileSheet.off}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

/**
 * PR-W3-3A ORD-38 individual draft toggle in the colonist sheet header. Shown with the combat hero (a formation preset,
 * a draft, a warning or combat — the peacetime sheet without any formation stays unchanged), living colonists only.
 */
function draftButton(
  world: WorldState,
  id: ColonistId,
  config: SimConfig,
  onCommands: (commands: readonly SimCommand[]) => void,
): React.JSX.Element | null {
  const toggle = draftToggleModel(world, id);
  if (!toggle.enabled) return null;
  if (!toggle.drafted && combatControlsModel(world, config).hero === null) return null;
  const entry = toggle.drafted ? KO.combat.buttons.undraft : KO.combat.buttons.draft;
  return (
    <button
      type="button"
      className={`target-sheet-draft${toggle.drafted ? ' active' : ''}`}
      data-draft-toggle={toggle.drafted ? 'drafted' : 'free'}
      aria-pressed={toggle.drafted}
      title={entry.tip}
      onClick={() => onCommands([draftCommand(world, id)])}
    >
      <Icon id="draft" size={18} />
      <span>{entry.label}</span>
    </button>
  );
}

export function TargetSheet(props: {
  readonly world: WorldState;
  readonly target: TargetRef;
  readonly detent: SheetDetent;
  readonly config: SimConfig;
  readonly followId: ColonistId | null;
  readonly onCommands: (commands: readonly SimCommand[]) => void;
  readonly onDetent: (d: SheetDetent) => void;
  readonly onObjectAction: (model: ObjectSheetModel, action: ObjectSheetAction) => void;
  readonly onBuildingAction: (model: BuildingSheetModel, action: BuildingSheetAction) => void;
  readonly onRelocate?: (buildingId: number) => void;
  readonly onOpenTrade?: () => void;
  readonly onClose: () => void;
}): React.JSX.Element | null {
  const detent = props.detent;
  const toggle =
    detent === 'half' ? (
      <button
        type="button"
        className="target-sheet-toggle"
        aria-label={KO.objectSheet.expand}
        onClick={() => props.onDetent('full')}
      >
        <Icon id="expand" size={24} />
      </button>
    ) : (
      <button
        type="button"
        className="target-sheet-toggle"
        aria-label={KO.objectSheet.collapse}
        onClick={() => props.onDetent('half')}
      >
        <Icon id="collapse" size={24} />
      </button>
    );
  const close = (
    <button type="button" className="target-sheet-close" aria-label={KO.app.close} onClick={props.onClose}>
      <Icon id="close" size={24} />
    </button>
  );

  if (props.target.kind === 'colonist') {
    const id = props.target.id;
    if (!props.world.colonistIds.includes(id)) return null;
    const index = props.world.colonistIds.indexOf(id);
    const health = props.world.healthById[id];
    if (health === undefined) return null;
    const color = colonistAppearances(props.world)[id]?.shirtColour;
    const life = props.world.lifeById[id] ?? 'active';
    const stateText = `${KO.lifeStates[life]} · ${KO.activities[colonistActivity(props.world.jobById[id] ?? null)]}`;
    return (
      <div data-sheet="target" data-target-kind="colonist" className={`target-sheet detent-${detent}`}>
        <div className="target-sheet-header">
          <span className="target-sheet-icon" style={{ color }}>
            <Icon id="colonist" size={24} />
          </span>
          <span className="target-sheet-title">{formatTemplate(KO.templates.colonistName, { n: index + 1 })}</span>
          <span className="target-sheet-state">{stateText}</span>
          {props.followId === id ? <span className="target-sheet-tag">{KO.colonistSheet.following}</span> : null}
          {draftButton(props.world, id, props.config, props.onCommands)}
          {toggle}
          {close}
        </div>
        {detent === 'full' ? (
          <div className="target-sheet-body">
            <MoodBlock world={props.world} colonistId={id} config={props.config} />
            <h2 className="sheet-section-title">{KO.colonistSheet.health}</h2>
            <HealthLine health={health} life={life} config={props.config.health} />
            <NeedsBlock
              world={props.world}
              colonistId={id}
              config={props.config}
              onCommands={props.onCommands}
            />
          </div>
        ) : (
          <div className="target-sheet-body">
            <HealthLine health={health} life={life} config={props.config.health} />
            <MoodBlock world={props.world} colonistId={id} config={props.config} compact />
            <NeedsBlock
              world={props.world}
              colonistId={id}
              config={props.config}
              compact
              onCommands={props.onCommands}
            />
          </div>
        )}
      </div>
    );
  }

  if (props.target.kind === 'building') {
    const model = buildingSheetModel(props.world, props.target.id, props.config);
    if (model === null) return null;
    const stove = stoveSheetModel(props.world, props.target.id, props.config);
    return (
      <BuildingSheet
        model={model}
        detent={detent}
        headerStatus={buildingHeaderStatus(model)}
        stove={stove}
        config={props.config}
        world={props.world}
        onCommands={props.onCommands}
        onDetent={props.onDetent}
        onAction={props.onBuildingAction}
        onRelocate={props.onRelocate ?? (() => undefined)}
        onOpenTrade={props.onOpenTrade ?? (() => undefined)}
        onClose={props.onClose}
      />
    );
  }

  if (props.target.kind === 'tile') {
    const model = tileSheetModel(props.world, props.target.tile, props.config);
    if (model === null) return null;
    return (
      <TileSheet
        model={model}
        width={props.world.map.width}
        detent={detent}
        toggle={toggle}
        close={close}
        onCommands={props.onCommands}
      />
    );
  }

  if (props.target.kind === 'room') {
    const model = roomSheetModel(props.world, props.target.roomId, props.config);
    if (model === null) return null;
    return <RoomSheet model={model} detent={detent} onDetent={props.onDetent} onClose={props.onClose} />;
  }

  const model = objectSheetModel(props.world, props.target.tile, props.config);
  if (model === null) {
    // 개편 R8 WRP-14 (SSOT Q9-1): the orbital beam node — info only, the act-1 tip line while the relay is not done.
    const beam = beamNodeSheetModel(props.world, props.target.tile);
    if (beam === null) return null;
    return (
      <div data-sheet="target" data-target-kind="beamNode" className={`target-sheet detent-${detent}`}>
        <div className="target-sheet-header">
          <span className="target-sheet-title">{KO.objects.orbitalBeamNode.label}</span>
          {close}
        </div>
        {beam.act1 ? (
          <div className="target-sheet-body">
            <span className="target-sheet-line" data-beam-tip="act1">
              {KO.objects.orbitalBeamNode.tip}
            </span>
          </div>
        ) : null}
      </div>
    );
  }
  return (
    <div data-sheet="target" data-target-kind="object" className={`target-sheet detent-${detent}`}>
      <div className="target-sheet-header">
        <span className="target-sheet-icon">
          <Icon id={model.designation} size={24} />
        </span>
        <span className="target-sheet-title">{KO.objects[model.object].label}</span>
        {model.designated ? <span className="target-sheet-state">{KO.objectSheet.designated}</span> : null}
        {toggle}
        {close}
      </div>
      <div className="target-sheet-verbs">
        {model.designated ? (
          <button
            type="button"
            data-sheet-verb="cancel"
            className="sheet-button"
            onClick={() => props.onObjectAction(model, 'cancel')}
          >
            {KO.objectSheet.cancel}
          </button>
        ) : (
          <button
            type="button"
            data-sheet-verb="designate"
            className="sheet-button"
            onClick={() => props.onObjectAction(model, 'designate')}
          >
            {KO.tools[model.designation].label}
          </button>
        )}
        {model.clusterTiles.length >= 2 ? (
          <button
            type="button"
            data-sheet-verb="designateCluster"
            className="sheet-button"
            disabled={model.clusterOpenTiles.length === 0}
            onClick={() => props.onObjectAction(model, 'designateCluster')}
          >
            {KO.objectSheet.clusterAll}
            <span className="target-sheet-badge">{model.clusterOpenTiles.length}</span>
          </button>
        ) : null}
      </div>
      {detent === 'full' ? (
        <div className="target-sheet-body">
          <h2 className="sheet-section-title">{KO.objectSheet.yield}</h2>
          <div className="target-sheet-row">
            {RESOURCE_IDS.filter((id) => (model.yield[id] ?? 0) > 0).map((id) => (
              <span key={id} className="target-sheet-yield">
                <Icon id={id} size={16} />
                <span>{model.yield[id] ?? 0}</span>
              </span>
            ))}
          </div>
          {model.clusterTiles.length >= 2 ? (
            <div className="target-sheet-row">
              <span className="target-sheet-row-label">{KO.objectSheet.clusterPieces}</span>
              <span className="target-sheet-row-value">{model.clusterTiles.length}</span>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
