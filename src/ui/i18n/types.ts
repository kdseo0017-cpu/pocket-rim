/**
 * Text catalog shape (ARCH-17). `ko.ts` implements it; a future `en.ts` / `ja.ts` implements the same
 * shape. The simulation only returns identifier keys; every displayed string comes from a Catalog.
 *
 * `label`: menu tile / tab / sheet word, at most ViewConfig.hud.menuLabelMaxChars (4) characters — except the
 * natural-object names (`objects`), which are target-sheet titles (UX-10): at most ViewConfig.hud.sheetTitleMaxChars
 * (10) characters, spaces included (setting sync 2026-12-05).
 * `tip`: long-press tooltip or opened-sheet text (one short sentence).
 */

export * from './types/index';
