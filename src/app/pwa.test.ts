/**
 * W2-6 AI-37 PWA icons (A-02) and the offline start-screen background (A-03) — docs/spec/ai.md AI-37.
 * Static checks of the protected PWA files (manifest, index.html, vite.config.ts), wired in phase 1.
 */
import { describe, expect, it } from 'vitest';
import indexHtml from '../../index.html?raw';
import manifestText from '../../public/manifest.webmanifest?raw';
import viteConfigText from '../../vite.config.ts?raw';

interface ManifestIcon {
  readonly src: string;
  readonly sizes: string;
  readonly type: string;
  readonly purpose?: string;
}

const manifest = JSON.parse(manifestText) as { readonly icons: readonly ManifestIcon[] };

describe('AI-37 PWA icons and offline background (A-02 / A-03)', () => {
  it('AI-37 / A-02 manifest: 192 + 512 PNG (any) and a separate maskable 512 PNG, no SVG placeholder', () => {
    expect(manifest.icons).toEqual([
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ]);
  });

  it('AI-37 / A-02 index.html: favicon and apple-touch-icon are /icons/icon-192.png (no icon.svg)', () => {
    expect(indexHtml).toMatch(/<link rel="icon" href="\/icons\/icon-192\.png" type="image\/png"/);
    expect(indexHtml).toMatch(/<link rel="apple-touch-icon" href="\/icons\/icon-192\.png"/);
    expect(indexHtml).not.toContain('icon.svg');
    expect(manifestText).not.toContain('icon.svg');
  });

  it('AI-37 / A-03 Workbox precache includes webp so the reroll background (/assets/a03-reroll-bg.webp) works offline', () => {
    expect(viteConfigText).toMatch(/globPatterns:\s*\['\*\*\/\*\.\{[^}]*\bwebp\b[^}]*\}'\]/);
    expect(viteConfigText).toContain("'assets/*.webp'");
  });
});
