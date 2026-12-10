// An old save keeps loading. The fixture is a real Build 8 save (before the road network, rule-built sites, rival
// firms and moving relationships existed): one deal sold, one yard owned and refinanced, one warehouse half built.
import { describe, expect, it } from 'vitest';
import { MAP_REV, makeNpcs, makeParcels } from '../src/content/world';
import * as S from '../src/engine/sim';
import type { Game } from '../src/engine/types';
import raw from './fixtures/save-build8.json?raw';

const load = (): Game => JSON.parse(raw) as Game;

function answer(g: Game) {
  let guard = 0;
  while (g.decisions.length && guard++ < 50) {
    const dec = g.decisions[0];
    const opt = ({ finding: 'credit', ddDeadline: 'proceed', entDenied: 'reapply', changeOrder: 'approve', prospect: 'accept', bids: 'b0', retrade: 'accept' } as Record<string, string>)[dec.kind] ?? dec.options[0]?.id ?? 'ok';
    if (!S.resolveDecision(g, dec.id, opt).ok) S.resolveDecision(g, dec.id, dec.options[0]?.id ?? 'ok');
    if (g.decisions[0] === dec) g.decisions.shift();
  }
}

/** Every number in the save, with the path to it. Returns the ones a JSON save cannot hold. */
function badNumbers(v: unknown, path = 'g', out: string[] = []): string[] {
  if (typeof v === 'number') { if (!Number.isFinite(v)) out.push(`${path}=${v}`); }
  else if (Array.isArray(v)) v.forEach((x, i) => badNumbers(x, `${path}[${i}]`, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) badNumbers(x, `${path}.${k}`, out);
  return out;
}
/** A deal with no outside investor has no investor return to report; those fields are the only ones allowed to be blank. */
const NO_INVESTOR = /\.(lpIrr|lpMultiple|gpIrr|gpMultiple)$/;

describe('a Build 8 save', () => {
  it('is the save the fixture claims to be', () => {
    const g = load();
    expect(g.map).toBeUndefined(); expect(g.rivals).toBeUndefined();
    expect(g.deals.map((d) => d.phase).sort()).toEqual(['construction', 'operations', 'sold']);
    expect(g.deals.find((d) => d.phase === 'operations')!.loan!.perm).toBe(true);
  });

  it('migrates: adopts the current map, keeps the sites that are in a deal, and gains everything added since', () => {
    const old = load(), g = S.migrate(load());
    expect(g.map).toBe(MAP_REV);
    for (const d of old.deals) {
      const before = old.parcels.find((p) => p.id === d.parcelId)!, after = g.parcels.find((p) => p.id === d.parcelId)!;
      expect(after, d.parcelId).toBeTruthy();
      expect(after.status).toBe(before.status); expect(after.acres).toBe(before.acres); expect(after.hidden).toEqual(before.hidden);
    }
    expect(g.parcels.length).toBeGreaterThan(old.parcels.length + 60); // the rule-built sites arrive
    expect(new Set(g.parcels.map((p) => p.id)).size).toBe(g.parcels.length);
    // sites still for sale follow today's map facts (road access, what the location suits)
    for (const p of makeParcels()) { const mine = g.parcels.find((x) => x.id === p.id); if (mine) expect(mine.access).toBe(p.access); }
    expect(g.rivals?.length).toBe(6);
    // every person in today's Rolodex exists in the migrated save, and nobody lost their place
    for (const n of makeNpcs()) expect(g.npcs.some((x) => x.id === n.id), n.id).toBe(true);
    for (const n of old.npcs) expect(g.npcs.find((x) => x.id === n.id)!.rel).toBe(n.rel);
    // Build 10: the second land broker and tenant rep arrive, and everyone gains the fields relationships now track
    expect(old.npcs.some((n) => n.id === 'mags' || n.id === 'calvin')).toBe(false);
    for (const n of g.npcs) {
      expect(typeof n.baseline, n.id).toBe('number'); expect(n.lastTouch, n.id).toBe(g.day); expect(n.streak).toBe(0);
      expect(n.log).toEqual([]); expect(n.used).toEqual([]); expect(n.courted ?? null).toBeNull();
    }
    expect(g.nextMove).toBeGreaterThan(g.day); expect(Number.isFinite(g.nextMove)).toBe(true);
    for (const d of g.deals) { expect(Array.isArray(d.committed), `deal ${d.id}`).toBe(true); expect(g.npcs.some((n) => n.id === d.loan?.lenderId) || !d.loan).toBe(true); }
    expect(badNumbers(g).filter((b) => !NO_INVESTOR.test(b.split('=')[0]))).toEqual([]);
  });

  it('plays on for 36 months without a NaN or an Infinity', () => {
    const g = S.migrate(load()), start = g.day;
    const building = g.deals.find((d) => d.phase === 'construction')!;
    for (let m = 0; m < 36 && !g.over; m++) {
      for (let i = 0; i < 30 && !g.over; i++) { S.advanceDay(g); answer(g); }
      const bad = badNumbers(g).filter((b) => !NO_INVESTOR.test(b.split('=')[0]));
      expect(bad, `month ${m}`).toEqual([]);
      expect(JSON.stringify(g)).not.toContain('Infinity');
    }
    expect(g.day).toBe(start + 36 * 30);
    expect(g.over).toBe(false);
    expect(building.phase).not.toBe('construction'); // the half-built warehouse got finished
    expect(Number.isFinite(g.cash)).toBe(true);
    // and the save survives a round trip through JSON, which is what the browser and cloud saves do
    const again = S.migrate(JSON.parse(JSON.stringify(g)) as Game);
    for (let i = 0; i < 60; i++) { S.advanceDay(again); answer(again); }
    expect(badNumbers(again).filter((b) => !NO_INVESTOR.test(b.split('=')[0]))).toEqual([]);
  });
});
