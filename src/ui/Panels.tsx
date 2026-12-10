// Left-rail panels: Deals, Rolodex, Capital, Portfolio, Market, Almanac.
import { scoreGame } from '../engine/score';
import { CONTESTED_POINTS, courting, league, rankBonusPct } from '../engine/rivals';
import { SOCIAL_CAP, baselineOf, graceDays, isCooling, isLoyal, monthsQuiet, recentDeals, shortName, socialCap, trendOf } from '../engine/relations';
import { TYPE_SHORT } from '../engine/params';
import { ACHIEVEMENTS } from '../content/achievements';
import { useState } from 'react';
import { GLOSSARY } from '../content/glossary';
import { DISTRICTS } from '../content/world';
import { ll } from '../render/layout';
import * as S from '../engine/sim';
import { CYCLE, STAFF } from '../engine/params';
import { BASE_VAC, buildCost, capFor, districtRent, leaseUpBase, metroRent, typeCap, vacancyFor } from '../engine/market';
import { HURDLE, lenderRate } from '../engine/proforma';
import { LOC_LIMIT, OVERHEAD, type DealType, type Game, type Npc, type StaffKey } from '../engine/types';
import { dateStr, money, mult, pct } from './format';
import { Bar, Btn, Chip, PHASE_LABEL, Row, Section, Term } from './kit';
import { useGame, useUI, type PanelId } from './store';

const TITLES: Record<PanelId, string> = { deals: 'Deals', rolodex: 'Rolodex', capital: 'Capital', portfolio: 'Portfolio', market: 'Market', almanac: 'Almanac', milestones: 'Milestones', rivals: 'Competitors' };

export function Panel() {
  const g = useGame();
  const panel = useUI((s) => s.panel), set = useUI((s) => s.set);
  if (!panel) return null;
  return (
    <div className="glass rise absolute bottom-[124px] left-[92px] top-[72px] z-30 flex w-[480px] max-w-[calc(100vw-104px)] flex-col overflow-hidden">
      <header className="flex items-center justify-between border-b border-line px-5 py-3">
        <h2 className="display text-[26px] font-semibold">{TITLES[panel]}</h2>
        <button type="button" aria-label="Close panel" onClick={() => set({ panel: null })} className="flex h-7 w-7 items-center justify-center rounded-full text-ink2 hover:bg-black/10">✕</button>
      </header>
      <div className="scroll flex-1 px-5 py-4">
        {panel === 'deals' && <Deals g={g} />}
        {panel === 'rolodex' && <Rolodex g={g} />}
        {panel === 'capital' && <Capital g={g} />}
        {panel === 'portfolio' && <Portfolio g={g} />}
        {panel === 'market' && <Market g={g} />}
        {panel === 'rivals' && <Rivals g={g} />}
        {panel === 'almanac' && <Almanac g={g} />}
        {panel === 'milestones' && <Milestones g={g} />}
      </div>
    </div>
  );
}

function Deals({ g }: { g: Game }) {
  const set = useUI((s) => s.set);
  const live = g.deals.filter((d) => !['sold', 'dead'].includes(d.phase));
  const sold = g.deals.filter((d) => d.phase === 'sold').sort((a, b) => (b.result!.lpIrr || 0) - (a.result!.lpIrr || 0));
  const dead = g.deals.filter((d) => d.phase === 'dead');
  const open = (id: string) => set({ sel: { kind: 'deal', id }, panel: null });
  return (
    <>
      <Section title={`Active (${live.length})`}>
        {live.length === 0 && <p className="text-ink2">No active deals. Click a site with a dashed outline on the map to make an offer.</p>}
        <div className="space-y-1.5">{live.map((d) => (
          <button key={d.id} type="button" onClick={() => open(d.id)} className="flex w-full items-center justify-between rounded-xl border border-line bg-white/60 p-2.5 text-left hover:bg-white">
            <span className="font-medium">{d.name}</span><Chip tone="accent">{PHASE_LABEL[d.phase]}</Chip>
          </button>))}
        </div>
      </Section>
      <Section title="Hall of fame">
        {sold.length === 0 && <p className="text-ink2">Your completed deals will rank here by investor return.</p>}
        <div className="space-y-1.5">{sold.map((d, i) => (
          <button key={d.id} type="button" onClick={() => open(d.id)} className="grid w-full grid-cols-[22px_1fr_auto] items-center gap-2 rounded-xl border border-line bg-white/60 p-2.5 text-left hover:bg-white">
            <span className="display text-[18px] font-bold text-ink2">{i + 1}</span>
            <span><span className="block font-medium">{d.name}</span><span className="num block text-[12px] text-ink2">Profit {money(d.result!.profit)} · {d.result!.months} months</span></span>
            <span className="num text-right"><span className="display block text-[20px] font-semibold leading-none">{pct(d.result!.lpIrr, 0)}</span><span className="text-[11.5px] text-ink2">{mult(d.result!.lpMultiple)} to investors</span></span>
          </button>))}
        </div>
      </Section>
      {dead.length > 0 && <Section title="Dropped"><p className="text-[13px] text-ink2">{dead.map((d) => d.name).join(', ')}. Dead-deal costs so far: {money(g.stats.deadDealCosts)}.</p></Section>}
    </>
  );
}

