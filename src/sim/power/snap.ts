/** W2-4.5 ⑥: write `value` as `boundary` exactly when within ε (IEEE 754 residue), else leave it unchanged. */
export function snapToBound(value: number, boundary: number, eps: number): number {
  return Math.abs(value - boundary) <= eps ? boundary : value;
}

/** W2-4.5 ⑥: snap to either guarded boundary (`lo` / `hi`). */
export function snapToBounds(value: number, lo: number, hi: number, eps: number): number {
  return snapToBound(snapToBound(value, lo, eps), hi, eps);
}
