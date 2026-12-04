/**
 * W2-2 zone sheets (P1a-04): stockpile filter sheet + growing sheet.
 * Display only (ARCH-01): every state change is a SimCommand via onCommands.
 * Numbers (debounce) come from VIEW_CONFIG (ARCH-03).
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { STOCKPILE_PRESET_IDS, VIEW_CONFIG } from '../../data/viewConfig';
import { ITEM_CATEGORIES } from '../../sim/items/types';
import { GROWING_CROP_IDS, STOCKPILE_PRIORITIES } from '../../sim/map/types';
import type { GrowingCropId, StockpileSettings, ZoneSettings } from '../../sim/map/types';
import type { SimCommand, SimConfig, WorldState } from '../../sim/world/types';
import { formatTemplate } from '../hudModel';
import { KO } from '../i18n/ko';
import { Icon } from '../Icon';
import {
  applyStockpileEdit,
  flushZoneSettings,
  growingSheetModel,
  queueZoneSettings,
  stockpileSheetModel,
} from '../needsFood';
import type { SheetDetent, StockpileSheetEdit, ZoneSettingsQueue } from '../types';
import '../panels.css';

const EMPTY_QUEUE: ZoneSettingsQueue = { pending: [] };

function SheetToggle(props: {
  readonly detent: SheetDetent;
  readonly onDetent: (d: SheetDetent) => void;
}): React.JSX.Element {
  return props.detent === 'half' ? (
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
}

function SheetClose(props: { readonly onClose: () => void }): React.JSX.Element {
  return (
    <button type="button" className="target-sheet-close" aria-label={KO.app.close} onClick={props.onClose}>
      <Icon id="close" size={24} />
    </button>
  );
}

/** P1a-04 stockpile sheet (half: presets + priority + category toggles + delete; full: + per-item accordion). */
export function StockpileSheet(props: {
  readonly world: WorldState;
  readonly zoneId: number;
  readonly detent: SheetDetent;
  readonly config: SimConfig;
  readonly onDetent: (d: SheetDetent) => void;
  readonly onClose: () => void;
  readonly onCommands: (commands: readonly SimCommand[]) => void;
}): React.JSX.Element | null {
  const zoneId = props.zoneId;
  const zone = props.world.map.zonesById[zoneId];
  const [local, setLocal] = useState<StockpileSettings | null>(null);
  const queueRef = useRef<ZoneSettingsQueue>(EMPTY_QUEUE);
  const timerRef = useRef<number | null>(null);
  const onCommandsRef = useRef(props.onCommands);
  onCommandsRef.current = props.onCommands;

  const flushNow = (nowMs: number): void => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const result = flushZoneSettings(queueRef.current, nowMs);
    queueRef.current = result.queue;
    if (result.commands.length > 0) onCommandsRef.current(result.commands);
  };

  // Reset the optimistic display when the sheet switches to another zone.
  useEffect(() => {
    setLocal(null);
  }, [zoneId]);

  // Flush the pending debounce when the sheet closes (unmount) or switches zones.
  useEffect(
    () => () => {
      const result = flushZoneSettings(queueRef.current, Number.POSITIVE_INFINITY);
      queueRef.current = result.queue;
      if (result.commands.length > 0) onCommandsRef.current(result.commands);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    },
    [zoneId],
  );

  const baseSettings: StockpileSettings | null =
    zone !== undefined && zone.kind === 'stockpile'
      ? {
          kind: 'stockpile',
          priority: zone.priority,
          allowedCategories: zone.allowedCategories,
          deniedItems: zone.deniedItems,
        }
      : null;
  const displaySettings: StockpileSettings | null = local ?? baseSettings;

  const displayWorld: WorldState = useMemo(() => {
    if (zone === undefined || displaySettings === null) return props.world;
    return {
      ...props.world,
      map: {
        ...props.world.map,
        zonesById: {
          ...props.world.map.zonesById,
          [zoneId]: { ...zone, ...displaySettings },
        },
      },
    };
  }, [props.world, props.config, zone, zoneId, displaySettings]);

  if (zone === undefined || baseSettings === null || displaySettings === null) return null;
  const model = stockpileSheetModel(displayWorld, zoneId, props.config, VIEW_CONFIG);
  if (model === null) return null;

  const handleEdit = (edit: StockpileSheetEdit): void => {
    const nowMs = window.performance.now();
    const next = applyStockpileEdit(displaySettings, edit, VIEW_CONFIG);
    const settings: ZoneSettings = next;
    setLocal(next);
    queueRef.current = queueZoneSettings(queueRef.current, zoneId, settings, nowMs, VIEW_CONFIG);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      flushNow(window.performance.now());
    }, VIEW_CONFIG.zoneFilterDebounceMs);
  };

  const handleDelete = (): void => {
    queueRef.current = {
      pending: queueRef.current.pending.filter((entry) => entry.zoneId !== zoneId),
    };
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    onCommandsRef.current([{ type: 'deleteZone', zoneId }]);
  };

  const summary = `${formatTemplate(KO.templates.tileCount, { n: model.tileCount })} · ${model.usedTiles} ${KO.needsFoodSheet.usedTiles}`;
  return (
    <div data-sheet="target" data-target-kind="zone" className={`target-sheet detent-${props.detent}`}>
      <div className="target-sheet-header">
        <span className="target-sheet-icon">
          <Icon id="stockpile" size={24} />
        </span>
        <span className="target-sheet-title">{KO.needsFoodSheet.stockpileZone}</span>
        <span className="target-sheet-state">{summary}</span>
        <SheetToggle detent={props.detent} onDetent={props.onDetent} />
        <SheetClose onClose={props.onClose} />
      </div>
      <div className="target-sheet-body">
        <div className="sheet-chips" role="group" aria-label={KO.needsFoodSheet.preset}>
          {STOCKPILE_PRESET_IDS.map((id) => (
            <button
              key={id}
              type="button"
              className="sheet-chip"
              aria-pressed={model.preset === id}
              onClick={() => handleEdit({ kind: 'preset', preset: id })}
            >
              {KO.stockpilePresets[id].label}
            </button>
          ))}
          {model.preset === null ? (
            <span className="sheet-chip sheet-chip-selected" aria-pressed="true">
              {KO.needsFoodSheet.customPreset}
            </span>
          ) : null}
        </div>
        <div className="sheet-chips" role="group" aria-label={KO.needsFoodSheet.priority}>
          {STOCKPILE_PRIORITIES.map((priority) => (
            <button
              key={priority}
              type="button"
              className="sheet-chip"
              aria-pressed={model.priority === priority}
              onClick={() => handleEdit({ kind: 'priority', priority })}
            >
              {KO.stockpilePriorities[priority]}
            </button>
          ))}
        </div>
        <div className="sheet-chips" role="group" aria-label={KO.needsFoodSheet.categories}>
          {model.categories.map(({ category, allowed }) => (
            <button
              key={category}
              type="button"
              className="sheet-chip"
              aria-pressed={allowed}
              onClick={() => handleEdit({ kind: 'category', category, allowed: !allowed })}
            >
              {KO.itemCategories[category]}
            </button>
          ))}
        </div>
        {props.detent === 'full' ? (
          <div className="sheet-section">
            <h2 className="sheet-section-title">{KO.needsFoodSheet.items}</h2>
            {ITEM_CATEGORIES.map((category) => {
              const items = model.items.filter((item) => item.category === category);
              if (items.length === 0) return null;
              return (
                <details key={category} className="sheet-accordion">
                  <summary>{KO.itemCategories[category]}</summary>
                  <div className="sheet-chips">
                    {items.map((item) => (
                      <button
                        key={item.itemKind}
                        type="button"
                        className="sheet-chip"
                        aria-pressed={item.allowed}
                        onClick={() =>
                          handleEdit({ kind: 'item', itemKind: item.itemKind, allowed: !item.allowed })
                        }
                      >
                        {KO.items[item.itemKind]}
                      </button>
                    ))}
                  </div>
                </details>
              );
            })}
          </div>
        ) : null}
        <div className="target-sheet-verbs">
          <button type="button" data-sheet-verb="deleteZone" className="sheet-button" onClick={handleDelete}>
            {KO.needsFoodSheet.deleteZone}
          </button>
        </div>
      </div>
    </div>
  );
}

