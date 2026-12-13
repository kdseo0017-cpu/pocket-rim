import { useEffect, useState } from 'react';
import { VIEW_CONFIG } from '../../data/viewConfig';
import { SIM_CONFIG } from '../../data/worldConfig';
import { VISUALS, drawBuildingCard } from '../../render';
import { BUILDING_KIND_IDS } from '../../sim/map/types';
import type { BuildingKindId } from '../../sim/map/types';

/** Card image per building kind (a data URL); a missing kind falls back to its icon. */
export type BuildingCardArt = Readonly<Partial<Record<BuildingKindId, string>>>;

function newCanvas(sizePx: number): { readonly canvas: HTMLCanvasElement; readonly ctx: CanvasRenderingContext2D } | null {
  const canvas = document.createElement('canvas');
  canvas.width = sizePx;
  canvas.height = sizePx;
  const ctx = canvas.getContext('2d');
  return ctx === null ? null : { canvas, ctx };
}

/** Every kind drawn with the detailed 2D drawers (the same art the ghost and the gl overlay layer use). */
function drawAll2d(): BuildingCardArt {
  const out: Partial<Record<BuildingKindId, string>> = {};
  const { artPx, padTiles } = VIEW_CONFIG.buildCards;
  for (const kind of BUILDING_KIND_IDS) {
    const surface = newCanvas(artPx);
    if (surface === null) continue;
    const size = SIM_CONFIG.build.buildings[kind].size;
    drawBuildingCard(surface.ctx, artPx, VISUALS, kind, size.w, size.h, padTiles);
    out[kind] = surface.canvas.toDataURL();
  }
  return out;
}

/**
 * gl atlas crops for the kinds that have baked building art (`building/<kind>/<atlasFrame>`), fitted into the card
 * square. Lazy: the manifest and its colour page load only when the card row first mounts.
 */
async function cropAtlas(): Promise<BuildingCardArt> {
  const { ATLAS_60 } = await import('../../render/gl/atlas/manifest60');
  const out: Partial<Record<BuildingKindId, string>> = {};
  const { artPx, atlasFrame } = VIEW_CONFIG.buildCards;
  const pages = new Map<number, HTMLImageElement>();
  for (const kind of BUILDING_KIND_IDS) {
    const sprite = ATLAS_60.sprites[`building/${kind}/${atlasFrame}`];
    if (sprite === undefined) continue;
    const [page, x, y, w, h] = sprite.c;
    let image = pages.get(page);
    if (image === undefined) {
      const file = ATLAS_60.pages.color[page]?.file;
      if (file === undefined) continue;
      image = new Image();
      image.decoding = 'async';
      image.src = `${import.meta.env.BASE_URL}${file}`;
      await image.decode();
      pages.set(page, image);
    }
    const surface = newCanvas(artPx);
    if (surface === null) continue;
    const fit = Math.min(artPx / w, artPx / h);
    const dw = w * fit;
    const dh = h * fit;
    surface.ctx.drawImage(image, x, y, w, h, (artPx - dw) / 2, (artPx - dh) / 2, dw, dh);
    out[kind] = surface.canvas.toDataURL();
  }
  return out;
}

/**
 * CoC build UI (director 2026-12-13) card images: 2D drawer art for every kind at once, then the gl atlas crop
 * replaces it for the kinds that have baked art (battery today). Drawn once per session.
 */
export function useBuildingCardArt(): BuildingCardArt {
  const [art, setArt] = useState<BuildingCardArt>({});
  useEffect(() => {
    let alive = true;
    setArt(drawAll2d());
    cropAtlas()
      .then((crops) => {
        if (alive) setArt((prev) => ({ ...prev, ...crops }));
      })
      .catch(() => {
        // Atlas page unavailable (offline / no WebGL build): keep the 2D art.
      });
    return () => {
      alive = false;
    };
  }, []);
  return art;
}