const ROLE_TITLE: Record<Npc['role'], string> = { broker: 'Brokers', tenantrep: 'Brokers', lp: 'Investors', lender: 'Lenders', city: 'City hall', gc: 'Contractors' };

function Rolodex({ g }: { g: Game }) {
  const act = useUI((s) => s.act);
  const [open, setOpen] = useState<string | null>(null);
  const groups = ['Brokers', 'Investors', 'Lenders', 'City hall', 'Contractors'];
  const spoke = (n: Npc) => { const m = monthsQuiet(g, n); return m <= 0 ? 'this month' : m === 1 ? 'last month' : `${m} months ago`; };
  return (
    <>
      <div className="flex items-center justify-between rounded-xl border border-line bg-white/60 p-3">
        <div><div className="font-semibold">Attention this month</div><div className="text-[12.5px] text-ink2">Coffee costs 1 and $150. A dinner or a day at the lease costs 2 and $1,500. Refills on the 1st.</div></div>
        <div className="flex gap-1 pl-3">{[0, 1, 2, 3].map((i) => <i key={i} className={`h-3.5 w-3.5 rounded-full ${i < g.attention ? 'bg-accent' : 'bg-black/15'}`} />)}</div>
      </div>
      <p className="mt-2 text-[12.5px] text-ink2"><Term k="reldecay">Relationships move.</Term> Anyone you have not spoken to in six months cools toward neutral; close contacts (70+) cool after two. Coffee takes a relationship to {SOCIAL_CAP} at most. Past that it takes <Term k="loyal">deals together</Term>, and <Term k="passedover">passing someone over</Term> costs you.</p>
      {groups.map((grp) => (
        <Section key={grp} title={grp}>
          <div className="space-y-2">{g.npcs.filter((n) => ROLE_TITLE[n.role] === grp && (!n.proOnly || g.difficulty === 'pro')).map((n) => {
            const tr = trendOf(g, n), cool = isCooling(g, n), loyal = isLoyal(g, n), cap = socialCap(n), capped = n.rel >= cap - 0.5, passes = Math.max(0, -(n.streak ?? 0));
            const rival = n.courted ? g.rivals?.find((r) => r.id === n.courted!.by)?.name ?? 'a rival' : '';
            const log = n.log ?? [], isOpen = open === n.id;
            return (
              <div key={n.id} data-npc={n.id} className={`rounded-xl border p-3 ${n.courted ? 'border-bad/50 bg-bad/5' : 'border-line bg-white/60'}`}>
                <div className="flex items-baseline justify-between gap-2"><span className="font-semibold">{n.name}</span><span className="text-right text-[12px] text-ink2">{n.org}</span></div>
                {(loyal || cool || n.courted || passes > 0) && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {loyal && <Chip tone="good"><Term k="loyal">Loyal partner</Term></Chip>}
                    {n.courted && <Chip tone="bad"><Term k="courted">{n.courted.lost ? `Lost to ${rival}` : `Being courted by ${rival}`}</Term></Chip>}
                    {cool && <Chip tone="warn"><Term k="reldecay">Cooling</Term></Chip>}
                    {passes > 0 && <Chip><Term k="passedover">Passed over {passes === 1 ? 'last time' : `${passes} times running`}</Term></Chip>}
                  </div>
                )}
                <p className="mt-1 text-[12.5px] text-ink2">{n.blurb}</p>
                <div className="mt-2 flex items-center gap-2.5">
                  <div className="relative flex-1"><Bar value={n.rel / 100} tone={n.courted?.lost ? 'bad' : 'sage'} thin /><i className="absolute top-[-2px] h-[9px] w-px bg-ink/45" style={{ left: `${baselineOf(n)}%` }} title={`Neutral for this contact: ${baselineOf(n)}`} /></div>
                  <span className="num w-7 text-right text-[12.5px] font-semibold">{Math.round(n.rel)}</span>
                  <span className={`num w-4 text-center text-[12px] ${tr >= 1 ? 'text-good' : tr <= -1 ? 'text-bad' : 'text-ink2'}`} title={`${tr >= 0 ? '+' : ''}${Math.round(tr)} over the last three months`} aria-label={tr >= 1 ? 'Rising' : tr <= -1 ? 'Falling' : 'Steady'}>{tr >= 1 ? '▲' : tr <= -1 ? '▼' : '–'}</span>
                  <Btn small disabled={g.attention < 1} onClick={() => act((gg) => S.network(gg, n.id, 'coffee'))}>Coffee</Btn>
                  <Btn small disabled={g.attention < 2} onClick={() => act((gg) => S.network(gg, n.id, 'outing'))}>Outing</Btn>
                </div>
                <div className="mt-1.5 flex items-baseline justify-between gap-2 text-[12px] text-ink2">
                  <span>Last spoke: <span className={cool ? 'font-semibold text-bad' : ''}>{spoke(n)}</span>{!cool && n.rel > baselineOf(n) ? ` · cools after ${Math.round(graceDays(n) / 30)} quiet months` : ''}{recentDeals(g, n) > 0 ? ` · ${recentDeals(g, n)} deal${recentDeals(g, n) === 1 ? '' : 's'} in 3 yrs` : ''}</span>
                  {log.length > 0 && <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : n.id)} className="shrink-0 underline decoration-dotted underline-offset-2 hover:text-ink">Why it changed {isOpen ? '▾' : '▸'}</button>}
                </div>
                {capped && n.rel < 100 && <p className="mt-1 text-[12px] text-ink2">{cap < SOCIAL_CAP ? `Coffee will not lift ${shortName(n)} past ${cap} while you keep passing them over. Give them the next one.` : `Coffee has done what it can. Past ${SOCIAL_CAP} it takes deals together.`}</p>}
                {isOpen && (
                  <ul className="mt-1.5 space-y-0.5 border-t border-line pt-1.5 text-[12px]">{log.map((l, i) => (
                    <li key={i} className="grid grid-cols-[34px_1fr_auto] gap-1.5"><span className={`num font-semibold ${l.delta >= 0 ? 'text-good' : 'text-bad'}`}>{l.delta >= 0 ? '+' : '−'}{Math.abs(l.delta) < 0.95 ? Math.abs(l.delta).toFixed(1) : Math.round(Math.abs(l.delta))}</span><span>{l.why}</span><span className="num text-ink2">{dateStr(l.day)}</span></li>))}
                  </ul>
                )}
              </div>
            );
          })}
          </div>
        </Section>
      ))}
    </>
  );
}

