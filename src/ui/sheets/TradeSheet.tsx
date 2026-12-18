/**
 * 개편 R7 WLD-264 / 265 (UX-13 minimal frame): the caravan trade sheet — per item stock / buy / sell / hatch stock with
 * [−][+] for buy and sell, the running credits and [거래]; while the relay runs, the emergency-pod buy row ([특송]).
 * Existing sheet rows, plain text and colours only (graphics overhaul later).
 */
import { useState } from 'react';
import type { SimCommand, TradeLines } from '../../sim/world/types';
import { formatTemplate } from '../hudModel';
import { KO } from '../i18n/ko';
import { Icon } from '../Icon';
import { podCommand, tradeCommand, tradeTotals } from '../act1';
import type { TradeSheetModel } from '../act1';

type Draft = Record<string, number>;

export function TradeSheet(props: {
  readonly model: TradeSheetModel;
  readonly onCommand: (command: SimCommand) => void;
  readonly onClose: () => void;
}): React.JSX.Element {
  const { model } = props;
  const texts = KO.buildingSheet;
  const [buy, setBuy] = useState<Draft>({});
  const [sell, setSell] = useState<Draft>({});
  const [pod, setPod] = useState<Draft>({});
  const totals = tradeTotals(model, buy as TradeLines, sell as TradeLines);
  const podCost =
    Object.entries(pod).reduce((s, [k, n]) => s + (model.rows.find((r) => r.kind === k)?.podPrice ?? 0) * n, 0) +
    (Object.values(pod).some((n) => n > 0) ? model.podFee : 0);
  const bump = (set: (f: (d: Draft) => Draft) => void, kind: string, delta: number, max: number): void =>
    set((d) => ({ ...d, [kind]: Math.max(0, Math.min(max, (d[kind] ?? 0) + delta)) }));
  return (
    <div data-sheet="trade" className="support-popup-scrim" onClick={props.onClose}>
      <div className="support-popup trade-sheet" role="dialog" aria-label={texts.tradeTitle} onClick={(e) => e.stopPropagation()}>
        <div className="support-popup-header">
          <span>{texts.tradeTitle}</span>
          <span data-trade-credits={model.credits}>{formatTemplate(texts.tradeCredits, { n: model.credits })}</span>
          <button type="button" className="support-popup-close" aria-label={KO.app.close} onClick={props.onClose}>
            <Icon id="close" size={22} />
          </button>
        </div>
        {model.caravanSeq !== null ? (
          <>
            {model.rows
              .filter((row) => row.buyPrice !== null || row.sellPrice !== null)
              .map((row) => (
                <div key={row.kind} className="trade-row" data-trade-row={row.kind}>
                  <span>{KO.items[row.kind]}</span>
                  <span>{formatTemplate(texts.tradeRowStock, { stock: row.stock, hatch: row.hatch })}</span>
                  {row.stock > 0 && row.buyPrice !== null ? (
                    <span className="trade-steps">
                      {formatTemplate(texts.tradeBuy, { p: row.buyPrice })}
                      <button type="button" className="sheet-button" data-trade-buy-minus={row.kind} onClick={() => bump(setBuy, row.kind, -1, row.stock)}>−</button>
                      <span data-trade-buy={row.kind}>{buy[row.kind] ?? 0}</span>
                      <button type="button" className="sheet-button" data-trade-buy-plus={row.kind} onClick={() => bump(setBuy, row.kind, 1, row.stock)}>+</button>
                    </span>
                  ) : null}
                  {row.hatch > 0 && row.sellPrice !== null ? (
                    <span className="trade-steps">
                      {formatTemplate(texts.tradeSell, { p: row.sellPrice })}
                      <button type="button" className="sheet-button" data-trade-sell-minus={row.kind} onClick={() => bump(setSell, row.kind, -1, row.hatch)}>−</button>
                      <span data-trade-sell={row.kind}>{sell[row.kind] ?? 0}</span>
                      <button type="button" className="sheet-button" data-trade-sell-plus={row.kind} onClick={() => bump(setSell, row.kind, 1, row.hatch)}>+</button>
                    </span>
                  ) : null}
                </div>
              ))}
            <div className="trade-row trade-total">
              <span data-trade-after={totals.after}>{formatTemplate(texts.tradeTotal, { cost: totals.cost, income: totals.income, after: totals.after })}</span>
              <button
                type="button"
                className="sheet-button sheet-button-major"
                data-trade-confirm="true"
                disabled={totals.after < 0 || totals.cost + totals.income === 0}
                onClick={() => {
                  props.onCommand(tradeCommand(buy as TradeLines, sell as TradeLines));
                  setBuy({});
                  setSell({});
                }}
              >
                {texts.tradeConfirm}
              </button>
            </div>
          </>
        ) : (
          <div className="trade-row">{texts.tradeNoCaravan}</div>
        )}
        {model.podAvailable ? (
          <>
            <div className="trade-row trade-pod-title">{formatTemplate(texts.tradePodTitle, { fee: model.podFee })}</div>
            {model.rows
              .filter((row) => row.podPrice !== null)
              .map((row) => (
                <div key={`pod-${row.kind}`} className="trade-row" data-trade-pod-row={row.kind}>
                  <span>{KO.items[row.kind]}</span>
                  <span className="trade-steps">
                    {formatTemplate(texts.tradeBuy, { p: row.podPrice ?? 0 })}
                    <button type="button" className="sheet-button" onClick={() => bump(setPod, row.kind, -1, 99)}>−</button>
                    <span data-trade-pod={row.kind}>{pod[row.kind] ?? 0}</span>
                    <button type="button" className="sheet-button" onClick={() => bump(setPod, row.kind, 1, 99)}>+</button>
                  </span>
                </div>
              ))}
            <div className="trade-row trade-total">
              <span>{formatTemplate(texts.tradePodTotal, { cost: podCost })}</span>
              <button
                type="button"
                className="sheet-button sheet-button-major"
                data-trade-pod-confirm="true"
                disabled={podCost === 0 || podCost > model.credits}
                onClick={() => {
                  props.onCommand(podCommand(pod as TradeLines));
                  setPod({});
                }}
              >
                {texts.tradePodConfirm}
              </button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
