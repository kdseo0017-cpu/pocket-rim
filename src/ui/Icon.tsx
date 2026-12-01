import { ICONS } from './icons';
import type { IconId } from './types';

export function Icon(props: { id: IconId; size?: number }): React.JSX.Element {
  const def = ICONS[props.id];
  const size = props.size ?? 24;
  if (def.filled) {
    return (
      <svg
        viewBox="0 0 24 24"
        width={size}
        height={size}
        aria-hidden="true"
        fill="currentColor"
        stroke="none"
      >
        {def.paths.map((d, index) => (
          <path key={index} d={d} fill="currentColor" stroke="none" />
        ))}
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {def.paths.map((d, index) => (
        <path
          key={index}
          d={d}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}
