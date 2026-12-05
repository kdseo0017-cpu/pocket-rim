/**
 * UI contract (ARCH-15, ARCH-17). UI code reads WorldState and emits SimCommands; it never mutates state.
 * Player-facing text lives only in src/ui/i18n/ko.ts, icons only in src/ui/icons.ts.
 */

export * from './types/index';
