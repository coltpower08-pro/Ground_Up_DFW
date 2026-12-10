// Relationships that move. A contact's number goes up when you work together and down when you pass them over,
// break a promise, or simply stop calling. Nothing here draws from the game's random stream, so the costs the
// player is shown ("passing over Wes costs about 4 points") are exactly what happens.
import { BROKER_TURF, NEW_PEOPLE, REP_TURF, makeNpcs } from '../content/world';
import type { Deal, DealType, Game, Npc, Parcel, RepKey } from './types';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** Days without contact before a relationship starts to cool: six months for most, two for a close one (70 and up). */
export const NEGLECT_DAYS = 180, CLOSE_LEVEL = 70, CLOSE_DAYS = 60;
export const graceDays = (n: Pick<Npc, 'rel'>) => (n.rel >= CLOSE_LEVEL ? CLOSE_DAYS : NEGLECT_DAYS);
/** How far back "used on a deal" counts toward loyalty: three game years. */
export const LOYAL_WINDOW = 1080;
export const LOYAL_DEALS = 2;
/** Where a neglected relationship settles, by role. */
export const BASELINE: Record<Npc['role'], number> = { broker: 35, tenantrep: 30, lp: 30, lender: 30, city: 30, gc: 30 };
export const baselineOf = (n: Npc) => n.baseline ?? BASELINE[n.role];
export const repKeyOf = (n: Npc): RepKey | null => (n.role === 'lp' ? 'investors' : n.role === 'lender' ? 'lenders' : n.role === 'city' ? 'city' : n.role === 'tenantrep' ? 'tenants' : n.role === 'broker' ? 'brokers' : null);
/** What to call someone in a sentence: a first name for people, the full name for firms and families. */
export const shortName = (n: Npc) => (n.role === 'gc' || /^(The |Trinity Trail|Caddo|Lone Star)/.test(n.name) ? n.name : n.name.split(' ')[0]);

function say(g: Game, text: string, tone: 'good' | 'bad' | 'info' = 'info') { g.news.unshift({ day: g.day, text, tone }); if (g.news.length > 60) g.news.pop(); }
const rivalName = (g: Game, id: string) => g.rivals?.find((r) => r.id === id)?.name ?? 'A rival firm';

/** Fill in the relationship fields on a contact from an older save (or a brand-new one). */
export function initNpc(n: Npc, day: number): Npc {
  n.lastTouch ??= day; n.streak ??= 0; n.log ??= []; n.used ??= []; n.courted ??= null;
  n.baseline ??= makeNpcs().find((x) => x.id === n.id)?.baseline ?? BASELINE[n.role];
  return n;
}

// ---------- perks that switch on and off at a level ----------

/** Two or more deals together in the last three years, and still on at least neutral terms. Nobody a rival has won over is loyal to you. */
export const isLoyal = (g: Game, n: Npc) => (n.used ?? []).filter((d) => d > g.day - LOYAL_WINDOW).length >= LOYAL_DEALS && n.rel >= baselineOf(n) && !n.courted?.lost;
/** Deals together inside the loyalty window. */
export const recentDeals = (g: Game, n: Npc) => (n.used ?? []).filter((d) => d > g.day - LOYAL_WINDOW).length;
/** The level at which a land broker shares pocket listings: 60, or 50 for a loyal partner. */
export const pocketLevel = (g: Game, n: Npc) => (isLoyal(g, n) ? 50 : 60);
export const sharesPockets = (g: Game, n: Npc) => n.rel >= pocketLevel(g, n) && !n.courted?.lost;
/** Untouched long enough to be cooling, and with something left to lose. */
export const isCooling = (g: Game, n: Npc) => g.day - (n.lastTouch ?? g.day) >= graceDays(n) && n.rel > baselineOf(n);
export const monthsQuiet = (g: Game, n: Npc) => Math.floor((g.day - (n.lastTouch ?? g.day)) / 30);
/** Net change over the last three months, from the log. */
export const trendOf = (g: Game, n: Npc) => (n.log ?? []).filter((l) => l.day > g.day - 90).reduce((s, l) => s + l.delta, 0);

