// Build 10 phase 1: relationships that move. Neglect, being passed over, loyalty, broken promises, rivals
// courting your contacts, and people changing firms.
import { describe, expect, it } from 'vitest';
import { BROKER_TURF } from '../src/content/world';
import { askPrice, computeProforma, getNpc, getParcel, passedLenders } from '../src/engine/proforma';
import {
  BUMP_DAYS, LOYAL_WINDOW, PASS_FLOOR, SOCIAL_CAP, adjust, baselineOf, brokenPromise, brokerFor, choose, gcCostFactor, graceDays, isCooling, isLoyal,
  lenderRateAdj, lpMaxCheck, maybeMove, monthlyDecay, movePerson, passCost, passOver, repFor, sharesPockets, socialCap, touch,
} from '../src/engine/relations';
import { courting, poachable, stepRivals, type RivalHooks } from '../src/engine/rivals';
import { scoreGame } from '../src/engine/score';
import * as S from '../src/engine/sim';
import type { Deal, Game } from '../src/engine/types';
import { botPlay } from './helpers/bot';

const hooks: RivalHooks = { underwrite: () => null, news: (g, text, tone) => { g.news.unshift({ day: g.day, text, tone }); } };
function answer(g: Game, pick: Record<string, string> = {}) {
  let guard = 0;
  while (g.decisions.length && guard++ < 50) {
    const dec = g.decisions[0];
    const opt = ({ finding: 'absorb', ddDeadline: 'proceed', entDenied: 'reapply', changeOrder: 'approve', prospect: 'accept', bids: 'b0', retrade: 'accept', ...pick } as Record<string, string>)[dec.kind] ?? dec.options[0]?.id ?? 'ok';
    if (!S.resolveDecision(g, dec.id, opt).ok) S.resolveDecision(g, dec.id, dec.options[0]?.id ?? 'ok');
    if (g.decisions[0] === dec) g.decisions.shift();
  }
}
function run(g: Game, until: () => boolean, maxDays = 3000) { for (let i = 0; i < maxDays && !until() && !g.over; i++) { S.advanceDay(g); answer(g); } expect(until()).toBe(true); }
/** Put a site under contract and carry it to the point where the team is chosen. */
function toPredev(g: Game, parcelId: string, type: 'ios' | 'spec'): Deal {
  const p = getParcel(g, parcelId);
  let r = S.makeOffer(g, parcelId, type, askPrice(g, p));
  for (let i = 0; i < 40 && !r.ok; i++) r = S.makeOffer(g, parcelId, type, askPrice(g, p));
  expect(r.msg + r.ok).toContain('true');
  const d = g.deals[g.deals.length - 1];
  for (const rep of ['env', 'survey', 'geo'] as const) S.orderReport(g, d.id, rep);
  run(g, () => Object.values(d.reports).every((x) => x.status === 'done'));
  S.finishDD(g, d.id);
  if (d.phase === 'entitlement') { S.startEntitlement(g, d.id, true, true); run(g, () => d.phase === 'predev' || d.phase === 'dead'); }
  expect(d.phase).toBe('predev');
  return d;
}
const idle = (g: Game, months: number) => { for (let m = 0; m < months; m++) { g.day += 30; monthlyDecay(g); } };
const rels = (g: Game) => Object.fromEntries(g.npcs.map((n) => [n.id, n.rel]));

