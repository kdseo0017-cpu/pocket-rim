import { useEffect, useRef, useState } from 'react';
import { HOST_CONFIG } from '../data/hostConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import { VIEW_CONFIG } from '../data/viewConfig';
import { createTopDownProjection, screenToTilePos } from '../render';
import { confirmStartDraft } from '../sim/world';
import { KO } from '../ui/i18n/ko';
import { causeChipTap, citadelGateWarningChip, crisisChips, firstRaidWarningChip } from '../ui/alerts';
import { Icon } from '../ui/Icon';
import { CauseChips } from '../ui/hud/CauseChips';
import { CombatControls, DismissConfirm, RaidBanner, RaidResultCard, SupportAimHint } from '../ui/hud/CombatHud';
import {
  CombatAux,
  CombatBuildReturn,
  CombatDock,
  CombatNotice,
  CombatTopBar,
  WorkOrderHint,
} from '../ui/hud/CombatScreen';
import { SPELL_CARD_ICONS } from '../ui/combatScreen';
import { spellCardForPulse, withCardRangeCircle } from '../ui/combatScreen';
import { supportAimLabel } from '../ui/aimLabel';
import { SupportAimLabel } from '../ui/hud/SupportAimLabel';
import { ContextBar, PlacementHint } from '../ui/hud/ContextBar';
import { DefeatBanner } from '../ui/hud/DefeatBanner';
import { ModeButtons } from '../ui/hud/ModeButtons';
import { ResourceBar } from '../ui/hud/ResourceBar';
import { Roster } from '../ui/hud/Roster';
import { TimeControl } from '../ui/hud/TimeControl';
import { ToolTray } from '../ui/hud/ToolTray';
import { TopLeftStatus } from '../ui/hud/TopLeftStatus';
import { TopRightControls } from '../ui/hud/TopRightControls';
import { DeveloperPanel } from '../ui/hub/DeveloperPanel';
import { Hub } from '../ui/hub/Hub';
import { currentHubPage } from '../ui/colonyHub';
import { SavePanel } from '../ui/hub/SavePanel';
import { VersionDialog } from '../ui/hub/VersionDialog';
import { SettingsPanel } from '../ui/hub/SettingsPanel';
import { BuildCardRow } from '../ui/sheets/BuildCardRow';
import { MusterSheet } from '../ui/sheets/MusterSheet';
import { TradeSheet } from '../ui/sheets/TradeSheet';
import { act1ChipModels, tradeSheetModel } from '../ui/act1';
import type { Act1ChipModel } from '../ui/act1';
import { SupportPopup } from '../ui/sheets/SupportPopup';
import { TargetSheet } from '../ui/sheets/TargetSheet';
import { StartSetup } from '../ui/setup/StartSetup';
import type { CauseChipModel } from '../ui/types/alerts';
import type { MusterChoice } from '../ui/types/combat';
import { GameCanvas } from './GameCanvas';
import { combatSecondaryTap, useCombatHud } from './hooks/useCombatHud';
import { useBuildingCardArt } from './hooks/useBuildingCardArt';
import { useGameSession } from './hooks/useGameSession';
import { useSaveSlots } from './hooks/useSaveSlots';
import { useSelection } from './hooks/useSelection';

/** Tile index → its centre (camera jump target). */
const tileCentreOfIndex = (width: number, tile: number) => ({ x: (tile % width) + 0.5, y: Math.floor(tile / width) + 0.5 });