function Capital({ g }: { g: Game }) {
  const act = useUI((s) => s.act);
  const invested = g.deals.reduce((s, d) => s + (d.acct && d.phase !== 'sold' ? d.acct.gpCap : 0), 0);
  const pursuit = S.activeDeals(g).reduce((s, d) => s + (d.budget ? 0 : d.pursuit + d.earnest), 0);
  const reps: [keyof Game['rep'], string][] = [['investors', 'Investors'], ['lenders', 'Lenders'], ['city', 'City hall'], ['brokers', 'Brokers'], ['tenants', 'Tenants']];
  return (
    <>
      <Section title="Your firm">
        <Row label="Cash" value={money(g.cash)} strong />
        <Row label="Your equity in projects, at cost" value={money(invested)} />
        <Row label="Spent chasing open deals" value={money(pursuit)} sub />
        <Row label="Overhead and salaries" value={`${money(OVERHEAD + S.staffCost(g))} a month`} sub />
        <Row label="Bank line of credit" value={`Up to ${money(LOC_LIMIT)} at 15%`} sub />
      </Section>
      <Section title="Your team" right={<span className="num text-[12px] text-ink2">{S.activeDeals(g).length} of {S.maxActive(g)} deals in pursuit</span>}>
        <div className="space-y-1.5">{(Object.keys(STAFF) as StaffKey[]).map((k) => (
          <div key={k} className={`flex items-center gap-3 rounded-xl border p-2.5 ${g.staff[k] ? 'border-good bg-good/10' : 'border-line bg-white/60'}`}>
            <div className="min-w-0 flex-1"><div className="text-[13.5px] font-medium">{STAFF[k].label} <span className="num font-normal text-ink2">· {money(STAFF[k].salary)}/mo</span></div><div className="text-[12px] text-ink2">{STAFF[k].blurb}</div></div>
            <Btn small kind={g.staff[k] ? 'ghost' : 'plain'} onClick={() => act((gg) => S.setStaff(gg, k, !g.staff[k]))}>{g.staff[k] ? 'Let go' : 'Hire'}</Btn>
          </div>))}
        </div>
      </Section>
      <Section title="Earned so far">
        <Row label={<Term k="devfee">Development fees</Term>} value={money(g.stats.feesEarned)} />
        <Row label={<Term k="promote">Promote</Term>} value={money(g.stats.promoteEarned)} />
        <Row label="Paid out to investors" value={money(g.stats.lpDistributed)} />
        <Row label="Dead-deal costs" value={money(g.stats.deadDealCosts)} sub />
      </Section>
      <Section title="Reputation">
        {reps.map(([k, label]) => (<div key={k} className="mb-1.5 grid grid-cols-[84px_1fr_28px] items-center gap-2 text-[13px]"><span>{label}</span><Bar value={g.rep[k] / 100} tone="sage" thin /><span className="num text-right font-semibold">{Math.round(g.rep[k])}</span></div>))}
      </Section>
      <Section title={<Term k="lpgp">Investors</Term>}>
        <table className="num w-full text-[12.5px]"><thead><tr className="text-left text-ink2"><th className="py-1 font-medium">Name</th><th className="font-medium">Max check</th><th className="font-medium">Pref</th><th className="font-medium">Promote</th><th className="font-medium">Needs</th></tr></thead>
          <tbody>{g.npcs.filter((n) => n.role === 'lp').map((n) => (<tr key={n.id} className="border-t border-line"><td className="py-1.5 pr-2 font-medium">{n.name}</td><td>{money(n.maxCheck!)}</td><td>{pct(n.pref!, 0)}</td><td>{pct(n.promote!, 0)}</td><td>{n.minDeals ? `${n.minDeals} deal${n.minDeals > 1 ? 's' : ''}` : 'None'}</td></tr>))}</tbody></table>
      </Section>
      <Section title={<Term k="ltc">Lenders</Term>}>
        <table className="num w-full text-[12.5px]"><thead><tr className="text-left text-ink2"><th className="py-1 font-medium">Bank</th><th className="font-medium">Loan to cost</th><th className="font-medium">Rate</th><th className="font-medium">Max loan</th></tr></thead>
          <tbody>{g.npcs.filter((n) => n.role === 'lender' && (!n.proOnly || g.difficulty === 'pro')).map((n) => (<tr key={n.id} className="border-t border-line"><td className="py-1.5 pr-2 font-medium">{n.org}</td><td>{pct(n.ltc!, 0)}</td><td>{pct(lenderRate(g, n), 2)}</td><td>{money(n.maxLoan!)}</td></tr>))}</tbody></table>
        <p className="mt-1.5 text-[12.5px] text-ink2">{g.difficulty === 'pro' ? 'Rates float with the base rate. You choose the lender on each deal.' : 'In Rookie mode the best available lender is chosen for you.'} Trinity Regional opens after one completed deal or a relationship of 35.</p>
      </Section>
    </>
  );
}