describe('neglect', () => {
  it('a quiet contact drifts down a point or two a month and stops at their neutral level', () => {
    const g = S.newGame(11), wes = getNpc(g, 'crosstimbers');
    wes.rel = 62;
    idle(g, 5); expect(wes.rel).toBe(62); // nothing for the first six months
    idle(g, 1); expect(wes.rel).toBe(60.5);
    const before = wes.rel; idle(g, 4);
    expect(before - wes.rel).toBeGreaterThanOrEqual(4); expect(before - wes.rel).toBeLessThanOrEqual(8);
    idle(g, 60);
    expect(wes.rel).toBe(baselineOf(wes)); expect(baselineOf(wes)).toBeGreaterThanOrEqual(30); expect(baselineOf(wes)).toBeLessThanOrEqual(45);
    expect(wes.log![0].why).toBe('Out of touch'); expect(wes.log!.filter((l) => l.why === 'Out of touch').length).toBe(1); // one line that grows, not sixty
  });
  it('never pulls anyone below neutral, and never lifts anyone who starts below it', () => {
    const g = S.newGame(12);
    idle(g, 80);
    for (const n of g.npcs) { const start = S.newGame(12).npcs.find((x) => x.id === n.id)!.rel; expect(n.rel, n.id).toBe(Math.min(start, Math.max(baselineOf(n), Math.min(start, baselineOf(n))))); expect(n.rel).toBeGreaterThanOrEqual(Math.min(start, baselineOf(n))); }
    expect(getNpc(g, 'hollis').rel).toBe(45); // family stays warmer
    expect(getNpc(g, 'educators').rel).toBe(5); // a stranger stays a stranger
  });
  it('a touch resets the clock', () => {
    const g = S.newGame(13), n = getNpc(g, 'dusty');
    n.rel = 58; idle(g, 5);
    g.attention = 4; expect(S.network(g, 'dusty', 'coffee').ok).toBe(true);
    const after = n.rel; expect(after).toBeGreaterThan(58);
    idle(g, 5); expect(n.rel).toBe(after); expect(isCooling(g, n)).toBe(false);
    idle(g, 1); expect(n.rel).toBeLessThan(after); expect(isCooling(g, n)).toBe(true);
    touch(g, n); const held = n.rel; idle(g, 5); expect(n.rel).toBe(held);
  });
  it('close relationships cool sooner and faster', () => {
    const g = S.newGame(14), a = getNpc(g, 'hollis'), b = getNpc(g, 'dental');
    a.rel = 90; b.rel = 60;
    expect(graceDays(a)).toBe(60); expect(graceDays(b)).toBe(180);
    idle(g, 2); expect(a.rel).toBe(87); expect(b.rel).toBe(60);
    idle(g, 3); expect(a.rel).toBeLessThan(82); expect(b.rel).toBe(60);
  });
  it('coffee only goes so far: to 70, and less with someone you keep passing over', () => {
    const g = S.newGame(15), n = getNpc(g, 'trinityregional');
    g.cash = 1e7;
    for (let i = 0; i < 40; i++) { g.attention = 4; S.network(g, n.id, 'outing'); }
    expect(n.rel).toBe(SOCIAL_CAP);
    adjust(g, n, 8, 'A deal together'); expect(n.rel).toBeGreaterThan(SOCIAL_CAP); // business goes past the cap
    const m = getNpc(g, 'meridian'); m.rel = 20;
    passOver(g, m, 'x'); passOver(g, m, 'x'); passOver(g, m, 'x');
    expect(socialCap(m)).toBe(40);
    for (let i = 0; i < 20; i++) { g.attention = 4; S.network(g, m.id, 'outing'); }
    expect(m.rel).toBe(40);
    choose(g, m, 3, 'Awarded a job'); expect(socialCap(m)).toBe(SOCIAL_CAP); // one deal resets the count
  });
});

