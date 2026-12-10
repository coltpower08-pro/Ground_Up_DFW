// The model files the game asks for are all in the build, compressed, and the download stays small.
import { describe, expect, it } from 'vitest';
import { FILES } from '../src/render/kit';

const urls = import.meta.glob('../public/models/**/*', { query: '?url', eager: true, import: 'default' }) as Record<string, string>;
const data = import.meta.glob('../public/models/**/*.{glb,png}', { query: '?inline', eager: true, import: 'default' }) as Record<string, string>;
const bytes = (u: string) => Uint8Array.from(atob(data[u].slice(data[u].indexOf(',') + 1)), (c) => c.charCodeAt(0));
/** The JSON chunk at the front of a .glb file. */
function header(u: string): { extensionsUsed?: string[]; images?: unknown[]; materials?: { extras?: { cm?: number } }[] } {
  const b = bytes(u), dv = new DataView(b.buffer);
  expect(dv.getUint32(0, true)).toBe(0x46546c67); // 'glTF'
  return JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + dv.getUint32(12, true))));
}

describe('model kit', () => {
  it('has every model the loader requests, plus the shared palettes and credits', () => {
    const have = Object.keys(urls);
    for (const f of Object.values(FILES).flat()) expect(have, f).toContain(`../public/models/${f}.glb`);
    for (const k of ['sub', 'ind', 'car', 'com', 'road']) expect(have).toContain(`../public/models/${k}/Textures/colormap.png`);
    expect(have).toContain('../public/models/CREDITS.txt');
  });
  it('ships only the models it places', () => {
    const glb = Object.keys(urls).filter((u) => u.endsWith('.glb'));
    expect(glb.length).toBe(Object.values(FILES).flat().length);
    expect(glb.length).toBeLessThanOrEqual(60);
  });
  it('every model is meshopt-compressed and carries no texture of its own', () => {
    for (const u of Object.keys(data).filter((x) => x.endsWith('.glb'))) {
      const h = header(u);
      expect(h.extensionsUsed, u).toContain('EXT_meshopt_compression');
      expect(h.images, u).toBeUndefined();
      // models from the textured kits say which materials want the shared palette
      if (!u.includes('/nat/')) expect((h.materials ?? []).some((m) => m.extras?.cm === 1), u).toBe(true);
    }
  });
  it('all of it together is well under 6 MB (about 1.1 MB)', () => {
    const total = Object.keys(data).reduce((s, u) => s + bytes(u).length, 0);
    expect(total).toBeLessThan(2.5e6);
    for (const u of Object.keys(data)) expect(bytes(u).length, u).toBeLessThan(120e3);
  });
});
