export type TooltipAnchor = 'left' | 'right' | 'top' | 'bottom' | 'top-start' | 'top-end' | 'bottom-start' | 'bottom-end';

export function Tooltip(props: { readonly text: string; readonly anchor: TooltipAnchor }): React.JSX.Element {
  return (
    <span className={`tooltip tooltip-${props.anchor}`} role="tooltip">
      {props.text}
    </span>
  );
}