describe('passed over', () => {
  it('costs 3 the first time and one more each time in a row, up to 6, and never writes anyone off', () => {
    const g = S.newGame(21), n = getNpc(g, 'cowtown'); n.rel = 60;
    const costs = [0, 1, 2, 3, 4].map(() => { const c = passCost(n); expect(-passOver(g, n, 'Bid and lost')).toBe(c); return c; });
    expect(costs).toEqual([3, 4, 5, 6, 6]);
    choose(g, n, 3, 'Awarded'); expect(passCost(n)).toBe(3);
    n.rel = 12; expect(passCost(n)).toBe(2); passOver(g, n, 'x'); expect(n.rel).toBe(PASS_FLOOR); expect(passCost(n)).toBe(0);
    const lp = getNpc(g, 'hollis'); expect(passCost(lp, 2, 4)).toBe(2);
  });
  it('at closing, only lenders who really quoted are penalized, by exactly what the picker showed', () => {
    const g = S.newGame(22, 'T', 'rookie');
    for (const n of g.npcs) if (n.role === 'lp') n.rel = 95;
    getNpc(g, 'trinityregional').rel = 40; // the regional bank only quotes people it knows
    const d = toPredev(g, 'bluemound', 'ios');
    S.setGc(g, d.id, 'cowtown');
    run(g, () => { if (!d.lpId) S.pitchLp(g, d.id, 'hollis'); return !!d.lpId; });
    const pf = computeProforma(g, d), shown = S.passCosts(g, d), before = rels(g);
    // a small yard loan: both banks can do it. The debt fund (Pro only) and the life company (three deals first) never quoted.
    expect(pf.lenderOptions.map((o) => o.id).sort()).toEqual(['crosstimbers', 'trinityregional']);
    const lost = passedLenders(g, pf).map((n) => n.id);
    expect(lost.length).toBe(1); expect(lost[0]).not.toBe(pf.lenderId);
    expect(shown.lenders.map((x) => x.n.id)).toEqual(lost); expect(shown.gcs.map((x) => x.n.id).sort()).toEqual(['meridian', 'redriver']);
    expect(S.closeDeal(g, d.id).ok).toBe(true);
    for (const x of [...shown.lenders, ...shown.gcs]) { expect(x.cost).toBeGreaterThanOrEqual(3); expect(x.cost).toBeLessThanOrEqual(6); expect(before[x.n.id] - x.n.rel, x.n.id).toBe(x.cost); }
    expect(getNpc(g, 'mesa').rel).toBe(before.mesa); expect(getNpc(g, 'lifeco').rel).toBe(before.lifeco);
    expect(getNpc(g, pf.lenderId!).rel).toBeGreaterThan(before[pf.lenderId!]); expect(getNpc(g, 'cowtown').rel).toBeGreaterThan(before.cowtown);
    expect(getNpc(g, 'redriver').log![0].why).toMatch(/Bid .* and lost/);
  });
  it('a bank too small for the loan was never in the running', () => {
    const g = S.newGame(23, 'T', 'rookie');
    for (const n of g.npcs) if (n.role === 'lp' || n.role === 'lender') n.rel = 95;
    g.trackRecord = 1; g.cash = 5e6;
    const d = toPredev(g, 'northlake10', 'spec');
    S.setGc(g, d.id, 'cowtown');
    const pf = computeProforma(g, d), wes = pf.lenderOptions.find((o) => o.id === 'crosstimbers')!, win = pf.lenderOptions.find((o) => o.id === pf.lenderId)!;
    expect(pf.lenderId).toBe('trinityregional'); expect(wes.loan).toBeLessThan(win.loan * 0.6); // capped at $3.5M against a loan several times that
    expect(passedLenders(g, pf)).toEqual([]); expect(S.passCosts(g, d).lenders).toEqual([]);
  });
  it('the player can pick the lender on Rookie too, and the one picked for them is then the one passed over', () => {
    const g = S.newGame(24, 'T', 'rookie');
    getNpc(g, 'trinityregional').rel = 40;
    const d = toPredev(g, 'bluemound', 'ios');
    const auto = computeProforma(g, d).lenderId!, other = auto === 'crosstimbers' ? 'trinityregional' : 'crosstimbers';
    S.setLender(g, d.id, other);
    expect(computeProforma(g, d).lenderId).toBe(other); expect(S.passCosts(g, d).lenders.map((x) => x.n.id)).toEqual([auto]);
  });
  it('an investor who said yes and is then replaced loses 2 to 4', () => {
    const g = S.newGame(25);
    for (const n of g.npcs) if (n.role === 'lp') n.rel = 95;
    const d = toPredev(g, 'bluemound', 'ios');
    S.setGc(g, d.id, 'cowtown');
    run(g, () => { if (!d.lpId) S.pitchLp(g, d.id, 'hollis'); return d.lpId === 'hollis'; });
    run(g, () => { if (d.lpId !== 'dental') S.pitchLp(g, d.id, 'dental'); return d.lpId === 'dental'; });
    expect(d.committed).toEqual(['hollis', 'dental']);
    const shown = S.passCosts(g, d).lps; expect(shown.map((x) => x.n.id)).toEqual(['hollis']); expect(shown[0].cost).toBe(2);
    const before = getNpc(g, 'hollis').rel;
    expect(S.closeDeal(g, d.id).ok).toBe(true);
    expect(before - getNpc(g, 'hollis').rel).toBe(2); expect(getNpc(g, 'hollis').log![0].why).toMatch(/left out/);
  });
  it('the sale listing goes to one land broker and the other notices; the tenant rep first call works the same way', () => {
    const g = S.newGame(26);
    for (const n of g.npcs) if (n.role === 'lp') n.rel = 95;
    const d = toPredev(g, 'bluemound', 'ios');
    S.setGc(g, d.id, 'cowtown'); run(g, () => { if (!d.lpId) S.pitchLp(g, d.id, 'hollis'); return !!d.lpId; });
    expect(S.closeDeal(g, d.id).ok).toBe(true);
    expect(repFor(g, d).id).toBe('priya'); // yards and warehouses are her desk
    const calvin = getNpc(g, 'calvin'), priya = getNpc(g, 'priya'), c0 = calvin.rel, p0 = priya.rel, odds0 = S.arrivalOdds(g, d);
    expect(S.setRep(g, d.id, 'calvin').ok).toBe(true);
    expect(calvin.rel).toBe(c0 + 2); expect(p0 - priya.rel).toBe(3); expect(repFor(g, d).id).toBe('calvin'); expect(S.arrivalOdds(g, d)).toBeGreaterThan(odds0);
    expect(S.setRep(g, d.id, 'priya').ok).toBe(false); // one choice per property
    run(g, () => d.phase === 'operations' && S.currentRent(g, d) > 0);
    expect(calvin.used!.length).toBe(1); // the lease was signed through him
    const dusty = getNpc(g, 'dusty'), mags = getNpc(g, 'mags'), d0 = dusty.rel, m0 = mags.rel;
    expect(brokerFor(g, getParcel(g, d.parcelId)).id).toBe('dusty');
    expect(S.listForSale(g, d.id, 'mags').ok).toBe(true);
    expect(d.saleBroker).toBe('mags'); expect(d0 - dusty.rel).toBe(3); expect(mags.rel).toBe(m0 + 1);
    run(g, () => d.phase === 'sold');
    expect(mags.rel).toBeGreaterThan(m0 + 1); expect(mags.used!.length).toBe(1);
  });
});