function Portfolio({ g }: { g: Game }) {
  const set = useUI((s) => s.set);
  const owned = g.deals.filter((d) => ['construction', 'leasing', 'operations'].includes(d.phase));
  const rows = owned.map((d) => ({ d, est: d.phase === 'construction' ? null : S.estimateValue(g, d), rent: S.currentRent(g, d) }));
  const totalValue = rows.reduce((s, r) => s + (r.est?.value ?? r.d.costToDate), 0), totalDebt = owned.reduce((s, d) => s + (d.loan?.balance ?? 0), 0);
  return (
    <>
      <div className="grid grid-cols-3 gap-2">
        {[['Properties', String(owned.length)], ['Value', money(totalValue)], ['Debt', money(totalDebt)]].map(([k, v]) => (<div key={k} className="rounded-xl border border-line bg-white/60 px-3 py-2"><div className="text-[11.5px] text-ink2">{k}</div><div className="display num text-[24px] font-semibold leading-tight">{v}</div></div>))}
      </div>
      <Section title="Properties you own">
        {owned.length === 0 && <p className="text-ink2">Nothing yet. Properties appear here once you close on the land.</p>}
        <div className="space-y-1.5">{rows.map(({ d, est, rent }) => (
          <button key={d.id} type="button" onClick={() => set({ sel: { kind: 'deal', id: d.id }, panel: null })} className="w-full rounded-xl border border-line bg-white/60 p-2.5 text-left hover:bg-white">
            <div className="flex items-center justify-between"><span className="font-medium">{d.name}</span><Chip tone={S.fullyLeased(d) ? 'good' : d.phase === 'leasing' ? 'bad' : 'accent'}>{S.fullyLeased(d) ? 'Leased' : d.leases.length ? 'Half leased' : d.phase === 'leasing' ? 'Vacant' : 'Building'}</Chip></div>
            <div className="num mt-0.5 text-[12.5px] text-ink2">{est ? `Value ${money(est.value)}` : `Cost to date ${money(d.costToDate)}`} · Loan {money(d.loan?.balance ?? 0)} · Rent {rent > 0 ? `${money(rent)}/yr` : 'none yet'}</div>
          </button>))}
        </div>
      </Section>
    </>
  );
}