/** P1a-04 growing zone sheet (crop chips + growth / frost summary + delete). */
export function GrowingSheet(props: {
  readonly world: WorldState;
  readonly zoneId: number;
  readonly detent: SheetDetent;
  readonly config: SimConfig;
  readonly onDetent: (d: SheetDetent) => void;
  readonly onClose: () => void;
  readonly onCommands: (commands: readonly SimCommand[]) => void;
}): React.JSX.Element | null {
  const model = growingSheetModel(props.world, props.zoneId, props.config);
  if (model === null) return null;

  const pickCrop = (crop: GrowingCropId | null): void => {
    const settings: ZoneSettings = { kind: 'growing', crop };
    props.onCommands([{ type: 'setZoneSettings', zoneId: props.zoneId, settings }]);
  };

  const summary = `${model.planted}/${formatTemplate(KO.templates.tileCount, { n: model.tileCount })}`;
  return (
    <div data-sheet="target" data-target-kind="zone" className={`target-sheet detent-${props.detent}`}>
      <div className="target-sheet-header">
        <span className="target-sheet-icon">
          <Icon id="growing" size={24} />
        </span>
        <span className="target-sheet-title">{KO.needsFoodSheet.growingZone}</span>
        <span className="target-sheet-state">{summary}</span>
        <SheetToggle detent={props.detent} onDetent={props.onDetent} />
        <SheetClose onClose={props.onClose} />
      </div>
      <div className="target-sheet-body">
        <div className="sheet-chips" role="group" aria-label={KO.needsFoodSheet.crop}>
          {GROWING_CROP_IDS.map((crop) => (
            <button
              key={crop}
              type="button"
              className="sheet-chip"
              aria-pressed={model.crop === crop}
              onClick={() => pickCrop(crop)}
            >
              {KO.items[crop]}
            </button>
          ))}
          <button type="button" className="sheet-chip" aria-pressed={model.crop === null} onClick={() => pickCrop(null)}>
            {KO.needsFoodSheet.fallow}
          </button>
        </div>
        <div className="target-sheet-row">
          <span className="target-sheet-row-label">{KO.needsFoodSheet.planted}</span>
          <span className="target-sheet-row-value">
            {model.planted}/{model.tileCount}
          </span>
        </div>
        <div className="target-sheet-row">
          <span className="target-sheet-row-label">{KO.needsFoodSheet.mature}</span>
          <span className="target-sheet-row-value">{model.mature}</span>
        </div>
        <div className="target-sheet-row">
          <span className="target-sheet-row-label">{KO.needsFoodSheet.growth}</span>
          <span className="target-sheet-row-value">{model.growthPct}%</span>
        </div>
        <div className="target-sheet-row">
          <span className="target-sheet-row-label">{KO.needsFoodSheet.frost}</span>
          <span className={`target-sheet-row-value${model.frostPct > 0 ? ' sheet-warn' : ''}`}>
            {model.frostPct}%
          </span>
        </div>
        <div className="target-sheet-verbs">
          <button
            type="button"
            data-sheet-verb="deleteZone"
            className="sheet-button"
            onClick={() => props.onCommands([{ type: 'deleteZone', zoneId: props.zoneId }])}
          >
            {KO.needsFoodSheet.deleteZone}
          </button>
        </div>
      </div>
    </div>
  );
}