interface Gate { applies: (n: Npc) => boolean; at: (g: Game, n: Npc) => number; lose: (n: Npc) => string; gain: (n: Npc) => string }
/** Levels that switch a perk on or off. Crossing one is worth a line of news. */
const GATES: Gate[] = [
  { applies: (n) => n.role === 'broker', at: pocketLevel,
    lose: (n) => `${shortName(n)} has stopped sending you pocket listings. They come back when the relationship does.`,
    gain: (n) => `${shortName(n)} is sharing pocket listings. Look for the purple sites on the map.` },
  { applies: (n) => n.id === 'trinityregional', at: () => 50,
    lose: (n) => `${n.org} is back to lending 60% of cost. The extra 5% came with the relationship.`,
    gain: (n) => `${n.org} will now lend 65% of cost.` },
  { applies: (n) => n.id === 'crosstimbers', at: () => 60,
    lose: (n) => `${n.org} is back to lending 60% of cost. The extra 5% came with the relationship.`,
    gain: (n) => `${n.org} will now lend 65% of cost.` },
  { applies: (n) => n.role === 'gc', at: () => 25,
    lose: (n) => `${n.name} now puts other clients first. Hire them and expect to be bumped on the schedule.`,
    gain: () => '' },
];

// ---------- the one place a relationship changes ----------

/** Move a relationship and record why. Returns the change actually applied. */
export function adjust(g: Game, n: Npc, delta: number, why: string, o: { touch?: boolean; merge?: boolean; exact?: boolean } = {}): number {
  initNpc(n, g.day);
  const before = n.rel;
  // the last stretch is the hardest: someone who already thinks well of you has less room to be impressed
  if (delta > 0 && !o.exact) delta *= before >= 85 ? 0.35 : before >= CLOSE_LEVEL ? 0.6 : 1;
  n.rel = clamp(n.rel + delta, 0, 100);
  const d = n.rel - before;
  if (o.touch) touch(g, n);
  if (Math.abs(d) >= 0.05) {
    const log = n.log!;
    // a long quiet spell is one line that grows, not a line a month
    if (o.merge && log[0]?.why === why) { log[0].delta += d; log[0].day = g.day; } else log.unshift({ day: g.day, delta: d, why });
    if (log.length > 6) log.length = 6;
    for (const gate of GATES) {
      if (!gate.applies(n)) continue;
      const at = gate.at(g, n);
      if (before >= at && n.rel < at) say(g, gate.lose(n), 'bad');
      else if (before < at && n.rel >= at && gate.gain(n)) say(g, gate.gain(n), 'good');
    }
    if (n.courted?.lost && n.rel >= 50) { say(g, `${shortName(n)} is back in your corner. ${rivalName(g, n.courted.by)} no longer gets the first call.`, 'good'); n.courted = null; }
  }
  return d;
}

/** Real contact: resets the clock on neglect, and sees off a rival who has only started calling. */
export function touch(g: Game, n: Npc) {
  n.lastTouch = g.day;
  if (n.courted && !n.courted.lost) { say(g, `${shortName(n)} appreciated hearing from you. ${rivalName(g, n.courted.by)} will have to buy lunch for someone else.`, 'good'); n.courted = null; }
}

/** Month close: anyone you have not been in touch with drifts back toward neutral. Close relationships cool sooner and faster. */
export function monthlyDecay(g: Game) {
  for (const n of g.npcs) {
    initNpc(n, g.day);
    const base = baselineOf(n);
    if (g.day - n.lastTouch! < graceDays(n) || n.rel <= base) continue;
    const drop = n.rel >= 85 ? 3 : n.rel >= CLOSE_LEVEL ? 2 : n.rel > 50 ? 1.5 : 1;
    adjust(g, n, -Math.min(drop, n.rel - base), 'Out of touch', { merge: true });
  }
}

/**
 * How far coffee and dinners alone can take a relationship. Socialising gets you to friendly (70); past that it takes
 * real business together. And it buys less with someone you keep passing over: 10 points less for each time in a row.
 */
export const SOCIAL_CAP = 70;
export const socialCap = (n: Npc) => Math.max(baselineOf(n), SOCIAL_CAP - 10 * Math.max(0, -(n.streak ?? 0)));
/** Being passed over hurts, but a firm that still wants your business never writes you off completely. */
export const PASS_FLOOR = 10;

// ---------- chosen, or passed over ----------