function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return <div className="h-12" />;
  const lo = Math.min(...values), hi = Math.max(...values), w = 200, h = 48;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * w, h - 5 - ((v - lo) / (hi - lo || 1)) * (h - 10)]);
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
  const last = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-12 w-full" preserveAspectRatio="none" role="img" aria-label="Rent trend">
      <path d={`${path}L${w},${h}L0,${h}Z`} fill="var(--accent)" opacity="0.12" /><path d={path} fill="none" stroke="var(--accent)" strokeWidth="1.8" vectorEffect="non-scaling-stroke" /><circle cx={last[0] - 2} cy={last[1]} r="2.6" fill="var(--accent)" />
    </svg>
  );
}

const MKT_TABS: { value: DealType; label: string }[] = [{ value: 'ios', label: 'Yards' }, { value: 'spec', label: 'Industrial' }, { value: 'retail', label: 'Retail' }, { value: 'mf', label: 'Apartments' }, { value: 'office', label: 'Office' }];
const MKT_NOTE: Record<DealType, string> = {
  ios: 'Storage yards are the simplest product. Rent follows truck access and zoning, and almost nothing sits empty for long.',
  spec: 'Warehouses follow freeways, rail and labor. The steadiest of the building types, with thin margins on expensive land.',
  retail: 'Shops follow rooftops, incomes and traffic counts. Corners matter. Many small tenants mean more leasing risk.',
  mf: 'Apartments follow jobs, schools and renters. They sell at the lowest cap rates, and swing hardest with the cycle on the way up.',
  office: 'Office is the weakest market in the metro. Vacancy is high, lease-ups are long, and only the best locations work.',
};
function Market({ g }: { g: Game }) {
  const m = g.market, focusOn = useUI((st) => st.focusOn);
  const [t, setT] = useState<DealType>('ios');
  const rentStr = (v: number) => (t === 'ios' ? money(v) : `$${v.toFixed(2)}`);
  const unit = t === 'ios' ? 'per acre, monthly' : t === 'mf' ? 'net income per SF, yearly' : t === 'spec' ? 'per SF, yearly NNN' : 'net per SF, yearly';
  const hist = g.marketHistory.map((x) => (t === 'ios' ? x.iosRent : t === 'spec' ? x.indRent : x[t] ?? 1));
  const vac = m.vac[t], tight = vac < BASE_VAC[t] * 0.85 ? 'Tight' : vac > BASE_VAC[t] * 1.2 ? 'Soft' : 'Normal';
  const shown = new Set(S.visibleParcels(g).map((p) => p.id));
  return (
    <>
      <div className="eyebrow">Dallas-Fort Worth, by property type</div>
      <div className="mt-2 grid grid-cols-5 gap-1" role="tablist" aria-label="Property type">
        {MKT_TABS.map((o) => (<button key={o.value} type="button" role="tab" aria-selected={t === o.value} onClick={() => setT(o.value)} className={`rounded-lg border px-1 py-1.5 text-[12px] font-medium ${t === o.value ? 'border-accent bg-accent/12 ring-1 ring-accent' : 'border-line bg-white/70 hover:bg-white'}`}>{o.label}</button>))}
      </div>
      <p className="mt-2 text-[12.5px] text-ink2">{MKT_NOTE[t]}</p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-line bg-white/60 p-3"><div className="text-[12px] text-ink2">Metro rent, {unit}</div><div className="display num text-[26px] font-semibold leading-tight">{rentStr(metroRent(g, t))}</div><Spark values={hist} /></div>
        <div className="rounded-xl border border-line bg-white/60 p-3 text-[13px]">
          <Row label={<Term k="caprate">Cap rate</Term>} value={pct(typeCap(g, t), 2)} />
          <Row label={<Term k="vacancy">Vacancy</Term>} value={`${pct(vac, 1)} · ${tight}`} />
          <Row label={<Term k="absorption">Typical lease-up</Term>} value={`${leaseUpBase(t)} months`} />
          <Row label={t === 'ios' ? 'Yard cost per land SF' : 'Build cost per SF'} value={`$${buildCost(g, t).toFixed(t === 'ios' ? 2 : 0)}`} />
          <Row label={<Term k="hurdle">Spread for a C</Term>} value={`${Math.round(HURDLE[t] * 1e4)} bp`} />
        </div>
      </div>
      {g.difficulty === 'pro' && (
        <div className="mt-2 flex items-center justify-between rounded-xl border border-line bg-white/60 p-3">
          <div><div className="text-[12px] text-ink2"><Term k="cycle">Market cycle</Term></div><div className="display text-[22px] font-semibold leading-tight">{CYCLE[g.cycle.phase].label}</div></div>
          <div className="text-right"><div className="text-[12px] text-ink2"><Term k="floating">Base rate</Term></div><div className="display num text-[22px] font-semibold leading-tight">{pct(m.baseRate, 2)}</div></div>
        </div>
      )}
      <Section title="Metro-wide">
        <Row label="Land prices since 2027" value={pct(m.landIndex - 1, 1)} />
        <Row label="Construction costs since 2027" value={pct(m.costIndex - 1, 1)} />
      </Section>
      <Section title={`Districts: ${MKT_TABS.find((o) => o.value === t)!.label.toLowerCase()}`}>
        <p className="mb-2 text-[12.5px] text-ink2">Each district prices off the metro average for this property type. Sorted by rent, highest first. Tap one to fly there.</p>
        <div className="space-y-1.5">{Object.values(DISTRICTS).sort((a, b) => b.rent[t] - a.rent[t]).map((d) => {
          const open = g.parcels.filter((p) => p.district === d.id && p.status === 'available' && !p.existing && (p.fit ?? []).includes(t) && shown.has(p.id)).length;
          const [x, y] = ll(d.at[0], d.at[1]), dm = d.demand[t];
          return (
            <button key={d.id} type="button" onClick={() => focusOn(x, y, 0.75)} className="w-full rounded-xl border border-line bg-white/60 p-2.5 text-left hover:bg-white">
              <div className="flex items-baseline justify-between gap-2"><span className="text-[13.5px] font-semibold">{d.name}</span><span className="num shrink-0 text-[12px] text-ink2">{open} site{open === 1 ? '' : 's'} that suit</span></div>
              <div className="num mt-1 grid grid-cols-4 gap-1 text-[12px]">
                <span>Rent {rentStr(districtRent(g, d.id, t))}</span><span>Cap {pct(capFor(g, d.id, t), 2)}</span><span>Empty {pct(vacancyFor(g, d.id, t), 0)}</span>
                <span className={dm < 0.85 ? 'text-bad' : dm > 1.05 ? 'text-good' : ''}>Demand {dm < 0.85 ? 'weak' : dm > 1.05 ? 'strong' : 'average'}</span>
              </div>
              {(t === 'ios' || t === 'spec') && <div className={`num mt-0.5 text-[12px] ${d.ent < -0.06 ? 'text-bad' : d.ent > 0 ? 'text-good' : 'text-ink2'}`}>Approvals {d.ent === 0 ? 'average' : `${d.ent > 0 ? '+' : ''}${Math.round(d.ent * 100)} pts`}</div>}
            </button>
          );
        })}</div>
      </Section>
      <Section title="News">
        <ul className="space-y-2">{g.news.slice(0, 14).map((n, i) => (<li key={i} className="grid grid-cols-[8px_1fr] gap-2 text-[13px]"><i className={`mt-1.5 h-2 w-2 rounded-full ${n.tone === 'good' ? 'bg-good' : n.tone === 'bad' ? 'bg-bad' : 'bg-ink2/50'}`} /><span><span className="num text-[11.5px] text-ink2">{dateStr(n.day)}</span><br />{n.text}</span></li>))}</ul>
      </Section>
    </>
  );
}

