// The mayor's desk. Plain DOM, redrawn a few times a second.
import { GRANTS, POLICIES, PROJECTS, shopName, type PolicyDef } from './catalogue.ts';
import { OWN, WHO, type Owners, type Who } from './owners.ts';
import { CONSENT_NEEDED, condWord, COST, dateOf, WALKS, type Note, type Policy, type Sim, type TaxGroup } from './sim.ts';

export type Layer = 'none' | 'owners' | 'taxes';
export type Pick = { land: [number, number] } | { b: number } | { bin: number } | { street: number } | null;
export interface Hooks { speed(n: number): void; hour(h: number | null): void; walk(): void; go(n: Note): void; reset(): void; close(): void; changed(): void; show(key: keyof Policy): void; layer(l: Layer): void; skip(days: number): void; dev(on: boolean): void }
const el = <K extends keyof HTMLElementTagNameMap>(t: K, cls = '', text = ''): HTMLElementTagNameMap[K] => { const e = document.createElement(t); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const eur = (n: number) => (n < 0 ? '−' : '') + '€' + Math.abs(Math.round(n / 1000)).toLocaleString('en') + 'k';
const TABS = ['Budget', 'Services', 'Projects', 'Rules', 'Dev'] as const, DEV = 4;
const TAX: Record<TaxGroup, string> = { old: 'Homes in old blocks', new: 'Homes in new blocks', houses: 'Private houses', shops: 'Shops and services', industry: 'Workshops and garages', vacant: 'Vacancy tax' };
/** Colours of the tax map, by yearly tax of a building. */
export const TAX_STEPS: [number, string, string][] = [[100, '#b9b4a6', 'nothing'], [1500, '#f0dfa0', 'under €1.5k'], [5000, '#b9cf7c', '€1.5k–5k'], [15000, '#5fa86a', '€5k–15k'], [Infinity, '#14614f', 'over €15k']];
const KIND: Record<string, string> = { panel: 'Panel block', brick: 'Older brick block', newb: 'New apartment block', house: 'House', garage: 'Garages', retail: 'Shops', public: 'Public building', industrial: 'Industrial building', church: 'Church', site: 'Construction site' };

export class UI {
  private hooks: Hooks; private sim: Sim; private top: Record<string, HTMLElement> = {}; private pol: { d: PolicyDef; seg: HTMLButtonElement[]; cost: HTMLElement; text: HTMLElement; label: HTMLElement; bar: HTMLElement; from: HTMLElement; pace: HTMLElement; peek: number | null }[] = []; private speed = 2; private info: HTMLElement; private notes: HTMLElement; private hint: HTMLElement; private slider: HTMLInputElement; private speeds: HTMLButtonElement[] = [];
  private pages: HTMLElement[] = []; private tabs: HTMLButtonElement[] = []; private tab = 0; private money!: HTMLElement; private moneyKey = ''; private dev = false; private devBox!: HTMLInputElement; private layer: Layer = 'none'; private layers: HTMLButtonElement[] = []; private key!: HTMLElement; private owners: Owners; private proj: { label: HTMLElement; bar: HTMLElement; acts: HTMLButtonElement[]; show: HTMLButtonElement }[] = []; private msg!: HTMLElement;
  private noteKey = ''; private infoKey = ''; pick: Pick = null; private err = '';
  constructor(root: HTMLElement, sim: Sim, owners: Owners, hooks: Hooks, dev = false) {
    this.sim = sim; this.owners = owners; this.hooks = hooks;
    const t = el('div', 'card top'); t.append(el('span', 'name', 'Banishora'));
    for (const [k, label] of [['date', ''], ['money', 'Free to spend'], ['mood', 'Approval']]) { const s = el('span', 'stat num'); if (label) s.append(el('span', '', label)); s.append((this.top[k] = el('b'))); t.append(s); }
    t.append(el('span', 'grow')); const ly = el('div', 'speed layer'); ly.setAttribute('role', 'group'); ly.setAttribute('aria-label', 'Map colours');
    for (const [k, s, tip] of [['none', 'City', 'The city as it looks'], ['owners', 'Owners', 'Colour land and buildings by who owns them'], ['taxes', 'Taxes', 'Colour buildings by the tax they pay']] as const) { const b = el('button', '', s); b.title = tip; b.onclick = () => this.setLayer(k); this.layers.push(b); ly.append(b); } t.append(ly); this.key = el('div', 'card key');
    const l = el('label', '', 'Time of day'); this.slider = el('input'); Object.assign(this.slider, { type: 'range', min: '0', max: '24', step: '0.1' }); this.slider.title = 'Drag to set and hold the hour, double-click to let it run'; this.slider.oninput = () => hooks.hour(+this.slider.value); this.slider.ondblclick = () => hooks.hour(null); l.append(this.slider); t.append(l);
    const sp = el('div', 'speed'); [['❚❚', 'Pause everything (Space)'], ['Just live', 'City life goes on, but the calendar stands still: nothing is built, decays or changes (1)'], ['1×', 'Calendar runs (2)'], ['4×', 'Faster (3)'], ['15×', 'Fastest (4)']].forEach(([s, tip], i) => { const b = el('button', i === 1 ? 'live' : '', s); b.title = tip; b.setAttribute('aria-label', i > 1 ? `Calendar speed ${s}` : i ? s : 'Pause'); b.onclick = () => hooks.speed(i); this.speeds.push(b); sp.append(b); }); t.append(sp);
    this.top.walk = el('button', 'primary', 'Walk (Tab)'); this.top.walk.onclick = () => hooks.walk(); t.append(this.top.walk);
    const p = el('div', 'card policy'), nav = el('div', 'tabs'); nav.setAttribute('role', 'tablist'); p.append(nav); this.msg = el('p', 'err'); this.msg.hidden = true; p.append(this.msg);
    TABS.forEach((name, i) => { const b = el('button', '', name), page = el('div', 'page'); b.setAttribute('role', 'tab'); b.onclick = () => { this.open(i); this.refresh(); }; nav.append(b); p.append(page); this.tabs.push(b); this.pages.push(page); });
    this.top.money.parentElement!.onclick = () => { this.open(0); this.refresh(); }; this.money = el('div'); this.pages[0].append(this.money);
    const status = () => { const st = el('div', 'status'), row = el('div'), label = el('span', 'num'), track = el('span', 'track'), bar = el('i'), show = el('button', 'show', 'Show me'); track.append(bar); row.append(label, show); st.append(row, track); return { st, label, track, bar, show }; };
    this.pages[1].append(el('p', 'lead', 'Work the city does itself, every day. Too little and people are unhappy, too much and the budget suffers.')); this.pages[3].append(el('p', 'lead', 'You cannot order private owners what to build or sell. Rules push them, but each owner decides, so change comes slowly.'));
    for (const d of POLICIES) {
      const s = el('section'), h = el('h3', '', d.title), cost = el('em', 'num'), seg = el('div', 'seg'), text = el('p'), { st, label, track, bar, show } = status(), from = el('u'), pace = el('p', 'pace');
      h.append(cost); const u = { d, seg: [] as HTMLButtonElement[], cost, text, label, bar, from, pace, peek: null as number | null };
      d.opts.forEach((o, i) => { const b = el('button', '', o); b.onclick = () => { this.say(sim.setPolicy(d.key, i)); u.peek = null; hooks.changed(); }; b.onpointerenter = b.onfocus = () => { u.peek = i; this.refresh(); }; b.onpointerleave = b.onblur = () => { u.peek = null; this.refresh(); }; seg.append(b); u.seg.push(b); });
      from.title = 'Where it was when you last changed this'; show.onclick = () => hooks.show(d.key); track.append(from); st.append(pace); s.append(h, this.chip(d.on), seg, text, st); this.pages[d.group === 'service' ? 1 : 3].append(s); this.pol.push(u);
    }
    this.pages[2].append(el('p', 'lead', 'Paid in full from this year\'s budget when work starts. You can also click any street, block or container site on the map.'));
    for (const d of PROJECTS) {
      const s = el('section'), acts = el('div', 'pair'), { st, label, bar, show } = status(), btn = d.sizes.map((n) => { const b = el('button', 'primary num'); b.onclick = () => { this.say(sim.launch(d.id, n)); hooks.changed(); }; acts.append(b); return b; });
      show.textContent = 'Show the worst'; show.onclick = () => { const i = d.targets(sim, 1)[0]; if (i !== undefined) hooks.go({ ...d.at(i) } as Note); }; s.append(el('h3', '', d.title), this.chip(d.on), el('p', '', d.text), st, acts); this.pages[2].append(s); this.proj.push({ label, bar, acts: btn, show });
    }
    const r = el('button', 'reset', 'Start over'); r.onclick = () => { if (confirm('Start over? Your current district will be lost.')) hooks.reset(); }; const foot = el('div', 'foot'), sw = el('label', 'switch', 'Dev mode'); this.devBox = el('input'); this.devBox.type = 'checkbox'; this.devBox.setAttribute('role', 'switch'); this.devBox.onchange = () => { this.setDev(this.devBox.checked); hooks.dev(this.dev); if (this.dev) this.open(DEV); this.refresh(); }; sw.prepend(this.devBox); foot.append(r, sw); p.append(foot); this.open(0);
    const tool = (title: string, text: string, ...bs: [string, () => void][]) => { const s = el('section'), acts = el('div', 'pair'); for (const [t, f] of bs) { const b = el('button', 'primary', t); b.onclick = () => { f(); hooks.changed(); }; acts.append(b); } s.append(el('h3', '', title), el('p', '', text), acts); this.pages[DEV].append(s); };
    this.pages[DEV].append(el('p', 'lead', 'For testing. Click a block, house, street or container site to skip its current stage from its card.'));
    tool('Skip time', 'Every day in between is played out, so things decay, taxes change and approvals run as usual.', ['1 month', () => hooks.skip(30)], ['To 1 January', () => hooks.skip(sim.daysLeft() + 1)]);
    tool('Works', 'Finishes all streets, container sites, renovations and buildings already under way.', ['Finish all works', () => { const n = sim.finishWorks(); hooks.skip(0); this.say(n ? null : 'Nothing is under way.'); }]);
    tool('Money', 'Added to this year as funding.', ['Add €1,000k', () => sim.testMoney(1e6)]);
    this.info = el('div', 'card info'); this.info.hidden = true; this.notes = el('div', 'notes'); this.hint = el('div', 'hint');
    const o = el('div', 'osm'); o.innerHTML = 'Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>';
    root.append(t, p, this.info, this.notes, this.hint, el('div', 'cross'), o, this.key); this.setLayer('none'); this.setDev(dev);
  }
  private chip(who: Who | 'any', text = '') { const c = el('span', 'own ' + who, text || { city: 'City property', private: 'Private property', state: 'State property', any: 'City and private property' }[who]); return c; }
  private setLayer(l: Layer) {
    this.layer = l; this.layers.forEach((b, i) => { const on = ['none', 'owners', 'taxes'][i] === l; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); this.hooks.layer(l); this.moneyKey = ''; this.key.hidden = l === 'none';
    const item = (c: string, t: string) => { const q = el('span', '', t), i = el('i'); i.style.background = c; q.prepend(i); return q; };
    this.key.replaceChildren(...(l === 'owners' ? WHO.map((w) => item(OWN[w].color, `${OWN[w].name}, ${Math.round(this.owners.share[w] * 100)}% of land`)) : TAX_STEPS.map(([, c, t]) => item(c, t)))); if (l === 'taxes') this.key.prepend(el('b', '', 'Tax a year'));
  }
  private setDev(on: boolean) { this.dev = this.devBox.checked = on; this.tabs[DEV].hidden = !on; if (!on && this.tab === DEV) this.open(0); }
  private open(i: number) { this.tab = i; this.say(null); this.pages.forEach((p, k) => (p.hidden = k !== i)); this.tabs.forEach((b, k) => { b.classList.toggle('on', k === i); b.setAttribute('aria-selected', String(k === i)); }); this.moneyKey = ''; }
  private say(e: string | null) { this.msg.textContent = e ?? ''; this.msg.hidden = !e; }
  /** The whole year on one page: what came in, what is promised, what is left, and what next year looks like. */
  private drawMoney() {
    const s = this.sim, S = s.s, b = S.budget, total = s.total(), up = b.upkeep + s.reserved(), free = s.free(), next = s.forecast(), wait = s.waiting(), tax = s.taxes();
    const key = JSON.stringify([b.year, s.daysLeft(), Math.round(total), Math.round(up / 500), b.projects, S.policy, S.grants, S.taken, wait, Math.round(next.tax / 500), this.layer]); if (key === this.moneyKey) return; this.moneyKey = key;
    const row = (t: string, v: number, cls = '', sign = '') => { const d = el('div', 'row ' + cls); d.append(el('span', '', t), el('b', 'num', sign + eur(v))); return d; }, sec = (t: string, ...c: HTMLElement[]) => { const q = el('section'); q.append(el('h3', '', t), ...c); return q; };
    const bar = el('div', 'split'); for (const [c, v, t] of [['up', up, 'Services'], ['pr', b.projects, 'Projects'], ['fr', free, 'Free']] as const) { const i = el('i', c); i.style.width = Math.max(0, v / total) * 100 + '%'; i.title = `${t}: ${eur(v)}`; bar.append(i); }
    const whole = b.year !== dateOf(0).getUTCFullYear(), taxAct = el('button', 'show', this.layer === 'taxes' ? 'Hide the tax map' : 'Show taxes on the map'); taxAct.onclick = () => { this.setLayer(this.layer === 'taxes' ? 'none' : 'taxes'); this.refresh(); };
    const groups = (Object.keys(TAX) as TaxGroup[]).filter((k) => tax[k] > 500).map((k) => row(TAX[k], tax[k])), diff = next.tax - b.tax;
    const paid = b.paid.slice(0, 5).map((q) => row(q.text, q.cost, 'small'));
    const funds = GRANTS.map((g) => { const d = el('div', 'fund'), run = S.grants.find((q) => q.id === g.id), ok = s.grantFree(g.id), a = el('button', 'primary', run ? `${run.left} more payment${run.left > 1 ? 's' : ''}` : ok ? 'Take' : 'Received'); a.disabled = !ok; a.setAttribute('aria-label', `${a.textContent}: ${g.title}`); a.onclick = () => { this.say(s.takeGrant(g.id)); this.hooks.changed(); }; const t = el('div'); t.append(el('b', '', g.title), el('span', 'num', g.years > 1 ? `${eur(g.amount)} a year for ${g.years} years` : `${eur(g.amount)} once`), el('small', '', g.text)); d.append(t, a); return d; });
    this.money.replaceChildren(
      sec(`Budget ${b.year}`, bar, row('Tax', b.tax, '', '+'), row('Funding', b.grants, '', '+'), row('Services, whole year', up, 'k-up', '−'), row('Projects', b.projects, 'k-pr', '−'), row('Free to spend', free, 'sum k-fr'), ...(wait.n ? [row(`Waiting to start: ${wait.n} renovation${wait.n > 1 ? 's' : ''}`, wait.cost, 'small')] : []), el('p', '', `Services are set aside until the end of the year. Free money not spent in ${s.daysLeft()} days is lost.${whole ? '' : ' The first year is short, so its tax is too.'}`)),
      ...(paid.length ? [sec('Paid for this year', ...paid)] : []),
      sec('Tax, at today\'s level', ...groups, row('A full year', next.tax, 'sum'), el('p', '', 'Better kept places attract people who earn more, and shops follow them. Each year\'s tax is set on 1 January.'), taxAct),
      sec(`Next year, if nothing changes`, row('Tax', next.tax, '', '+'), row('Funding', next.grants, '', '+'), row('Services', next.upkeep, '', '−'), row('Free to spend', next.free, 'sum'), ...(whole ? [el('p', '', Math.abs(diff) < 1000 ? 'Tax is about the same as this year.' : `Tax ${diff > 0 ? 'grows' : 'falls'} by ${eur(Math.abs(diff))}.`)] : [])),
      sec('Funding from outside', ...funds), ...(S.past.length ? [sec('Past years', ...S.past.slice(0, 6).map((y) => { const d = row(String(y.year), y.tax + y.grants, 'past'); d.children[0].append(el('small', 'num', ` ${eur(y.projects)} in projects, ${eur(y.lost)} lost`)); return d; }))] : []));
  }
  setHint(big: string, small: string) { const k = big + small; if (this.hint.dataset.k === k) return; this.hint.dataset.k = k; this.hint.replaceChildren(el('b', '', big), el('span', '', small)); }
  select(p: Pick) { this.pick = p; this.err = ''; this.infoKey = ''; this.refresh(); }
  /** Runs the first available button of the open card; lets you act without leaving street level. */
  act() { this.info.querySelector<HTMLButtonElement>('.acts button:not(:disabled)')?.click(); }
  update(speed: number, hour: number, walking: boolean) {
    this.speed = speed;
    this.top.date.textContent = this.sim.date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    this.speeds.forEach((b, i) => b.classList.toggle('on', i === speed)); if (document.activeElement !== this.slider) this.slider.value = String(hour);
    this.top.walk.textContent = walking ? 'Leave street (Tab)' : 'Walk (Tab)'; this.refresh();
  }
  private refresh() {
    const s = this.sim, S = s.s; this.top.money.textContent = `${eur(s.free())} of ${eur(s.total())}`; if (this.tab === 0) this.drawMoney(); this.top.mood.textContent = Math.round(S.approval * 100) + '%';
    const m = s.moodParts(), pc = (v: number) => Math.round(v * 100) + '%'; this.top.mood.parentElement!.title = `Cleanliness ${pc(m.clean)}\nStreets ${pc(m.streets)}\nGreenery ${pc(m.greens)}\nHomes ${pc(m.homes)}\nUnpopular rules ${pc(m.rules)}\nDisruption from works ${pc(m.works)}`;
    if (this.tab === 2) PROJECTS.forEach((d, i) => { const u = this.proj[i], [label, now, good] = d.meter(s); u.label.textContent = `${label}: ${pc(now)}`; u.bar.style.width = now * 100 + '%'; u.bar.className = good ? '' : 'bad'; d.sizes.forEach((n, k) => { const { ids, cost } = s.plan(d, n), b = u.acts[k], c = ids.length; b.textContent = c ? `${c} ${d.unit[c > 1 ? 1 : 0]}, ${d.later ? 'up to ' : ''}${eur(cost)}` : 'Nothing to do'; b.disabled = !c || (!d.later && !s.can(cost)); }); });
    this.pol.forEach((u) => {
      const d = u.d; if ((d.group === 'service' ? 1 : 3) !== this.tab) return; const v = S.policy[d.key], see = u.peek ?? v, st = s.status(d.key); u.seg.forEach((b, k) => { b.classList.toggle('on', k === v); b.setAttribute('aria-pressed', String(k === v)); b.disabled = !s.affords(d.key, k); });
      u.cost.textContent = d.cost[see] ? eur(d.cost[see]) + ' a year' : ''; u.text.textContent = (see !== v ? 'If you pick this: ' : '') + d.text(see, s) + (s.affords(d.key, see) ? '' : ' This year\'s budget cannot carry it.'); u.text.classList.toggle('peek', see !== v);
      u.label.textContent = `${st.label}: ${st.text}`; u.bar.style.width = st.now * 100 + '%'; u.bar.className = st.good ? '' : 'bad'; u.from.style.left = st.from * 100 + '%'; u.from.hidden = !S.since[d.key]; u.pace.textContent = this.speed < 2 ? 'The calendar is stopped, so this stays exactly as it is.' : st.pace;
    });
    const nk = S.notes.slice(0, 4).map((n) => n.day + n.text).join(); if (nk !== this.noteKey) { this.noteKey = nk; this.notes.replaceChildren(...S.notes.slice(0, 4).map((n) => { const b = el('button', n.good === undefined ? '' : n.good ? 'good' : 'bad'); b.append(el('small', 'num', dateOf(n.day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })), n.text); b.onclick = () => this.hooks.go(n); return b; })); }
    this.drawInfo();
  }
  private meter(label: string, v: number, text: string, mark?: number, invert = false) { const d = el('div', 'meter'), r = el('div'), t = el('span', 'track'), q = invert ? 1 - v * 1.4 : v, i = el('i', q < 0.35 ? 'bad' : q < 0.6 ? 'mid' : ''); r.append(el('span', '', label), el('span', 'num', text)); i.style.width = Math.min(100, v * 100) + '%'; t.append(i); if (mark) { const u = el('u'); u.style.left = mark * 100 + '%'; t.append(u); } d.append(r, t); return d; }
  private ownerOf(i: number): string {
    const s = this.sim, b = s.s.b[i], n = s.homes[i]; if (s.defs[i].own) return s.defs[i].own!.n; if (b.build < 1 || b.kind === 'site') return 'A developer';
    if (b.derelict) return 'Heirs who cannot agree'; if (b.kind === 'house') return 'A family'; if (n) return `${n} flat owners, who vote together`; return { garage: 'Garage owners', church: 'The Church', retail: 'Shop owners' }[b.kind as string] ?? 'A company';
  }
  private ownerBox(who: Who, owner: string) { const d = el('div', 'owner'); d.append(this.chip(who, OWN[who].name), el('b', '', owner), el('small', '', OWN[who].text)); return d; }
  private drawInfo() {
    const p = this.pick; this.info.hidden = !p; if (!p) return; const s = this.sim, S = s.s, body: HTMLElement[] = [], acts: [string, () => string | null, boolean][] = []; let who: Who = 'city', owner = '', title = '', kind = '', say = '', why: { text: string; v: number }[] = [];
    if ('street' in p) {
      owner = 'Sofia city'; const i = p.street, q = S.streets[i], road = s.map.roads[i]; title = s.streetName(i); kind = `${Math.round(s.len[i])} m` + (road ? `, ${s.roadKind(i).toLowerCase()}` : ''); if (road) body.push(this.meter(`Carriageway: ${condWord(q.c)}`, q.c, Math.round(q.c * 100) + '%')); if (!road || road.c > 1) body.push(this.meter(`${WALKS[q.m]}: ${condWord(q.w)}`, q.w, Math.round(q.w * 100) + '%'));
      if (q.t > 0) say = `Being resurfaced, ${q.t} days left.`; else { say = 'New asphalt and paving, after a month of works.'; acts.push([`Resurface, ${eur(s.resurfaceCost(i))}`, () => s.resurface(i), s.can(s.resurfaceCost(i))]); }
    } else if ('land' in p) {
      const l = this.owners.at(...p.land)!; who = l.who; title = l.use; owner = l.owner; if (l.b !== undefined) { title = `Plot of ${s.name(l.b)}`; owner = this.ownerOf(l.b); }
      kind = 'Land';
    } else if ('b' in p) {
      who = s.who(p.b); owner = this.ownerOf(p.b);
      const b = S.b[p.b], d = s.defs[p.b]; title = s.name(p.b); kind = KIND[b.kind] + (d.series && b.kind === 'panel' ? `, series ${d.series}` : '') + `, ${b.lv} floor${b.lv > 1 ? 's' : ''}` + (s.homes[p.b] ? `, ${s.homes[p.b]} home${s.homes[p.b] > 1 ? 's' : ''}` : '');
      if (b.build < 0) say = 'The old house is gone. The developer is preparing the plot.';
      else if (b.build < 1) body.push(this.meter('Construction', b.build, Math.round(b.build * 100) + '%'));
      else {
        body.push(this.meter('Condition', b.cond, Math.round(b.cond * 100) + '%')); if (b.tags > 0.03 || b.buff > 0.03) body.push(this.meter(b.tags > 0.03 ? 'Walls under graffiti' : 'Walls painted over in patches', Math.max(b.tags, b.tags > 0.03 ? 0 : b.buff), Math.round((b.tags > 0.03 ? b.tags : b.buff) * 100) + '%', undefined, true));
        if (b.kind === 'panel' || b.kind === 'brick') {
          body.push(this.meter('Improvised balconies and insulation', b.chaos, Math.round(b.chaos * 100) + '%', undefined, true));
          if (b.works === 'none' || b.works === 'consent') { body.push(this.meter(b.works === 'none' ? 'Would sign today' : 'Signed so far', b.consent, `${Math.round(b.consent * 100)}% of ${Math.round(CONSENT_NEEDED * 100)}% needed`, CONSENT_NEEDED)); why = s.reasons(p.b); }
          const goal = s.consentGoal(p.b), later = Math.min(0.98, goal + (b.works === 'consent' ? 0.24 - Math.min(0.24, (b.t / 240) * 0.24) : 0.24));
          say = { none: `Nobody has asked them yet. Making the offer starts meetings that win people over for about 8 months${later >= CONSENT_NEEDED ? ', which should be enough here' : ', but that alone will not be enough here. Paying their share, or renovating a block nearby first, would help'}. Works cost the city ${eur(s.renoCost(p.b))} and take ${Math.round(s.worksDays(p.b) / 30)} months.`, consent: later >= CONSENT_NEEDED ? 'The offer is out and support is growing. Works start once enough people sign.' : 'The offer is out, but it will stall below the line. See what holds people back.', tender: b.t < 45 ? 'Residents agreed. The city is choosing a contractor.' : `Waiting for ${eur(s.renoCost(p.b))} of free money in the budget.`, works: `Under scaffolding, ${Math.round((b.t / s.worksDays(p.b)) * 100)}% done.`, done: 'Renovated: insulated, repainted, one style of balcony.' }[b.works];
          if ((b.works === 'none' || b.works === 'consent') && !b.full) { const c = s.renoCost(p.b); acts.push([`Pay residents' share too, ${eur(c * 1.6)} in total`, () => { if (b.works === 'none') s.offerRenovation(p.b); return s.payInFull(p.b); }, true]); }
          if (b.works === 'none') acts.unshift(['Offer renovation to residents', () => s.offerRenovation(p.b), true]);
        } else if (b.derelict) say = b.clean ? 'Abandoned, but cleaned and boarded up by the city.' : 'Abandoned. The heirs cannot agree what to do with it.';
        const t = s.taxOf(p.b); if (s.homes[p.b] && !b.derelict) body.push(this.meter(`Residents' income: ${b.rich < 0.22 ? 'low' : b.rich < 0.4 ? 'modest' : b.rich < 0.58 ? 'comfortable' : 'high'}`, b.rich, ''));
        if (t.total >= 1) { const d = el('div', 'tax'), row = (n: string, v: number) => { const q = el('div', 'row'); q.append(el('span', '', n), el('b', 'num', '€' + (Math.round(v / 10) * 10).toLocaleString('en'))); d.append(q); }; if (t.homes) row('Homes', t.homes); b.shops?.forEach((q, k) => row(shopName(q), t.shops[k])); if (t.other) row(b.derelict ? 'Vacancy tax' : 'Business premises', t.other); row('Tax a year', t.total); body.push(d); }
        if (b.tags > 0.08 || b.buff > 0.08) acts.push([`Clean the walls, ${eur(s.cleanCost(p.b))}`, () => s.cleanWalls(p.b), s.can(s.cleanCost(p.b))]);
      }
    } else {
      owner = 'Sofia city'; const b = S.bins[p.bin], d = s.binDefs[p.bin]; title = d.street || 'Garbage containers'; kind = `${b.n} ${{ street: 'open containers at the kerb', screened: 'containers behind a screen', underground: 'underground containers' }[b.mode]}, ${b.load} homes`;
      body.push(this.meter('Full', Math.min(1, b.fill), Math.round(b.fill * 100) + '%', undefined, true)); if (b.fill > 1) say = 'Overflowing. Bags are spreading along the street.';
      if (b.works > 0) say = `${b.next === 'underground' ? 'The pavement is dug up' : 'A crew is building the screen'}, ${b.works} days left.`;
      else { if (b.mode === 'street') acts.push([`Hide behind a screen, ${eur(COST.screened)}`, () => s.upgradeBin(p.bin, 'screened'), s.can(COST.screened)]); if (b.mode !== 'underground') acts.push([`Move underground, ${eur(COST.underground)}`, () => s.upgradeBin(p.bin, 'underground'), s.can(COST.underground)]); }
    }
    const skips = this.dev ? s.skips(p) : [], key = JSON.stringify([skips.map((q) => q[0]), p, title, kind, owner, say, this.err, acts.map((a) => [a[0], a[2]]), why.map((w) => w.text + Math.round(w.v * 100)), body.map((b) => b.textContent)]); if (key === this.infoKey) return; this.infoKey = key;
    const h = el('h3', '', title), x = el('button', 'close', '×'); x.setAttribute('aria-label', 'Close'); x.onclick = () => this.hooks.close(); h.append(x); this.info.replaceChildren(h, el('div', 'kind', kind), this.ownerBox(who, owner), ...body); if (why.length) { const t = el('div', 'why'); t.append(el('h4', '', 'What residents say')); for (const w of why) { const v = Math.round(w.v * 100); if (!v) continue; const d = el('div', v > 0 ? 'pro' : 'con'); d.append(el('span', '', w.text), el('b', 'num', (v > 0 ? '+' : '−') + Math.abs(v))); t.append(d); } this.info.append(t); } if (say) this.info.append(el('p', 'say', say));
    if (acts.length) { const a = el('div', 'acts'); acts.forEach(([t, fn, ok]) => { const b = el('button', 'primary', t); b.disabled = !ok; b.onclick = () => { this.err = fn() ?? ''; this.hooks.changed(); }; a.append(b); }); this.info.append(a); } if (skips.length) { const a = el('div', 'dev'); a.append(el('b', '', 'Dev mode')); for (const [t, f] of skips) { const b = el('button', '', t); b.onclick = () => { this.err = f() ?? ''; this.hooks.changed(); }; a.append(b); } this.info.append(a); } if (this.err) this.info.append(el('p', 'err', this.err));
  }
}