describe('loyal partners', () => {
  it('two deals inside three years makes one; the standing lapses when they age out', () => {
    const g = S.newGame(31), n = getNpc(g, 'cowtown');
    g.day = 400; choose(g, n, 3, 'Job one'); expect(isLoyal(g, n)).toBe(false);
    g.day = 900; choose(g, n, 3, 'Job two'); expect(isLoyal(g, n)).toBe(true);
    expect(g.news[0].text).toMatch(/loyal partner/);
    g.day = 400 + LOYAL_WINDOW + 1; expect(isLoyal(g, n)).toBe(false); // the first job is now more than three years back
    choose(g, n, 3, 'Job three'); expect(isLoyal(g, n)).toBe(true);
  });
  it('earns the perks: a cheaper loan, a bigger check, pocket listings from 50', () => {
    const g = S.newGame(32), bank = getNpc(g, 'trinityregional'), lp = getNpc(g, 'caddo'), dusty = getNpc(g, 'dusty');
    expect(lenderRateAdj(g, bank)).toBe(0); expect(lpMaxCheck(g, lp)).toBe(lp.maxCheck);
    for (const n of [bank, lp, dusty]) n.used = [g.day - 10, g.day - 5];
    expect(isLoyal(g, lp)).toBe(false); lp.rel = 50; expect(isLoyal(g, lp)).toBe(true); // repeat business with someone who is sore at you is not loyalty
    bank.rel = 40; expect(lenderRateAdj(g, bank)).toBeCloseTo(-0.001, 6);
    bank.rel = 85; expect(lenderRateAdj(g, bank)).toBeCloseTo(-0.0025, 6);
    expect(lpMaxCheck(g, lp)).toBeCloseTo(lp.maxCheck! * 1.15, 3);
    dusty.rel = 52; expect(sharesPockets(g, dusty)).toBe(true); dusty.used = []; expect(sharesPockets(g, dusty)).toBe(false);
    dusty.used = [g.day - 10, g.day - 5]; dusty.courted = { by: 'stonegate', since: 0, lost: true }; expect(isLoyal(g, dusty)).toBe(false); // nor is anyone a rival has won over
  });
  it('each land broker shares the pocket listings on their own side of town', () => {
    const g = S.newGame(33), pocket = (id: string) => S.visibleParcels(g).filter((p) => p.offMarket && BROKER_TURF[id].includes(p.district)).length;
    expect(pocket('dusty')).toBe(0); expect(pocket('mags')).toBe(0);
    getNpc(g, 'dusty').rel = 60; expect(pocket('dusty')).toBeGreaterThan(1); expect(pocket('mags')).toBe(0);
    adjust(g, getNpc(g, 'mags'), 40, 'A deal'); expect(pocket('mags')).toBeGreaterThan(1); expect(g.news[0].text).toMatch(/Mags is sharing pocket listings/);
    adjust(g, getNpc(g, 'mags'), -20, 'x'); expect(pocket('mags')).toBe(0); expect(g.news[0].text).toMatch(/stopped sending you pocket listings/);
  });
});

