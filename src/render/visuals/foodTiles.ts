/**
 * Overhaul R3 (MAP-110) 1×1 field / rack tiles — minimal playable frame (message AF decision 4: existing flat colours,
 * no new art). Each tile draws an inset outline only, so the crop (floor layer) and the stacks on a rack stay visible.
 * Fields: soil-coloured edge in the crop's colour; racks: frame + one shelf line. Same drawers in both LODs.
 */

import type { DrawEnv, TileDrawer } from '../types';
import { PALETTE } from './palette';

function frameDrawer(colour: string, shelf: boolean): TileDrawer {
  return (env: DrawEnv, x: number, y: number): void => {
    const p = env.projection.tileToScreen(x, y);
    const s = env.projection.lengthToScreen(1);
    const ctx = env.ctx;
    const w = Math.max(1, s * 0.08);
    ctx.strokeStyle = colour;
    ctx.lineWidth = w;
    ctx.strokeRect(p.sx + w / 2, p.sy + w / 2, s - w, s - w);
    if (shelf) {
      ctx.fillStyle = colour;
      ctx.fillRect(p.sx + w, p.sy + s * 0.5 - w / 2, s - 2 * w, w);
    }
  };
}

export const foodTileBuildings = {
  riceField: frameDrawer(PALETTE.fieldRiceEdge, false),
  sweetPotatoField: frameDrawer(PALETTE.fieldPotatoEdge, false),
  storageRack: frameDrawer(PALETTE.storageRackFrame, true),
  freezerRack: frameDrawer(PALETTE.freezerRackFrame, true),
  mushroomRack: frameDrawer(PALETTE.mushroomRackFrame, true),
} as const satisfies Readonly<Record<string, TileDrawer>>;