const ORD = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th'];
function Rivals({ g }: { g: Game }) {
  const sc = scoreGame(g), rows = league(g, sc.netWorth), top = rows[0].worth, me = rows.findIndex((r) => r.you), bonus = rankBonusPct(me + 1);
  const ahead = me > 0 ? rows[me - 1] : null, c = g.contested ?? { won: 0, lost: 0 };
  const [open, setOpen] = useState<string | null>(null);
  const eyes = (g.rivals ?? []).filter((r) => r.eye).map((r) => ({ r, p: g.parcels.find((p) => p.id === r.eye!.parcelId) })).filter((x) => x.p && x.p.status === 'available');
  const focusOn = useUI((st) => st.focusOn), set = useUI((st) => st.set);
  return (
    <>
      <div className="rounded-xl border border-line bg-white/60 p-3">
        <div className="flex items-baseline justify-between"><span className="eyebrow">Your standing</span><span className="num text-[12px] text-ink2">{rows.length} firms</span></div>
        <div className="display text-[26px] font-semibold leading-tight">{ORD[me + 1]} by net worth</div>
        <p className="mt-1 text-[13px] text-ink2">{ahead ? `${money(ahead.worth - sc.netWorth)} behind ${ahead.name}.` : 'You lead the league.'} {bonus ? `Holding this place adds ${Math.round(bonus * 100)}% to your career score.` : 'Reach the top three to earn a score bonus: 7% for 3rd, 13% for 2nd, 20% for 1st.'}</p>
      </div>
      <Section title="League table">
        <div className="space-y-1.5">{rows.map((r, i) => (
          <div key={r.id} className={`rounded-xl border p-2.5 ${r.you ? 'border-accent bg-accent/10' : 'border-line bg-white/60'}`}>
            <button type="button" className="w-full text-left" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>
              <div className="flex items-baseline justify-between gap-2"><span className="text-[13.5px] font-semibold"><span className="num mr-1.5 text-ink2">{i + 1}</span><i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ background: r.color }} />{r.name}{r.you ? ' (you)' : ''}</span><span className="num shrink-0 text-[13.5px] font-semibold">{money(r.worth)}</span></div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-black/10"><div className="h-full rounded-full" style={{ width: `${Math.max(2, (r.worth / top) * 100)}%`, background: r.color }} /></div>
              <div className="num mt-1 text-[12px] text-ink2">{r.done} deal{r.done === 1 ? '' : 's'} done · {r.active} under way</div>
            </button>
            {open === r.id && !r.you && (() => {
              const rv = g.rivals!.find((x) => x.id === r.id)!;
              return (
                <div className="mt-2 border-t border-line pt-2 text-[12.5px]">
                  <p className="text-ink2">{r.style}</p>
                  <p className="mt-1"><span className="font-medium">Builds:</span> {rv.focus.map((t) => TYPE_SHORT[t].toLowerCase()).join(', ')}</p>
                  {rv.active.length > 0 && <ul className="mt-1 space-y-0.5">{rv.active.map((d, k) => <li key={k}>· {d.name[0].toUpperCase() + d.name.slice(1)}: {d.stage === 'build' ? 'under construction' : d.stage === 'lease' ? 'leasing up' : 'on the market'}, about ${(d.cost / 1e6).toFixed(1)}M</li>)}</ul>}
                  {r.best && <p className="mt-1 text-ink2">Last sale: {r.best}.</p>}
                  {r.hist.length > 2 && <div className="mt-1"><Spark values={r.hist} /></div>}
                </div>
              );
            })()}
          </div>
        ))}</div>
        <p className="mt-2 text-[12px] text-ink2">Net worth is cash plus each firm's share of what its properties would sell for today. Tap a firm for what it builds and what it has under way.</p>
      </Section>
      <Section title="Head to head">
        <Row label="Sites and tenants won from rivals" value={`${c.won} · ${(c.won * CONTESTED_POINTS).toLocaleString('en-US')} pts`} />
        <Row label="Sites lost while negotiating" value={c.lost} />
        <p className="mt-1 text-[12.5px] text-ink2">You win one by putting a site under contract while a rival is circling it, or by signing a tenant while a rival has competing space nearby. Each is worth {CONTESTED_POINTS} points.</p>
      </Section>
      {courting(g).length > 0 && (
        <Section title={<Term k="courted">Rivals working your contacts</Term>}>
          <div className="space-y-1.5">{courting(g).map(({ n, rival, lost, since }) => (
            <button key={n.id} type="button" onClick={() => set({ panel: 'rolodex' })} className={`w-full rounded-xl border p-2.5 text-left text-[13px] hover:bg-white ${lost ? 'border-bad/50 bg-bad/5' : 'border-line bg-white/60'}`}>
              <span className="font-semibold">{n.name}</span> <span className="text-ink2">· {lost
                ? `${rival?.name ?? 'A rival'} has won ${shortName(n)} over. ${n.role === 'broker' ? 'They see the pocket listings first.' : 'Your rate there is 25 basis points higher.'} Rebuild the relationship to 50 to end it (now ${Math.round(n.rel)}).`
                : `${rival?.name ?? 'A rival'} has been taking ${shortName(n)} to lunch for ${Math.max(1, Math.round((g.day - since) / 30))} month${Math.round((g.day - since) / 30) > 1 ? 's' : ''}. Get in touch within about two months or they are gone.`}</span>
            </button>))}
          </div>
        </Section>
      )}
      <Section title="Sites rivals are circling">
        {eyes.length === 0 && <p className="text-[13px] text-ink2">Nobody is circling a listed site right now.</p>}
        <div className="space-y-1.5">{eyes.map(({ r, p }) => (
          <button key={r.id} type="button" onClick={() => { focusOn(p!.tile.x + p!.tile.w / 2, p!.tile.y + p!.tile.h / 2, 1.1); set({ sel: { kind: 'parcel', id: p!.id }, panel: null }); }} className="w-full rounded-xl border border-line bg-white/60 p-2.5 text-left text-[13px] hover:bg-white">
            <span className="font-semibold">{p!.name.replace(/ \(.*\)/, '')}</span> <span className="text-ink2">· {r.name} wants it for {TYPE_SHORT[r.eye!.type].toLowerCase()} and will likely move within {Math.max(1, r.eye!.until - Math.floor(g.day / 30))} month{r.eye!.until - Math.floor(g.day / 30) > 1 ? 's' : ''}.</span>
          </button>
        ))}</div>
      </Section>
    </>
  );
}

