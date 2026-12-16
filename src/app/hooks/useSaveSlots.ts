import { useEffect, useState } from 'react';
import { SIM_CONFIG } from '../../data/worldConfig';
import type { GameRuntime } from '../../host/types';
import { exportFileName, exportSaveJson, importSaveJson } from '../../save';
import type { SaveSlots, SlotRef, SlotSummary } from '../../save';
import { createWorld } from '../../sim/world';
import type { WorldState } from '../../sim/world/types';
import { KO } from '../../ui/i18n/ko';
import { saveFailureView } from '../../ui/saveFailure';
import type { HubPageId } from '../../ui/types';
import { randomSeed } from '../seed';

export interface UseSaveSlotsOptions {
  readonly runtime: GameRuntime;
  readonly slots: SaveSlots;
  readonly hubOpen: boolean;
  readonly hubPage: HubPageId;
  readonly resetInteraction: () => void;
  readonly keepHubPaused: (next: WorldState) => void;
  readonly resetCameraForWorld: (next: WorldState) => void;
  readonly resetAlerts: () => void;
}

export interface SaveSlotsController {
  readonly slotList: readonly SlotSummary[];
  readonly saveMessage: { readonly ok: boolean; readonly text: string } | null;
  readonly saveBusy: boolean;
  readonly handleSave: (index: number) => void;
  readonly handleLoad: (ref: SlotRef) => void;
  readonly handleRemove: (ref: SlotRef) => void;
  readonly handleExport: () => void;
  readonly handleImportText: (text: string) => void;
  readonly handleImportFile: (file: File) => void;
  readonly handleNewMap: (seed: number) => void;
  readonly handleRandomMap: () => void;
  /**
   * The "새 버전 — 새 게임" dialog is open: a load / import met a pre-overhaul save (WLD-161 LegacySaveReset), or at
   * boot the pre-overhaul "save:" slots were found and deleted (WLD-162 resetLegacySaves).
   */
  readonly versionDialogOpen: boolean;
  readonly closeVersionDialog: () => void;
}

export function useSaveSlots({
  runtime,
  slots,
  hubOpen,
  hubPage,
  resetInteraction,
  keepHubPaused,
  resetCameraForWorld,
  resetAlerts,
}: UseSaveSlotsOptions): SaveSlotsController {
  const [slotList, setSlotList] = useState<readonly SlotSummary[]>([]);
  const [saveMessage, setSaveMessage] = useState<{ readonly ok: boolean; readonly text: string } | null>(null);
  const [saveBusy, setSaveBusy] = useState(false);
  const [versionDialogOpen, setVersionDialogOpen] = useState(false);

  const refreshSlots = async (): Promise<void> => {
    setSlotList(await slots.list());
  };

  const runSaveAction = async (
    action: () => Promise<{ readonly ok: boolean; readonly text: string } | null>,
  ): Promise<void> => {
    setSaveBusy(true);
    try {
      setSaveMessage(await action());
    } catch (error) {
      // WLD-98: an old (or newer) save is not converted — the "새 버전 — 새 게임" dialog replaces the error line.
      const view = saveFailureView(error);
      if (view.kind === 'versionDialog') {
        setSaveMessage(null);
        setVersionDialogOpen(true);
      } else {
        setSaveMessage({ ok: false, text: view.text });
      }
    } finally {
      setSaveBusy(false);
    }
    await refreshSlots().catch(() => undefined);
  };

  const handleSave = (index: number): void => {
    void runSaveAction(async () => {
      await slots.saveManual(index, runtime.getFrame().currWorld);
      return { ok: true, text: KO.save.saved };
    });
  };

  const handleLoad = (ref: SlotRef): void => {
    void runSaveAction(async () => {
      const next = await slots.load(ref);
      runtime.replaceWorld(next);
      resetAlerts();
      resetInteraction();
      keepHubPaused(next);
      return { ok: true, text: KO.save.loaded };
    });
  };

  const handleRemove = (ref: SlotRef): void => {
    void runSaveAction(async () => {
      await slots.remove(ref);
      return null;
    });
  };

  const handleExport = (): void => {
    const currWorld = runtime.getFrame().currWorld;
    const blob = new Blob([exportSaveJson(currWorld)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = exportFileName(currWorld);
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const handleImportText = (text: string): void => {
    void runSaveAction(async () => {
      const next = importSaveJson(text);
      runtime.replaceWorld(next);
      resetAlerts();
      resetInteraction();
      keepHubPaused(next);
      return { ok: true, text: KO.save.loaded };
    });
  };

  const handleImportFile = (file: File): void => {
    void runSaveAction(async () => {
      const next = importSaveJson(await file.text());
      runtime.replaceWorld(next);
      resetAlerts();
      resetInteraction();
      keepHubPaused(next);
      return { ok: true, text: KO.save.loaded };
    });
  };

  const handleNewMap = (seed: number): void => {
    const next = createWorld(seed, SIM_CONFIG);
    runtime.replaceWorld(next);
    resetAlerts();
    resetInteraction();
    resetCameraForWorld(next);
    keepHubPaused(next);
  };

  const handleRandomMap = (): void => {
    handleNewMap(randomSeed(Math.random));
  };

  // Overhaul R0 WLD-162: once per boot, delete the pre-overhaul slots; if there were any, tell the player (WLD-161).
  useEffect(() => {
    let alive = true;
    slots
      .resetLegacySaves()
      .then((reset) => {
        if (alive && reset !== null) setVersionDialogOpen(true);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [slots]);

  useEffect(() => {
    if (!hubOpen || hubPage !== 'save') return;
    void slots
      .list()
      .then((summaries) => setSlotList(summaries))
      .catch(() => undefined);
  }, [hubOpen, hubPage, slots]);

  return {
    versionDialogOpen,
    closeVersionDialog: () => setVersionDialogOpen(false),
    slotList,
    saveMessage,
    saveBusy,
    handleSave,
    handleLoad,
    handleRemove,
    handleExport,
    handleImportText,
    handleImportFile,
    handleNewMap,
    handleRandomMap,
  };
}
