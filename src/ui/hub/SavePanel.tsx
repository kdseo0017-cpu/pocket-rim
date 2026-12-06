import { useState } from 'react';
import type { ChangeEvent } from 'react';
import type { HostConfig } from '../../data/hostConfig';
import { getGameTime } from '../../host/calendar';
import type { SlotRef, SlotSummary } from '../../save/types';
import { formatClock } from '../hudModel';
import { KO } from '../i18n/ko';

function slotTimeText(tick: number, host: HostConfig): string {
  const time = getGameTime(tick, host);
  return `${time.day}${KO.debug.dayUnit} ${formatClock(time)}`;
}

export function SavePanel(props: {
  readonly slots: readonly SlotSummary[];
  readonly host: HostConfig;
  readonly message: { readonly ok: boolean; readonly text: string } | null;
  readonly busy: boolean;
  readonly onSave: (manualIndex: number) => void;
  readonly onLoad: (ref: SlotRef) => void;
  readonly onRemove: (ref: SlotRef) => void;
  readonly onExport: () => void;
  readonly onNewGame: () => void;
  readonly onImportText: (text: string) => void;
  readonly onImportFile: (file: File) => void;
}): React.JSX.Element {
  const [importText, setImportText] = useState('');

  const onFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    if (file !== undefined) props.onImportFile(file);
    event.target.value = '';
  };

  const onImportTextChange = (event: ChangeEvent<HTMLTextAreaElement>): void => {
    setImportText(event.target.value);
  };

  return (
    <>
      <button type="button" className="sheet-button" data-save-action="newGame" disabled={props.busy} onClick={props.onNewGame}>
        {KO.save.newGame}
      </button>
      <p className="panel-hint">{KO.save.newGameHint}</p>
      <p className="panel-hint">{KO.save.persistHint}</p>
      {props.slots.map((slot) => {
        const kindLabel = slot.kind === 'auto' ? KO.save.autoSlot : KO.save.manualSlot;
        const ref: SlotRef = { kind: slot.kind, index: slot.index };
        return (
          <div key={`${slot.kind}-${slot.index}`} className="save-row">
            <span className="save-slot">{`${kindLabel} ${slot.index + 1}`}</span>
            <span className="save-meta">
              {slot.meta !== null
                ? slotTimeText(slot.meta.tick, props.host)
                : slot.corrupt
                  ? KO.save.corrupt
                  : KO.save.empty}
            </span>
            {slot.meta !== null ? (
              <button
                type="button"
                className="sheet-button"
                disabled={props.busy}
                onClick={() => props.onLoad(ref)}
              >
                {KO.save.load}
              </button>
            ) : null}
            {slot.meta !== null || slot.corrupt ? (
              <button
                type="button"
                className="sheet-button"
                disabled={props.busy}
                onClick={() => props.onRemove(ref)}
              >
                {KO.save.remove}
              </button>
            ) : null}
            {slot.kind === 'manual' ? (
              <button
                type="button"
                className="sheet-button"
                disabled={props.busy}
                onClick={() => props.onSave(slot.index)}
              >
                {KO.save.save}
              </button>
            ) : null}
          </div>
        );
      })}
      <button type="button" className="sheet-button" disabled={props.busy} onClick={props.onExport}>
        {KO.save.exportJson}
      </button>
      <label className="sheet-field">
        <span>{KO.save.importFile}</span>
        <input type="file" accept=".json,application/json" onChange={onFileChange} disabled={props.busy} />
      </label>
      <label className="sheet-field">
        <span>{KO.save.importText}</span>
        <textarea value={importText} onChange={onImportTextChange} disabled={props.busy} />
      </label>
      <button
        type="button"
        className="sheet-button"
        disabled={props.busy}
        onClick={() => props.onImportText(importText)}
      >
        {KO.save.importApply}
      </button>
      {props.message !== null ? (
        <p className={props.message.ok ? 'save-ok' : 'save-error'}>{props.message.text}</p>
      ) : null}
    </>
  );
}
