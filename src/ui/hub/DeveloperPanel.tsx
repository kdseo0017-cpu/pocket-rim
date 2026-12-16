import { useState } from 'react';
import type { ChangeEvent } from 'react';
import type { HostConfig } from '../../data/hostConfig';
import { HEALTH_DAMAGE_KINDS } from '../../sim/health/types';
import type { HealthDamageKind } from '../../sim/health/types';
import type { ResearchNodeId } from '../../sim/research/types';
import { RESEARCH_NODE_IDS } from '../../sim/research/types';
import { RESOURCE_IDS } from '../../sim/map/types';
import type { SimCommand, WorldState } from '../../sim/world/types';
import { KO } from '../i18n/ko';
import { indoorRoomCount } from '../hudModel';

export function DeveloperPanel(props: {
  readonly world: WorldState;
  readonly fps: number;
  readonly host: HostConfig;
  readonly onNewMap: (seed: number) => void;
  readonly onRandomMap: () => void;
  readonly onCommand: (c: SimCommand) => void;
  /** PR-W3-3A [전투 테스트 바로 시작]: replace the world with the raid preset (WLD-140). */
  readonly onQuickRaid?: () => void;
}): React.JSX.Element {
  const [seed, setSeed] = useState(props.world.seed);
  const [colonist, setColonist] = useState<string>(props.world.colonistIds[0] ?? '');
  const [amount, setAmount] = useState<number>(props.host.debug.damageAmount);
  const [damageKind, setDamageKind] = useState<HealthDamageKind>('physical');
  const [researchNode, setResearchNode] = useState<ResearchNodeId | null>(RESEARCH_NODE_IDS[0] ?? null);

  const onSeedChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const value = Number(event.target.value);
    setSeed(Number.isFinite(value) ? Math.floor(value) : props.host.debug.defaultSeed);
  };

  const onColonistChange = (event: ChangeEvent<HTMLSelectElement>): void => {
    setColonist(event.target.value);
  };

  const onAmountChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const value = Number(event.target.value);
    setAmount(Number.isFinite(value) ? Math.max(0, value) : props.host.debug.damageAmount);
  };

  const onDamageKindChange = (event: ChangeEvent<HTMLSelectElement>): void => {
    setDamageKind(event.target.value as HealthDamageKind);
  };

  const onResearchNodeChange = (event: ChangeEvent<HTMLSelectElement>): void => {
    setResearchNode(event.target.value as ResearchNodeId);
  };

  const onCompleteResearch = (): void => {
    if (researchNode === null) return;
    props.onCommand({ type: 'debugCompleteResearch', nodeId: researchNode });
  };

  const onDamage = (): void => {
    if (colonist === '') return;
    props.onCommand({
      type: 'debugDamageColonist',
      colonistId: colonist,
      amount,
      damageKind,
    });
  };

  return (
    <>
      <section className="sheet-section">
        <label className="sheet-field">
          <span>{KO.debug.seed}</span>
          <input type="number" value={seed} onChange={onSeedChange} />
        </label>
        <button type="button" className="sheet-button" onClick={() => props.onNewMap(seed)}>
          {KO.debug.newMap}
        </button>
        <button type="button" className="sheet-button" onClick={() => props.onRandomMap()}>
          {KO.debug.randomMap}
        </button>
        {props.onQuickRaid !== undefined ? (
          <button
            type="button"
            className="sheet-button"
            data-dev-action="quickRaid"
            title={KO.combat.texts.quickStartTip}
            onClick={props.onQuickRaid}
          >
            {KO.combat.texts.quickStart}
          </button>
        ) : null}
      </section>
      <section className="sheet-section">
        <h2 className="sheet-section-title">{KO.debug.timeSkip}</h2>
        <div className="sheet-row">
          {props.host.debug.skipHours.map((h) => {
            const label =
              h % props.host.hoursPerGameDay === 0
                ? `+${h / props.host.hoursPerGameDay}${KO.debug.dayUnit}`
                : `+${h}${KO.debug.hourUnit}`;
            return (
              <button
                key={h}
                type="button"
                className="sheet-button"
                onClick={() =>
                  props.onCommand({ type: 'debugSkipTicks', ticks: h * props.host.ticksPerGameHour })
                }
              >
                {label}
              </button>
            );
          })}
        </div>
      </section>
      <section className="sheet-section">
        <h2 className="sheet-section-title">{KO.debug.addResource}</h2>
        <div className="sheet-row">
          {RESOURCE_IDS.map((id) => (
            <button
              key={id}
              type="button"
              className="sheet-button"
              onClick={() =>
                props.onCommand({ type: 'debugAddResource', resource: id, amount: props.host.debug.resourceAmount })
              }
            >
              {`${KO.resources[id].label} +${props.host.debug.resourceAmount}`}
            </button>
          ))}
        </div>
      </section>
      <section className="sheet-section">
        <h2 className="sheet-section-title">{KO.debug.damage}</h2>
        <label className="sheet-field">
          <span>{KO.debug.colonist}</span>
          <select value={colonist} onChange={onColonistChange}>
            {props.world.colonistIds.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
        </label>
        <label className="sheet-field">
          <span>{KO.debug.damageAmount}</span>
          <input type="number" min={0} value={amount} data-debug="damageAmount" onChange={onAmountChange} />
        </label>
        <label className="sheet-field">
          <span>{KO.debug.damage}</span>
          <select value={damageKind} data-debug="damageKind" onChange={onDamageKindChange}>
            {HEALTH_DAMAGE_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {kind === 'physical' ? KO.debug.physicalDamage : KO.debug.thermalDamage}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="sheet-button" data-debug="damage" disabled={colonist === '' || amount <= 0} onClick={onDamage}>
          {KO.debug.damage}
        </button>
      </section>
      <section className="sheet-section">
        <label className="sheet-field">
          <span>{KO.hub.tabs.research.label}</span>
          <select value={researchNode ?? ''} onChange={onResearchNodeChange}>
            {RESEARCH_NODE_IDS.map((id) => (
              <option key={id} value={id}>
                {KO.researchNodes[id]}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="sheet-button"
          data-debug="completeResearch"
          disabled={researchNode === null}
          onClick={onCompleteResearch}
        >
          {KO.debug.completeResearch}
        </button>
      </section>
      <section className="sheet-section">
        <table className="sheet-stats">
          <tbody>
            <tr>
              <th scope="row">{KO.debug.currentSeed}</th>
              <td>{props.world.seed}</td>
            </tr>
            <tr>
              <th scope="row">{KO.debug.fps}</th>
              <td>{Math.round(props.fps)}</td>
            </tr>
            <tr>
              <th scope="row">{KO.debug.tick}</th>
              <td>{props.world.tick}</td>
            </tr>
            <tr>
              <th scope="row">{KO.debug.reservations}</th>
              <td>{Object.keys(props.world.reservations).length}</td>
            </tr>
            <tr>
              <th scope="row">{KO.debug.rooms}</th>
              <td>{props.world.map.rooms.length}</td>
            </tr>
            <tr>
              <th scope="row">{KO.debug.indoorRooms}</th>
              <td>{indoorRoomCount(props.world)}</td>
            </tr>
          </tbody>
        </table>
      </section>
    </>
  );
}