describe('contractors', () => {
  it('the relationship moves the bid about 3% either way', () => {
    const g = S.newGame(41);
    const d = toPredev(g, 'bluemound', 'ios'), gc = getNpc(g, 'cowtown');
    S.setGc(g, d.id, 'cowtown');
    const hardAt = (rel: number) => { gc.rel = rel; return computeProforma(g, d).budget.hard; };
    const cold = hardAt(5), neutral = hardAt(60), warm = hardAt(100);
    expect(cold).toBeGreaterThan(neutral); expect(neutral).toBeGreaterThan(warm);
    gc.rel = 5; expect(gcCostFactor(g, gc)).toBeCloseTo(1.03, 3); gc.rel = 60; expect(gcCostFactor(g, gc)).toBeCloseTo(1, 6); gc.rel = 100; expect(gcCostFactor(g, gc)).toBeCloseTo(0.97, 3);
    gc.used = [g.day, g.day]; expect(gcCostFactor(g, gc)).toBeCloseTo(0.97 * 0.98, 3); // and a loyal partner sharpens the pencil
  });
  it('a contractor under 25 starts the job late', () => {
    const mk = (rel: number) => {
      const g = S.newGame(42);
      for (const n of g.npcs) if (n.role === 'lp') n.rel = 95;
      const d = toPredev(g, 'bluemound', 'ios');
      S.setGc(g, d.id, 'meridian'); getNpc(g, 'meridian').rel = rel;
      run(g, () => { if (!d.lpId) S.pitchLp(g, d.id, 'hollis'); return !!d.lpId; });
      getNpc(g, 'meridian').rel = rel;
      expect(S.closeDeal(g, d.id).ok).toBe(true);
      return d.con!.delayDays;
    };
    expect(mk(24) - mk(30)).toBe(BUMP_DAYS);
  });
  it('disputing a change order costs the contractor 4 to 8 points even when you win, and the others hear about it', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const g = S.newGame(seed), d = toPredev(g, 'bluemound', 'ios');
      for (const n of g.npcs) if (n.role === 'lp') n.rel = 95;
      S.setGc(g, d.id, 'redriver'); run(g, () => { if (!d.lpId) S.pitchLp(g, d.id, 'hollis'); return !!d.lpId; });
      expect(S.closeDeal(g, d.id).ok).toBe(true);
      const gc = getNpc(g, 'redriver'), other = getNpc(g, 'cowtown'), r0 = gc.rel, o0 = other.rel;
      g.decisions.push({ id: g.nextId++, kind: 'changeOrder', dealId: d.id, title: 'Change order request', body: '', options: [], data: { cost: 20000 } });
      const res = S.resolveDecision(g, g.decisions[0].id, 'fight');
      const hit = r0 - gc.rel;
      expect(hit, res.msg).toBeGreaterThanOrEqual(4); expect(hit).toBeLessThanOrEqual(8);
      if (/backed down/.test(res.msg)) expect(hit).toBe(7);
      expect(o0 - other.rel).toBe(Math.round(hit / 3)); expect(other.log![0].why).toMatch(/^Word got around/);
    }
  });
});