export function App(): React.JSX.Element {
  const session = useGameSession();
  const sel = useSelection({
    runtime: session.runtime,
    world: session.world,
    lensOpen: session.lensOpen,
    setLensOpen: session.setLensOpen,
    setActiveLens: session.setActiveLens,
    lensOverlay: session.lensOverlay,
    hubOpen: session.hubOpen,
    closeHub: session.closeHub,
    setupOpen: session.setupModel !== null,
    apiRef: session.apiRef,
    spawnTile: () => {
      // CoC build UI: a catalog card puts the ghost at the centre of the map area above the bottom card row.
      const camera = session.cameraRef.current;
      if (camera === null) return null;
      const viewport = session.viewportRef.current;
      const projection = createTopDownProjection(camera, viewport);
      const reserved = Math.min(VIEW_CONFIG.placementSpawn.reservedBottomPx, viewport.height / 2);
      const map = session.world.map;
      return screenToTilePos(projection, viewport.width / 2, (viewport.height - reserved) / 2, {
        width: map.width,
        height: map.height,
      });
    },
  });
  const combat = useCombatHud({
    runtime: session.runtime,
    world: session.world,
    haptic: session.haptic,
    audio: session.audio,
    onJump: (at) => {
      if (session.jumpCameraTo(at)) sel.setFollowId(null);
    },
    getZoom: () => session.cameraRef.current?.zoom ?? 20,
  });
  const aimLabelRef = useRef<HTMLElement | null>(null);
  const cardArt = useBuildingCardArt();
  const resetAlerts = (): void => {
    session.resetAlerts();
    combat.reset();
  };
  const save = useSaveSlots({
    runtime: session.runtime,
    slots: session.slots,
    hubOpen: session.hubOpen,
    hubPage: currentHubPage(session.hubNav),
    resetInteraction: sel.resetInteraction,
    keepHubPaused: session.keepHubPaused,
    resetCameraForWorld: session.resetCameraForWorld,
    resetAlerts,
  });

  // UX-14: combat hides [건설][명령] and ends a build / command mode (its pending selection is not kept — PR-W3-3A).
  const inCombat = combat.phase === 'combat';
  const cardRowOpen = sel.mode === 'build' && sel.facilitySheetOpen;
  useEffect(() => {
    if (inCombat && sel.mode !== 'select') sel.handleMode(sel.mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inCombat]);

  // UX-12 v4 (director 2026-12-13): the mustered formation swaps the whole domestic HUD for the combat screen. Its
  // [건설] opens the build screen briefly (build mode) and its own return button closes it back to the combat screen.
  const combatScreen = combat.screen === 'combat';
  const combatBuild = combatScreen && sel.mode === 'build';
  useEffect(() => {
    if (combatScreen && sel.mode !== 'select') sel.handleMode(sel.mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [combatScreen]);
  const aimingSpell = combat.aim === null ? null : spellCardForPulse(combat.aim.kind);
  const workIndex = combat.workActorId === null ? null : session.world.colonistIds.indexOf(combat.workActorId);
  // UX-12 v4 card tap → that colonist's white weapon-range circle (PR #52 colonistRangeCircle), next to the circles the
  // map / roster selection drew into the same overlay this render (useSelection writes it on every render too).
  const overlay = sel.overlayRef.current;
  const rangeCircles = withCardRangeCircle(
    overlay.rangeCircles ?? [],
    session.world,
    combatScreen && !combatBuild ? combat.selectedId : null,
    SIM_CONFIG,
  );
  if (rangeCircles !== overlay.rangeCircles) sel.overlayRef.current = { ...overlay, rangeCircles };

  const jumpTo = (at: { readonly x: number; readonly y: number }): void => {
    if (session.jumpCameraTo(at)) sel.setFollowId(null);
  };

  /** UX-08 [전투 준비 시트] choice: leave a build / command mode, muster, camera to the defence line. */
  const handleMusterPick = (choice: MusterChoice): void => {
    if (sel.mode !== 'select') sel.handleMode(sel.mode);
    jumpTo(combat.handleMuster(choice));
  };

  /** PR-W3-3A [전투 테스트 바로 시작] (start screen / developer page). */
  const handleQuickRaid = (): void => {
    session.startRaidPreset();
    combat.reset();
    sel.resetInteraction();
  };

  const handleBaseReturn = (): void => {
    if (session.centerCameraOnHatch()) sel.setFollowId(null);
  };

  /** 개편 R7: relay chip = camera to the relay; caravan chip = the trade sheet. */
  const [tradeOpen, setTradeOpen] = useState(false);
  const handleAct1ChipTap = (chip: Act1ChipModel): void => {
    if (chip.kind === 'caravan') {
      setTradeOpen(true);
      return;
    }
    const building = chip.buildingId === null ? undefined : session.world.map.buildingsById[chip.buildingId];
    if (building !== undefined) jumpTo(tileCentreOfIndex(session.world.map.width, building.anchorTile));
  };

  const handleChipTap = (chip: CauseChipModel): void => {
    const tap = causeChipTap(chip, VIEW_CONFIG);
    if (session.jumpCameraTo(tap.at)) sel.setFollowId(null);
    if (tap.selectColonistId !== null) sel.selectColonist(tap.selectColonistId);
    if (tap.lens !== null) session.setActiveLens(tap.lens);
  };

  /** AI-36 [해치 개방]: confirm -> replace -> alerts -> interaction -> camera -> close (day 1 06:00, unpaused, 1x). */
  const handleSetupConfirm = (): void => {
    const draft = session.setupDraft;
    if (draft === null) return;
    const next = confirmStartDraft(draft, SIM_CONFIG);
    session.runtime.replaceWorld(next);
    resetAlerts();
    sel.resetInteraction();
    session.resetCameraForWorld(next);
    session.finishSetup();
  };

  return (
    <div className="app">
      <GameCanvas
        runtime={session.runtime}
        cameraRef={session.cameraRef}
        viewportRef={session.viewportRef}
        overlayRef={sel.overlayRef}
        followRef={sel.followRef}
        apiRef={session.apiRef}
        dragMode={sel.dragMode}
        onTap={(point, tile) => {
          if (combat.handleAimTap(tile)) return;
          if (combat.handleWorkTap(tile)) return;
          sel.handleTap(point, tile);
        }}
        onSecondaryTap={() => {
          if (!combatSecondaryTap(combat)) sel.runEscape();
        }}
        onHoverTile={combat.aim !== null ? combat.handleAimHover : undefined}
        onSelectStart={sel.handleSelectStart}
        onSelectMove={sel.handleSelectMove}
        onSelectEnd={sel.handleSelectEnd}
        onSelectCancel={sel.handleSelectCancel}
        onCameraPreset={session.handleCameraPreset}
        onUserPan={() => sel.setFollowId(null)}
        onHatchVisibility={session.setHatchVisible}
        juiceRef={combat.juiceRef}
        combatOverlayRef={combat.overlayRef}
        aimLabelRef={aimLabelRef}
        onHandleTap={sel.handleHandleTap}
        onHandleDrag={sel.handleHandleDrag}
      />
      {session.setupModel === null ? (
        <>
          {combatScreen ? (
            combatBuild ? (
              <>
                <ResourceBar world={session.world} cost={sel.resourceBarCost} view={VIEW_CONFIG} />
                <CombatBuildReturn onPress={() => sel.handleMode('build')} longPressMs={VIEW_CONFIG.longPressMs} />
              </>
            ) : (
              <>
                {combat.top !== null ? <CombatTopBar model={combat.top} longPressMs={VIEW_CONFIG.longPressMs} /> : null}
                <CombatDock
                  cards={combat.cards}
                  ammo={combat.ammoButtons}
                  spells={combat.spells}
                  aimingSpell={aimingSpell}
                  selectedId={combat.selectedId}
                  workActorId={combat.workActorId}
                  assetBase={import.meta.env.BASE_URL}
                  view={VIEW_CONFIG}
                  onSelect={combat.handleCardSelect}
                  onCover={combat.handleCoverToggle}
                  onTend={combat.handleTend}
                  onSmoke={combat.handleSmoke}
                  onWork={combat.handleWork}
                  onAmmo={combat.handleAmmo}
                  onSpell={combat.handleSpell}
                  longPressMs={VIEW_CONFIG.longPressMs}
                />
                <CombatAux
                  paused={session.world.paused}
                  speed={session.world.speed}
                  speedOptions={SIM_CONFIG.world.speedOptions}
                  mopUp={combat.mopUp}
                  mopUpSpeed={VIEW_CONFIG.combatHud.mopUpSpeed}
                  onDismiss={() => combat.handleHero('dismiss')}
                  onPause={session.handlePause}
                  onSpeed={session.handleSpeed}
                  onMopUp={combat.handleMopUp}
                  onBuild={() => sel.handleMode('build')}
                  longPressMs={VIEW_CONFIG.longPressMs}
                />
                <SupportAimHint
                  kind={combat.aim?.kind ?? null}
                  label={aimingSpell === null ? undefined : KO.combatScreen.spells[aimingSpell].label}
                  icon={aimingSpell === null ? undefined : SPELL_CARD_ICONS[aimingSpell]}
                  placement="combat"
                />
                <WorkOrderHint index={workIndex} />
                <CombatNotice text={combat.notice} />
              </>
            )
          ) : (
            <>
              <TopLeftStatus
                world={session.world}
                host={HOST_CONFIG}
                view={VIEW_CONFIG}
                config={SIM_CONFIG}
                onTempToggle={session.handleTempToggle}
                onPowerToggle={session.handlePowerToggle}
                onFoodTap={session.handleOpenInventory}
                onPreview={session.setPreviewLens}
              />
              {sel.mode === 'select' ? (
                <Roster
                  world={session.world}
                  config={SIM_CONFIG}
                  selectedId={sel.selectedColonist}
                  followId={sel.followId}
                  onTap={sel.handleRosterTap}
                  onDoubleTap={sel.handleRosterDoubleTap}
                  view={VIEW_CONFIG}
                />
              ) : (
                <ResourceBar
                  world={session.world}
                  cost={sel.resourceBarCost}
                  view={VIEW_CONFIG}
                />
              )}
              <TopRightControls
                lensOpen={session.lensOpen}
                zoomPreset={session.zoomPreset}
                activeLens={session.activeLens}
                onLens={() => session.setLensOpen((open) => !open)}
                onPreset={session.handlePreset}
                onLensToggle={session.handleLensToggle}
                onHub={session.handleOpenHub}
                longPressMs={VIEW_CONFIG.longPressMs}
              />
              <RaidBanner
                model={combat.banner}
                lensBarOpen={session.lensOpen}
                onJump={jumpTo}
                longPressMs={VIEW_CONFIG.longPressMs}
              />
              <CauseChips
                chips={session.causeChips}
                lockerWarning={firstRaidWarningChip(session.world, SIM_CONFIG)}
                gateWarning={citadelGateWarningChip(session.world, SIM_CONFIG)}
                crisisChips={crisisChips(session.world, SIM_CONFIG, VIEW_CONFIG)}
                onCrisisTap={(chip) => {
                  jumpTo(chip.at);
                  if (chip.lens !== null) session.setActiveLens(chip.lens);
                }}
                act1Chips={act1ChipModels(session.world, SIM_CONFIG)}
                onAct1Tap={handleAct1ChipTap}
                lensBarOpen={session.lensOpen}
                belowRaidBanner={combat.banner !== null}
                onTap={handleChipTap}
                onDismiss={session.handleChipDismiss}
                longPressMs={VIEW_CONFIG.longPressMs}
                swipePx={VIEW_CONFIG.dragThresholdPx}
              />
              <TimeControl
                paused={session.world.paused}
                speed={session.world.speed}
                speedOptions={SIM_CONFIG.world.speedOptions}
                onPause={session.handlePause}
                onSpeed={session.handleSpeed}
                longPressMs={VIEW_CONFIG.longPressMs}
              />
              {inCombat ? null : (
                <ModeButtons
                  mode={sel.mode}
                  onMode={sel.handleMode}
                  showBaseReturn={!session.hatchVisible}
                  onBaseReturn={handleBaseReturn}
                  longPressMs={VIEW_CONFIG.longPressMs}
                />
              )}
              <CombatControls
                model={combat.controls}
                aiming={combat.aim !== null}
                onSupport={combat.handleOpenSupport}
                onAimCancel={combat.handleAimCancel}
                onHero={combat.handleHero}
                heroTipLines={combat.heroTipLines}
                longPressMs={VIEW_CONFIG.longPressMs}
              />
              <SupportAimHint kind={combat.aim?.kind ?? null} />
            </>
          )}
          <div className={`bottom-dock${cardRowOpen ? ' over-cards' : ''}`}>
            <ContextBar
              actions={sel.contextActions}
              onAction={sel.handleContext}
              longPressMs={VIEW_CONFIG.longPressMs}
              outward={sel.outward}
            />
            <ToolTray
              mode={sel.mode}
              tool={sel.tool}
              onTool={sel.handleTool}
              selectionCount={sel.selectionCount}
              validCount={sel.validCount}
              onConfirm={sel.handleTrayConfirm}
              onClear={sel.handleTrayClear}
              canUndo={session.canUndo}
              onUndo={session.handleUndo}
              facilitySelected={sel.facilitySelected}
              contextShown={sel.contextActions.length > 0}
              onFacility={() => sel.setFacilitySheetOpen((open) => !open)}
              longPressMs={VIEW_CONFIG.longPressMs}
            />
          </div>
          <PlacementHint reason={sel.placementReason} />
          {/* 개편 R1 WLD-176: hidden while the hub is open ([불러오기] opens ≡ › 시스템 › 저장 over the field). */}
          <DefeatBanner
            model={session.hubOpen ? null : session.defeatBannerModel}
            onNewGame={session.handleNewGame}
            onLoad={session.handleDefeatLoad}
          />
          <RaidResultCard
            model={combat.result}
            stacked={session.defeatBannerModel !== null}
            onClose={combat.handleResultClose}
          />
          <DismissConfirm
            placement={combatScreen ? 'combat' : 'domestic'}
            open={combat.dismissConfirm}
            onConfirm={combat.handleDismissConfirm}
            onCancel={combat.handleDismissCancel}
          />
          <SupportAimLabel
            label={supportAimLabel(
              combat.aim,
              combat.support,
              combatScreen && aimingSpell !== null ? KO.combatScreen.spells[aimingSpell].label : undefined,
              combatScreen ? combat.spells : undefined,
            )}
            labelRef={aimLabelRef}
          />
          {!combatScreen && combat.supportOpen && combat.support !== null && combat.tips !== null ? (
            <SupportPopup
              model={combat.support}
              onPulse={combat.handlePickPulse}
              onAmmo={combat.handleAmmo}
              onClose={combat.handleCloseSupport}
              tips={combat.tips}
              longPressMs={VIEW_CONFIG.longPressMs}
            />
          ) : null}
          {tradeOpen ? (
            <TradeSheet
              model={tradeSheetModel(session.world, SIM_CONFIG)}
              onCommand={(command) => session.runtime.dispatch(command)}
              onClose={() => setTradeOpen(false)}
            />
          ) : null}
          {combat.muster !== null && combat.tips !== null ? (
            <MusterSheet
              model={combat.muster}
              ammoTips={combat.tips.ammo}
              onMuster={handleMusterPick}
              onAmmo={combat.handleAmmo}
              onClose={combat.handleMusterClose}
              longPressMs={VIEW_CONFIG.longPressMs}
            />
          ) : null}
          {cardRowOpen ? (
            <BuildCardRow
              view={VIEW_CONFIG}
              world={session.world}
              config={SIM_CONFIG}
              art={cardArt}
              activeKind={sel.facilityKind}
              onPick={sel.handleFacilityPick}
              onPickTool={sel.handleTool}
              onClose={() => sel.setFacilitySheetOpen(false)}
              longPressMs={VIEW_CONFIG.longPressMs}
            />
          ) : null}
          {sel.mode === 'select' && sel.target !== null ? (
            <TargetSheet
              world={session.world}
              target={sel.target}
              detent={sel.detent}
              config={SIM_CONFIG}
              followId={sel.followId}
              onCommands={(commands) => {
                for (const command of commands) session.handleCommand(command);
              }}
              onDetent={sel.setDetent}
              onObjectAction={sel.handleObjectAction}
              onBuildingAction={sel.handleBuildingAction}
              onRelocate={sel.handleRelocateStart}
              onOpenTrade={() => setTradeOpen(true)}
              onClose={sel.handleCloseTarget}
            />
          ) : null}
          {session.hubOpen ? (
            <Hub
              nav={session.hubNav}
              onTab={session.handleHubTab}
              onPage={session.handleHubPage}
              onClose={session.closeHub}
              devTools={HOST_CONFIG.debug.devTools}
              world={session.world}
              config={SIM_CONFIG}
              view={VIEW_CONFIG}
              selectedColonist={sel.selectedColonist}
              onCommands={(commands) => {
                for (const command of commands) session.handleCommand(command);
              }}
              savePanel={
                <SavePanel
                  slots={save.slotList}
                  host={HOST_CONFIG}
                  message={save.saveMessage}
                  busy={save.saveBusy}
                  onSave={save.handleSave}
                  onLoad={save.handleLoad}
                  onRemove={save.handleRemove}
                  onExport={save.handleExport}
                  onNewGame={session.handleNewGame}
                  onImportText={save.handleImportText}
                  onImportFile={save.handleImportFile}
                />
              }
              settingsPanel={<SettingsPanel muted={session.muted} onToggleMuted={session.toggleMuted} />}
              developerPanel={
                <DeveloperPanel
                  world={session.world}
                  fps={session.hud.fps}
                  host={HOST_CONFIG}
                  onNewMap={save.handleNewMap}
                  onRandomMap={save.handleRandomMap}
                  onCommand={session.handleCommand}
                  onQuickRaid={handleQuickRaid}
                />
              }
            />
          ) : null}
        </>
      ) : (
        <StartSetup
          model={session.setupModel}
          longPressMs={VIEW_CONFIG.longPressMs}
          onReroll={session.handleSetupReroll}
          onLock={session.handleSetupLock}
          onConfirm={handleSetupConfirm}
          onCancel={session.handleSetupCancel}
          onQuickRaid={handleQuickRaid}
        />
      )}
      {/* Overhaul R0 WLD-161/162: also at boot (old "save:" slots were reset), so over the start screen too. */}
      <VersionDialog
        open={save.versionDialogOpen}
        onCancel={save.closeVersionDialog}
        onNewGame={() => {
          save.closeVersionDialog();
          // Already on the start screen (the boot case): the new game is the one being set up.
          if (session.setupModel === null) session.handleNewGame();
        }}
      />
      {session.portrait ? (
        <div className="rotate-hint">
          <Icon id="rotate" size={48} />
          <span>{KO.app.rotateDevice}</span>
        </div>
      ) : null}
    </div>
  );
}
