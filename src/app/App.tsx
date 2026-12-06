import { HOST_CONFIG } from '../data/hostConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import { VIEW_CONFIG } from '../data/viewConfig';
import { confirmStartDraft } from '../sim/world';
import { KO } from '../ui/i18n/ko';
import { causeChipTap } from '../ui/alerts';
import { Icon } from '../ui/Icon';
import { CauseChips } from '../ui/hud/CauseChips';
import { DeathBanner } from '../ui/hud/DeathBanner';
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
import { FacilitySheet } from '../ui/sheets/FacilitySheet';
import { TargetSheet } from '../ui/sheets/TargetSheet';
import { StartSetup } from '../ui/setup/StartSetup';
import type { CauseChipModel } from '../ui/types/alerts';
import { GameCanvas } from './GameCanvas';
import { useGameSession } from './hooks/useGameSession';
import { useSaveSlots } from './hooks/useSaveSlots';
import { useSelection } from './hooks/useSelection';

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
  });
  const save = useSaveSlots({
    runtime: session.runtime,
    slots: session.slots,
    hubOpen: session.hubOpen,
    hubPage: currentHubPage(session.hubNav),
    resetInteraction: sel.resetInteraction,
    keepHubPaused: session.keepHubPaused,
    resetCameraForWorld: session.resetCameraForWorld,
    resetAlerts: session.resetAlerts,
  });

  const handleBaseReturn = (): void => {
    if (session.centerCameraOnHatch()) sel.setFollowId(null);
  };

  const handleChipTap = (chip: CauseChipModel): void => {
    const tap = causeChipTap(chip, VIEW_CONFIG);
    if (session.jumpCameraTo(tap.at)) sel.setFollowId(null);
    if (tap.selectColonistId !== null) sel.selectColonist(tap.selectColonistId);
    if (tap.lens !== null) session.setActiveLens(tap.lens);
  };

  const handleBannerJump = (): void => {
    session.handleBannerJump();
    sel.setFollowId(null);
  };

  /** AI-36 [해치 개방]: confirm -> replace -> alerts -> interaction -> camera -> close (day 1 06:00, unpaused, 1x). */
  const handleSetupConfirm = (): void => {
    const draft = session.setupDraft;
    if (draft === null) return;
    const next = confirmStartDraft(draft, SIM_CONFIG);
    session.runtime.replaceWorld(next);
    session.resetAlerts();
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
        onTap={sel.handleTap}
        onSecondaryTap={sel.runEscape}
        onSelectStart={sel.handleSelectStart}
        onSelectMove={sel.handleSelectMove}
        onSelectEnd={sel.handleSelectEnd}
        onSelectCancel={sel.handleSelectCancel}
        onCameraPreset={session.handleCameraPreset}
        onUserPan={() => sel.setFollowId(null)}
        onHatchVisibility={session.setHatchVisible}
      />
      {session.setupModel === null ? (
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
          <CauseChips
            chips={session.causeChips}
            lensBarOpen={session.lensOpen}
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
          <ModeButtons
            mode={sel.mode}
            onMode={sel.handleMode}
            showBaseReturn={!session.hatchVisible}
            onBaseReturn={handleBaseReturn}
            longPressMs={VIEW_CONFIG.longPressMs}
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
            onFacility={() => sel.setFacilitySheetOpen(true)}
            onRotate={sel.handleFacilityRotate}
            longPressMs={VIEW_CONFIG.longPressMs}
          />
          <DeathBanner
            model={session.deathBannerModel}
            onJump={handleBannerJump}
            onConfirm={session.handleBannerConfirm}
            longPressMs={VIEW_CONFIG.longPressMs}
          />
          {sel.mode === 'build' && sel.facilitySheetOpen ? (
            <FacilitySheet
              view={VIEW_CONFIG}
              world={session.world}
              config={SIM_CONFIG}
              onPick={sel.handleFacilityPick}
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
              developerPanel={
                <DeveloperPanel
                  world={session.world}
                  fps={session.hud.fps}
                  host={HOST_CONFIG}
                  onNewMap={save.handleNewMap}
                  onRandomMap={save.handleRandomMap}
                  onCommand={session.handleCommand}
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
        />
      )}
      {session.portrait ? (
        <div className="rotate-hint">
          <Icon id="rotate" size={48} />
          <span>{KO.app.rotateDevice}</span>
        </div>
      ) : null}
    </div>
  );
}