describe('broken promises', () => {
  it('walking after the deposit goes hard hits that land broker, and a third of it reaches the other one', () => {
    const g = S.newGame(51), d = toPredev(g, 'bluemound', 'ios');
    const dusty = getNpc(g, 'dusty'), mags = getNpc(g, 'mags'), d0 = dusty.rel, m0 = mags.rel, rep0 = g.rep.brokers;
    expect(d.earnestHard).toBe(true);
    S.walkDeal(g, d.id);
    expect(d0 - dusty.rel).toBe(8); expect(m0 - mags.rel).toBe(3); expect(g.rep.brokers).toBe(rep0 - 2);
  });
  it('walking during due diligence costs nothing', () => {
    const g = S.newGame(52), p = getParcel(g, 'bluemound');
    let r = S.makeOffer(g, 'bluemound', 'ios', askPrice(g, p)); for (let i = 0; i < 40 && !r.ok; i++) r = S.makeOffer(g, 'bluemound', 'ios', askPrice(g, p));
    const before = rels(g); S.walkDeal(g, g.deals[0].id);
    expect(rels(g)).toEqual(before);
  });
  it('word travels to everyone in the same business and your name takes the hit', () => {
    const g = S.newGame(53), lp = getNpc(g, 'caddo'); lp.rel = 60;
    const others = g.npcs.filter((n) => n.role === 'lp' && n !== lp).map((n) => [n, n.rel] as const), rep0 = g.rep.investors, lenders = g.npcs.filter((n) => n.role === 'lender').map((n) => n.rel);
    brokenPromise(g, lp, 9, 'A capital call went on the credit line');
    expect(lp.rel).toBe(51); for (const [n, was] of others) expect(was - n.rel, n.id).toBe(Math.min(was, 3));
    expect(g.rep.investors).toBe(rep0 - 2); expect(g.npcs.filter((n) => n.role === 'lender').map((n) => n.rel)).toEqual(lenders);
  });
  it('refinancing inside two years stings the construction lender a little; after that it does not', () => {
    const play = (wait: number) => {
      const g = S.newGame(54);
      for (const n of g.npcs) if (n.role === 'lp') n.rel = 95;
      const d = toPredev(g, 'bluemound', 'ios');
      S.setGc(g, d.id, 'cowtown'); run(g, () => { if (!d.lpId) S.pitchLp(g, d.id, 'hollis'); return !!d.lpId; });
      expect(S.closeDeal(g, d.id).ok).toBe(true);
      run(g, () => d.phase === 'operations' && S.currentRent(g, d) > 0 && g.day - d.closeDay >= wait);
      const bank = getNpc(g, d.loan!.lenderId), early = S.refiEarly(g, d), b0 = bank.rel;
      const r = S.refinance(g, d.id);
      return { ok: r.ok, early, drop: b0 - bank.rel };
    };
    const soon = play(0), late = play(721);
    expect(soon.early).toBe(true); if (soon.ok) expect(soon.drop).toBe(3);
    expect(late.early).toBe(false); if (late.ok) expect(late.drop).toBe(0);
    expect(soon.ok || late.ok).toBe(true);
  });
});

