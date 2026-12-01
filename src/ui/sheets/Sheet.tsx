import type { ReactNode } from 'react';
import { Icon } from '../Icon';

export function Sheet(props: {
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
  readonly closeLabel: string;
}): React.JSX.Element {
  return (
    <div data-sheet="true" className="sheet">
      <div className="sheet-header">
        <span className="sheet-title">{props.title}</span>
        <button type="button" className="sheet-close" aria-label={props.closeLabel} onClick={props.onClose}>
          <Icon id="close" size={20} />
        </button>
      </div>
      <div className="sheet-body">{props.children}</div>
    </div>
  );
}