function ScoreCard({ g }: { g: Game }) {
  const s = scoreGame(g), year = Math.floor(g.day / 360) + 1;
  return (
    <div className="rounded-xl border border-line bg-white/65 p-3">
      <div className="flex items-end justify-between">
        <div><div className="eyebrow">Score if you retired today</div><div className="display num text-[32px] font-bold leading-none">{s.total.toLocaleString('en-US')}</div></div>
        <div className="text-right text-[12px] text-ink2">{g.career ? `Year ${Math.min(year, g.career)} of ${g.career}` : 'Open-ended career'}<br />{g.difficulty === 'pro' ? 'Pro' : 'Rookie'} board</div>
      </div>
      <div className="mt-2 space-y-0.5 text-[12.5px]">
        {s.parts.map((p) => <div key={p.key} className="flex justify-between gap-2"><span className="text-ink2">{p.label}</span><span className={`num font-medium ${p.points < 0 ? 'text-bad' : ''}`}>{p.points.toLocaleString('en-US')}</span></div>)}
      </div>
    </div>
  );
}

function Milestones({ g }: { g: Game }) {
  const done = ACHIEVEMENTS.filter((a) => g.achievements.includes(a.id)).length;
  const progress = (id: string): string | null => {
    if (id === 'track-record') return `${Math.min(2, g.trackRecord)} of 2 deals`;
    if (id === 'dry-powder') return `${money(Math.max(0, g.cash))} of $2.0M`;
    if (id === 'landlord') return `${g.deals.filter((d) => d.phase === 'operations').length} of 3 operating`;
    if (id === 'paid-in-full') return `${money(g.stats.lpDistributed)} of $5.0M`;
    return null;
  };
  return (
    <>
      <ScoreCard g={g} />
      <p className="mt-4 text-[13.5px] text-ink2">Your firm starts in industrial. Each milestone below opens a new kind of deal or raises your standing. <span className="num font-semibold text-ink">{done} of {ACHIEVEMENTS.length}</span> reached.</p>
      <div className="mt-3 space-y-2">
        {ACHIEVEMENTS.map((a) => {
          const got = g.achievements.includes(a.id), pr = got ? null : progress(a.id);
          return (
            <div key={a.id} className={`rounded-xl border p-3 ${got ? 'border-good/40 bg-good/10' : 'border-line bg-white/60'}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[14px] font-semibold">{a.title}</span>
                {got ? <Chip tone="good">Reached</Chip> : a.unlock ? <Chip tone="accent">Unlocks</Chip> : <Chip>Open</Chip>}
              </div>
              <div className="mt-0.5 text-[13px]">{a.desc}</div>
              <div className="mt-0.5 text-[12.5px] text-ink2">{a.reward}{pr ? ` · ${pr}` : ''}</div>
            </div>
          );
        })}
      </div>
    </>
  );
}

function Almanac({ g }: { g: Game }) {
  const [q, setQ] = useState('');
  const terms = GLOSSARY.filter((t) => g.almanac.includes(t.key)).filter((t) => (t.term + t.short).toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <label htmlFor="almanac-search" className="sr-only">Search the Almanac</label>
      <input id="almanac-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search terms" className="w-full rounded-lg border border-line bg-white/80 px-3 py-2 outline-none focus:border-accent" />
      <p className="mt-2 text-[12.5px] text-ink2">{g.almanac.length} of {GLOSSARY.length} entries unlocked. New ones appear as you meet each idea in a deal.</p>
      <div className="mt-3 space-y-3">{terms.map((t) => (<article key={t.key} className="border-b border-line pb-3"><h3 className="font-semibold">{t.term}</h3><p className="mt-0.5 text-[13.5px]">{t.short}</p><p className="mt-1 text-[13px] text-ink2">{t.more}</p></article>))}</div>
    </>
  );
}