describe('rivals court neglected contacts', () => {
  const neglected = (seed: number) => { const g = S.newGame(seed), n = getNpc(g, 'dusty'); g.day = 600; adjust(g, n, -20, 'Passed over'); n.lastTouch = 300; return { g, n }; };
  it('only someone you once knew, have let slip under 40, and have not called in six months', () => {
    const { g, n } = neglected(61);
    expect(n.rel).toBe(32); expect(poachable(g, n)).toBe(true);
    n.lastTouch = 500; expect(poachable(g, n)).toBe(false); n.lastTouch = 300;
    n.rel = 41; expect(poachable(g, n)).toBe(false); n.rel = 32;
    expect(poachable(g, getNpc(g, 'mags'))).toBe(false); // a stranger is not a neglected friend
    expect(poachable(g, getNpc(g, 'hollis'))).toBe(false); // rivals court brokers and lenders
  });
  it('warns first; a call ends it; ignored for two months, the contact is lost until the relationship is back to 50', () => {
    const { g, n } = neglected(62);
    for (let i = 0; i < 40 && !n.courted; i++) { g.day += 30; stepRivals(g, hooks); }
    expect(n.courted).toBeTruthy(); expect(n.courted!.lost).toBe(false);
    expect(g.news.some((x) => /has been taking Dusty to lunch/.test(x.text))).toBe(true); expect(courting(g).length).toBe(1);
    // branch one: the player calls
    const called: Game = JSON.parse(JSON.stringify(g)); called.attention = 4;
    S.network(called, 'dusty', 'coffee'); expect(getNpc(called, 'dusty').courted).toBeNull();
    // branch two: the player does nothing
    g.day += 30; stepRivals(g, hooks); expect(n.courted!.lost).toBe(false);
    g.day += 30; stepRivals(g, hooks); expect(n.courted!.lost).toBe(true);
    expect(sharesPockets(g, n)).toBe(false);
    n.rel = 49; adjust(g, n, 0.5, 'Coffee'); expect(n.courted).toBeTruthy();
    adjust(g, n, 1, 'Coffee'); expect(n.courted).toBeNull(); expect(g.news[0].text).toMatch(/back in your corner/);
  });
  it('a lender lost to a rival quotes you 25 basis points more', () => {
    const g = S.newGame(63), bank = getNpc(g, 'trinityregional'), base = lenderRateAdj(g, bank);
    bank.courted = { by: 'stonegate', since: 0, lost: true };
    expect(lenderRateAdj(g, bank) - base).toBeCloseTo(0.0025, 6);
  });
  it('uses only the rivals\' random stream', () => {
    const a = S.newGame(64), b = S.newGame(64);
    b.day = a.day = 600;
    for (const n of b.npcs) if (n.role === 'broker' || n.role === 'lender') { adjust(b, n, -1, 'x'); n.rel = 20; n.lastTouch = 0; }
    for (let m = 0; m < 24; m++) { a.day += 30; b.day += 30; stepRivals(a, hooks); stepRivals(b, hooks); }
    expect(courting(b).length).toBeGreaterThan(0); expect(courting(a).length).toBe(0);
    expect(b.rng).toBe(a.rng); expect(a.rng).toBe(S.newGame(64).rng); // the main stream never moved
    expect(b.rivalRng).not.toBe(a.rivalRng); // the rivals' own stream did
  });
});

