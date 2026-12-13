import type { SupportAimLabelModel } from '../aimLabel';

/**
 * CoC build UI (director 2026-12-13): "스펠 이름 · 🔋비용" above the support-aim ring. Bold white with a dark outline, a
 * fixed CSS size at every zoom; GameCanvas moves it every frame (ring top, pushed back inside the viewport) through the
 * ref, so it starts hidden until the first frame places it. Kept out of CombatHud.tsx (combat HUD layout = message T).
 */
export function SupportAimLabel(props: {
  readonly label: SupportAimLabelModel | null;
  readonly labelRef: React.MutableRefObject<HTMLElement | null>;
}): React.JSX.Element | null {
  if (props.label === null) return null;
  return (
    <div
      ref={(el) => {
        props.labelRef.current = el;
      }}
      className="support-aim-label"
      data-aim-label={props.label.valid ? 'valid' : 'invalid'}
      aria-hidden="true"
      style={{ visibility: 'hidden' }}
    >
      {props.label.text}
    </div>
  );
}
