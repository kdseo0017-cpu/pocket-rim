import type { HealthConfig, HealthState } from '../../sim/health';
import type { LifeState } from '../../sim/world/types';
import { healthLineModel } from '../healthLine';

/** 개편 R1 one-line health (HLT-52): a thin bar + "HP n · 출혈 중 · 중상" / "행동불능 · …". */
export function HealthLine(props: {
  readonly health: HealthState;
  readonly life: LifeState;
  readonly config: HealthConfig;
}): React.JSX.Element {
  const model = healthLineModel(props.health, props.life, props.config);
  return (
    <div className="health-line" data-health-line={model.tone}>
      <span className="health-line-bar" aria-hidden="true">
        <span className="health-line-fill" style={{ width: `${Math.round(model.ratio * 100)}%` }} />
      </span>
      <span className="health-line-text">{model.text}</span>
    </div>
  );
}