describe('people change firms', () => {
  it('the person moves, the seats keep their ids, and loans stay with the bank that made them', () => {
    const g = S.newGame(71);
    for (const n of g.npcs) if (n.role === 'lp') n.rel = 95;
    const d = toPredev(g, 'bluemound', 'ios');
    S.setGc(g, d.id, 'cowtown'); S.setLender(g, d.id, 'crosstimbers'); run(g, () => { if (!d.lpId) S.pitchLp(g, d.id, 'hollis'); return !!d.lpId; });
    expect(S.closeDeal(g, d.id).ok).toBe(true); expect(d.loan!.lenderId).toBe('crosstimbers');
    const ids = g.npcs.map((n) => n.id), wes = getNpc(g, 'crosstimbers'), jo = getNpc(g, 'trinityregional');
    wes.rel = 80; jo.rel = 30;
    const mv = movePerson(g, 'crosstimbers', 'trinityregional')!;
    expect(mv.person).toBe('Wes Amador'); expect(mv.replaced).toBe('Joanna Brandt');
    expect(g.npcs.map((n) => n.id)).toEqual(ids);
    expect(getNpc(g, 'trinityregional').name).toBe('Wes Amador'); expect(getNpc(g, 'trinityregional').org).toBe('Trinity Regional Bank');
    expect(getNpc(g, 'trinityregional').rel).toBe(48); // max(30, 60% of 80)
    expect(getNpc(g, 'crosstimbers').name).toBe(mv.successor); expect(mv.successor).not.toBe('Wes Amador');
    expect(getNpc(g, 'crosstimbers').rel).toBe(baselineOf(getNpc(g, 'crosstimbers')) - 10);
    expect(getNpc(g, d.loan!.lenderId).org).toBe('Cross Timbers Community Bank'); expect(getNpc(g, d.gcId!)).toBeTruthy(); expect(getNpc(g, d.lpId!)).toBeTruthy();
    run(g, () => d.phase === 'operations'); // and the deal carries on
  });
  it('the new firm keeps its own number when that was already higher', () => {
    const g = S.newGame(72); getNpc(g, 'priya').rel = 40; getNpc(g, 'calvin').rel = 66;
    movePerson(g, 'priya', 'calvin');
    expect(getNpc(g, 'calvin').name).toBe('Priya Raman'); expect(getNpc(g, 'calvin').rel).toBeCloseTo(66, 0);
    expect(movePerson(g, 'priya', 'crosstimbers')).toBeNull(); expect(movePerson(g, 'priya', 'priya')).toBeNull(); // only between firms of the same kind
  });
  it('happens about once every two to four years, without touching the random stream', () => {
    for (const seed of [1, 2, 3]) {
      const g = S.newGame(seed), rng = g.rng, names = () => g.npcs.map((n) => n.name).join('|');
      expect(g.nextMove).toBeGreaterThanOrEqual(720); expect(g.nextMove).toBeLessThanOrEqual(1440);
      const start = names(); let moves = 0, last = start;
      for (let m = 1; m <= 120; m++) { g.day = m * 30; const mv = maybeMove(g); if (mv) { moves++; expect(mv.from.role).toBe(mv.to.role); expect(['lender', 'tenantrep']).toContain(mv.from.role); expect(names()).not.toBe(last); last = names(); } }
      expect(moves).toBeGreaterThanOrEqual(2); expect(moves).toBeLessThanOrEqual(5);
      expect(g.rng).toBe(rng); expect(new Set(g.npcs.map((n) => n.name)).size).toBe(g.npcs.length);
      expect(g.npcs.find((n) => n.id === 'mesa')!.name).toBe('Dana Whitfield'); // the Pro-only debt fund is not in a Rookie Rolodex
    }
  });
});

describe('a whole career', () => {
  it('a player who works the phones keeps a handful of strong relationships, never the whole Rolodex', () => {
    const g = botPlay(S.newGame(3, 'Bot', 'rookie', 10), 10);
    const strong = g.npcs.filter((n) => n.rel >= 80).length, warm = g.npcs.filter((n) => n.rel >= 60).length;
    console.log(`  rels after 10 years: ${g.npcs.map((n) => `${n.id} ${Math.round(n.rel)}`).join(', ')}`);
    expect(strong).toBeGreaterThanOrEqual(1); expect(strong).toBeLessThanOrEqual(6);
    expect(warm).toBeGreaterThanOrEqual(4); expect(warm).toBeLessThan(g.npcs.length - 3);
    expect(g.npcs.some((n) => isLoyal(g, n))).toBe(true);
    expect(JSON.stringify(g)).not.toMatch(/Infinity|NaN/);
    for (const n of g.npcs) { expect(Number.isFinite(n.rel)).toBe(true); expect(n.rel).toBeGreaterThanOrEqual(0); expect(n.rel).toBeLessThanOrEqual(100); expect(n.log!.length).toBeLessThanOrEqual(6); }
  }, 240000);
  it('one who never calls anyone ends with a colder Rolodex and no better a result', () => {
    const worked = [1, 3, 9].map((s) => botPlay(S.newGame(s, 'Bot', 'rookie', 10), 10)), aloof = [1, 3, 9].map((s) => botPlay(S.newGame(s, 'Bot', 'rookie', 10), 10, 'aloof'));
    const avgRel = (gs: Game[]) => gs.reduce((t, g) => t + g.npcs.reduce((s, n) => s + n.rel, 0) / g.npcs.length, 0) / gs.length, worth = (gs: Game[]) => gs.reduce((t, g) => t + scoreGame(g).netWorth, 0) / gs.length;
    console.log(`  works the phones: average relationship ${avgRel(worked).toFixed(0)}, net worth $${(worth(worked) / 1e6).toFixed(0)}M | never calls: ${avgRel(aloof).toFixed(0)}, $${(worth(aloof) / 1e6).toFixed(0)}M`);
    expect(avgRel(worked)).toBeGreaterThan(avgRel(aloof) + 8);
  }, 480000);
});