/** What passing this contact over would cost right now: 3 the first time, one more each time in a row, up to 6. */
export function passCost(n: Npc, base = 3, max = 6): number {
  const prior = Math.max(0, -(n.streak ?? 0));
  return Math.max(0, Math.min(n.rel - PASS_FLOOR, Math.min(max, base + prior)));
}
export function passOver(g: Game, n: Npc, why: string, base = 3, max = 6): number {
  initNpc(n, g.day);
  const cost = passCost(n, base, max);
  n.streak = Math.min(0, n.streak!) - 1;
  return adjust(g, n, -cost, why);
}
/** Picked for a deal: a gain, a touch, and one more toward loyal-partner standing. */
export function choose(g: Game, n: Npc, gain: number, why: string, counts = true) {
  initNpc(n, g.day);
  const was = isLoyal(g, n);
  n.streak = Math.max(0, n.streak!) + 1;
  if (counts) { n.used = [...n.used!.filter((d) => d > g.day - LOYAL_WINDOW * 2), g.day]; }
  adjust(g, n, gain, why, { touch: true });
  if (!was && isLoyal(g, n)) say(g, `${shortName(n)} now treats you as a loyal partner: ${LOYAL_PERK[n.role]}`, 'good');
}
export const LOYAL_PERK: Record<Npc['role'], string> = {
  lender: 'a lower rate and fee, and 5% more of the cost once the relationship is strong.',
  gc: 'a sharper price, fewer change orders and first place on the schedule.',
  lp: 'a quicker yes and a bigger maximum check.',
  broker: 'first look ahead of rival firms, and pocket listings from 50 instead of 60.',
  tenantrep: 'their clients tour your space first.',
  city: 'a steady working relationship.',
};

/** A broken promise: the hit lands on one contact, a third of it on everyone else in the same business, and your name suffers. */
export function brokenPromise(g: Game, n: Npc, hit: number, why: string, repHit = Math.max(1, Math.round(hit / 4))) {
  adjust(g, n, -hit, why);
  const third = Math.round(hit / 3);
  if (third >= 1) for (const o of g.npcs) if (o !== n && o.role === n.role) adjust(g, o, -third, `Word got around: ${why.charAt(0).toLowerCase()}${why.slice(1)}`);
  const k = repKeyOf(n);
  if (k && repHit) g.rep[k] = clamp(g.rep[k] - repHit, 0, 100);
}

// ---------- who covers what ----------

export const landBrokers = (g: Game) => g.npcs.filter((n) => n.role === 'broker');
/** The land broker whose territory a site is in. */
export function brokerFor(g: Game, p: Pick<Parcel, 'district'>): Npc {
  const id = Object.keys(BROKER_TURF).find((k) => BROKER_TURF[k].includes(p.district)) ?? 'dusty';
  return g.npcs.find((n) => n.id === id) ?? g.npcs.find((n) => n.role === 'broker')!;
}
export const tenantReps = (g: Game) => g.npcs.filter((n) => n.role === 'tenantrep');
/** The tenant rep working a property: the one given the first call, or else the desk that handles that kind of tenant. */
export function repFor(g: Game, d: Pick<Deal, 'type' | 'repId'>): Npc {
  const picked = d.repId ? g.npcs.find((n) => n.id === d.repId) : null;
  if (picked) return picked;
  const id = Object.keys(REP_TURF).find((k) => REP_TURF[k].includes(d.type as DealType)) ?? 'priya';
  return g.npcs.find((n) => n.id === id) ?? g.npcs.find((n) => n.role === 'tenantrep')!;
}
/** How hard a tenant rep works your space, as the relationship number the leasing math uses. */
export const repPull = (g: Game, d: Pick<Deal, 'type' | 'repId'>) => { const n = repFor(g, d); return n.courted?.lost ? Math.min(n.rel, 15) : Math.min(100, n.rel + (d.repId ? 10 : 0) + (isLoyal(g, n) ? 5 : 0)); };

// ---------- contractors ----------

/** A contractor's bid moves about 3% either way with the relationship, and a loyal partner sharpens the pencil further. */
export const gcCostFactor = (g: Game, n: Npc) => (n.costFactor ?? 1) * (1 - clamp((n.rel - 60) / 40, -1, 1) * 0.03) * (isLoyal(g, n) ? (n.rel >= 75 ? 0.98 : 0.99) : 1);
/** Multiplier on change-order odds and on delay risk. */
export const gcTrouble = (g: Game, n: Npc) => clamp(1 + (45 - n.rel) / 90, 0.6, 1.5) * (isLoyal(g, n) ? 0.75 : 1);
/** Below 25 a contractor starts your job late, behind clients they would rather keep. */
export const BUMP_LEVEL = 25, BUMP_DAYS = 21;
export const wouldBump = (n: Npc) => n.rel < BUMP_LEVEL;

// ---------- lenders and investors ----------

/** Change to a lender's rate: a loyal partner shaves 10 to 25 basis points; a lender a rival has won over adds 25. */
export const lenderRateAdj = (g: Game, n: Npc) => (isLoyal(g, n) ? (n.rel >= 80 ? -0.0025 : n.rel >= 60 ? -0.0015 : -0.001) : 0) + (n.courted?.lost ? 0.0025 : 0);
export const lenderFeeAdj = (g: Game, n: Npc) => (isLoyal(g, n) ? -0.0025 : 0);
export const lenderLtcAdj = (g: Game, n: Npc) => (isLoyal(g, n) && n.rel >= 80 ? 0.05 : 0);
/** A loyal investor writes a bigger check. */
export const lpMaxCheck = (g: Game, n: Npc) => (n.maxCheck ?? 0) * (isLoyal(g, n) ? 1.15 : 1);
export const lpPitchBonus = (g: Game, n: Npc) => (isLoyal(g, n) ? 0.1 : 0);

// ---------- people change firms ----------

/** A repeatable number from 0 to 1 that depends only on the seed and a salt, so job moves never disturb the main random stream. */
export function det(g: Game, salt: number): number {
  let t = (Math.imul(g.seed ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(salt | 0, 0xc2b2ae35) + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
/** Someone moves about once every two to four game years. */
export const scheduleMove = (g: Game, from = g.day) => { g.nextMove = from + 720 + Math.floor(det(g, from + 17) * 720); };

export interface Move { person: string; from: Npc; to: Npc; replaced: string; successor: string; relBefore: number; relAfter: number; hadThere: number }
/**
 * The person in one seat takes a seat at another firm of the same kind. Seats keep their ids, so every loan, contract and
 * investor record still points at the right firm. The relationship travels with the person at 60%, or the new firm's own
 * number if that is higher; the old firm puts a stranger on your account.
 */
export function movePerson(g: Game, fromId: string, toId: string): Move | null {
  const from = g.npcs.find((n) => n.id === fromId), to = g.npcs.find((n) => n.id === toId);
  if (!from || !to || from === to || from.role !== to.role) return null;
  initNpc(from, g.day); initNpc(to, g.day);
  const person = from.name, replaced = to.name, relBefore = from.rel, hadThere = to.rel;
  const taken = new Set(g.npcs.map((n) => n.name));
  g.moves = (g.moves ?? 0) + 1;
  let successor = NEW_PEOPLE[(g.moves - 1) % NEW_PEOPLE.length];
  for (let i = 0; taken.has(successor) && i < NEW_PEOPLE.length; i++) successor = NEW_PEOPLE[(g.moves + i) % NEW_PEOPLE.length];
  to.name = person;
  const carried = Math.round(relBefore * 0.6);
  if (carried > to.rel) adjust(g, to, carried - to.rel, `${person} joined from ${from.org} and brought your history along`, { exact: true });
  else adjust(g, to, 0.1, `${person} joined from ${from.org}`);
  to.lastTouch = g.day; to.courted = null;
  from.name = successor;
  const fresh = Math.max(0, baselineOf(from) - 10);
  adjust(g, from, fresh - from.rel, `${person} left for ${to.org}. ${successor} does not know you yet`, { exact: true });
  from.lastTouch = g.day; from.streak = 0; from.used = []; from.courted = null;
  return { person, from, to, replaced, successor, relBefore, relAfter: to.rel, hadThere };
}
/** Month close: when the day comes, pick who moves. Lenders mostly, sometimes a tenant rep; land brokers own their shops. */
export function maybeMove(g: Game): Move | null {
  if (g.nextMove === undefined) { scheduleMove(g); return null; }
  if (g.day < g.nextMove) return null;
  const role: Npc['role'] = det(g, g.day + 3) < 0.75 ? 'lender' : 'tenantrep';
  const seats = g.npcs.filter((n) => n.role === role && (!n.proOnly || g.difficulty === 'pro'));
  scheduleMove(g);
  if (seats.length < 2) return null;
  const a = seats[Math.floor(det(g, g.day + 5) * seats.length)], rest = seats.filter((n) => n !== a), b = rest[Math.floor(det(g, g.day + 7) * rest.length)];
  return movePerson(g, a.id, b.id);
}
