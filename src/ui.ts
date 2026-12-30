// The mayor's desk. Plain DOM, redrawn a few times a second.
import { CONSENT_NEEDED, condWord, COST, dateOf, SITES_PER_TRUCK, WALKS, type Note, type Policy, type Sim } from './sim.ts';

export type Pick = { b: number } | { bin: number } | { street: number } | null;
export interface Hooks { speed(n: number): void; hour(h: number | null): void; walk(): void; go(n: Note): void; reset(): void; close(): void; changed(): void; show(key: keyof Policy): void }
const el = <K extends keyof HTMLElementTagNameMap>(t: K, cls = '', text = ''): HTMLElementTagNameMap[K] => { const e = document.createElement(t); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const eur = (n: number) => (n < 0 ? '−' : '') + '€' + Math.abs(Math.round(n / 1000)).toLocaleString('en') + 'k';
const POL: { key: keyof Policy; title: string; opts: string[]; cost?: (v: number) => number; text: (v: number, s: Sim) => string }[] = [
  { key: 'trucks', title: 'Garbage trucks', opts: ['0', '1', '2', '3', '4', '5', '6'], cost: (v) => v * COST.truck, text: (v, s) => `Empties ${v * SITES_PER_TRUCK} of ${s.binDefs.length} container sites a day.` },
  { key: 'roads', title: 'Streets and pavements', opts: ['None', 'Patching', 'Repairs', 'Full'], cost: (v) => COST.roads[v], text: (v) => ['Every street slowly wears out.', 'Crews patch the very worst holes. Nothing is properly rebuilt.', 'Digs up the worst streets, about 4 at a time. A month of works, then new asphalt and paving.', 'Same, but about 11 streets at a time, footpaths too. Expect cones everywhere.'][v] },
  { key: 'greens', title: 'Yards and greenery', opts: ['None', 'Basic', 'Good', 'Lush'], cost: (v) => COST.greens[v], text: (v) => ['Yards turn to bare dirt.', 'Mowed now and then.', 'Grass comes back between the blocks.', 'Proper green yards.'][v] },
  { key: 'graffiti', title: 'Graffiti', opts: ['Leave it', 'Paint over', 'Clean properly'], cost: (v) => COST.graffiti[v], text: (v) => ['Every free wall fills up sooner or later.', 'Crews roll grey over the worst walls, three buildings a day. The patches never quite match.', 'Five buildings a day are cleaned and repainted properly. New tags still appear, but they do not last.'][v] },
  { key: 'reno', title: 'Block renovation programme', opts: ['Off', 'Small', 'Medium', 'Large'], text: (v, s) => { const n = (w: string) => s.s.b.filter((b) => b.works === w).length; return (v ? 'Invites the worst blocks each month. Residents still have to agree.' : 'No automatic invitations. You can still click a block and offer it.') + ` ${n('consent')} deciding, ${n('tender')} waiting to start, ${n('works')} in scaffolding.`; } },
  { key: 'balcony', title: 'Balcony rules', opts: ['Anything goes', 'No new ones', 'Restore'], text: (v) => ['People enclose and insulate as they please, so it slowly spreads.', 'New ones are banned. Old ones go when flats change hands, a few each month. Costs a little approval.', 'Owners must return the façade to the original, one flat at a time over about two years. Costs approval and makes people less keen on renovation.'][v] },
  { key: 'vacant', title: 'Abandoned houses', opts: ['Ignore', 'Vacancy tax', 'Tax + clean-up'], text: (v) => ['Heirs argue, roofs fall in.', 'Owners are pushed to restore the house or sell it. Sold plots become new blocks.', 'The same tax, and the city clears the plots and boards them up (€3.5k each).'][v] },
];
const KIND: Record<string, string> = { panel: 'Panel block', brick: 'Older brick block', newb: 'New apartment block', house: 'House', garage: 'Garages', retail: 'Shops', public: 'Public building', industrial: 'Industrial building', church: 'Church', site: 'Construction site' };

export class UI {
  private hooks: Hooks; private sim: Sim; private top: Record<string, HTMLElement> = {}; private pol: { seg: HTMLButtonElement[]; cost: HTMLElement; text: HTMLElement; label: HTMLElement; bar: HTMLElement; from: HTMLElement; pace: HTMLElement; peek: number | null }[] = []; private speed = 2; private info: HTMLElement; private notes: HTMLElement; private hint: HTMLElement; private slider: HTMLInputElement; private speeds: HTMLButtonElement[] = [];
  private noteKey = ''; private infoKey = ''; pick: Pick = null; private err = '';
  constructor(root: HTMLElement, sim: Sim, hooks: Hooks) {
    this.sim = sim; this.hooks = hooks;
    const t = el('div', 'card top'); t.append(el('span', 'name', 'Banishora'));
    for (const [k, label] of [['date', ''], ['money', 'Budget'], ['flow', 'Monthly'], ['mood', 'Approval']]) { const s = el('span', 'stat num'); if (label) s.append(el('span', '', label)); s.append((this.top[k] = el('b'))); t.append(s); }
    t.append(el('span', 'grow'));
    const l = el('label', '', 'Time of day'); this.slider = el('input'); Object.assign(this.slider, { type: 'range', min: '0', max: '24', step: '0.1' }); this.slider.title = 'Drag to set and hold the hour, double-click to let it run'; this.slider.oninput = () => hooks.hour(+this.slider.value); this.slider.ondblclick = () => hooks.hour(null); l.append(this.slider); t.append(l);
    const sp = el('div', 'speed'); [['❚❚', 'Pause everything (Space)'], ['Just live', 'City life goes on, but the calendar stands still: nothing is built, decays or changes (1)'], ['1×', 'Calendar runs (2)'], ['4×', 'Faster (3)'], ['15×', 'Fastest (4)']].forEach(([s, tip], i) => { const b = el('button', i === 1 ? 'live' : '', s); b.title = tip; b.setAttribute('aria-label', i > 1 ? `Calendar speed ${s}` : i ? s : 'Pause'); b.onclick = () => hooks.speed(i); this.speeds.push(b); sp.append(b); }); t.append(sp);
    this.top.walk = el('button', 'primary', 'Walk (Tab)'); this.top.walk.onclick = () => hooks.walk(); t.append(this.top.walk);
    const p = el('div', 'card policy');
    for (const d of POL) {
      const s = el('section'), h = el('h3', '', d.title), cost = el('em', 'num'), seg = el('div', 'seg'), text = el('p'), st = el('div', 'status'), row = el('div'), label = el('span', 'num'), track = el('span', 'track'), bar = el('i'), from = el('u'), pace = el('p', 'pace'), show = el('button', 'show', 'Show me');
      h.append(cost); const u = { seg: [] as HTMLButtonElement[], cost, text, label, bar, from, pace, peek: null as number | null };
      d.opts.forEach((o, i) => { const b = el('button', '', o); b.onclick = () => { sim.setPolicy(d.key, i); u.peek = null; hooks.changed(); }; b.onpointerenter = b.onfocus = () => { u.peek = i; this.refresh(); }; b.onpointerleave = b.onblur = () => { u.peek = null; this.refresh(); }; seg.append(b); u.seg.push(b); });
      from.title = 'Where it was when you last changed this'; show.onclick = () => hooks.show(d.key); track.append(bar, from); row.append(label, show); st.append(row, track, pace); s.append(h, seg, text, st); p.append(s); this.pol.push(u);
    }
    const r = el('button', 'reset', 'Start over'); r.onclick = () => { if (confirm('Start over? Your current district will be lost.')) hooks.reset(); }; p.append(r);
    this.info = el('div', 'card info'); this.info.hidden = true; this.notes = el('div', 'notes'); this.hint = el('div', 'hint');
    const o = el('div', 'osm'); o.innerHTML = 'Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>';
    root.append(t, p, this.info, this.notes, this.hint, el('div', 'cross'), o);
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
    const s = this.sim, S = s.s; this.top.money.textContent = eur(S.money); const f = s.monthlyIncome() - s.monthlyCosts(); this.top.flow.textContent = (f > 0 ? '+' : '') + eur(f); this.top.mood.textContent = Math.round(S.approval * 100) + '%';
    const m = s.moodParts(), pc = (v: number) => Math.round(v * 100) + '%'; this.top.mood.parentElement!.title = `Cleanliness ${pc(m.clean)}\nStreets ${pc(m.streets)}\nGreenery ${pc(m.greens)}\nHomes ${pc(m.homes)}\nUnpopular rules ${pc(m.rules)}\nDisruption from works ${pc(m.works)}`;
    POL.forEach((d, i) => {
      const v = S.policy[d.key], u = this.pol[i], see = u.peek ?? v, st = s.status(d.key); u.seg.forEach((b, k) => { b.classList.toggle('on', k === v); b.setAttribute('aria-pressed', String(k === v)); });
      u.cost.textContent = d.cost ? eur(d.cost(see)) + '/mo' : ''; u.text.textContent = (see !== v ? 'If you pick this: ' : '') + d.text(see, s); u.text.classList.toggle('peek', see !== v);
      u.label.textContent = `${st.label}: ${st.text}`; u.bar.style.width = st.now * 100 + '%'; u.bar.className = st.good ? '' : 'bad'; u.from.style.left = st.from * 100 + '%'; u.from.hidden = !S.since[d.key]; u.pace.textContent = this.speed < 2 ? 'The calendar is stopped, so this stays exactly as it is.' : st.pace;
    });
    const nk = S.notes.slice(0, 4).map((n) => n.day + n.text).join(); if (nk !== this.noteKey) { this.noteKey = nk; this.notes.replaceChildren(...S.notes.slice(0, 4).map((n) => { const b = el('button', n.good === undefined ? '' : n.good ? 'good' : 'bad'); b.append(el('small', 'num', dateOf(n.day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })), n.text); b.onclick = () => this.hooks.go(n); return b; })); }
    this.drawInfo();
  }
  private meter(label: string, v: number, text: string, mark?: number, invert = false) { const d = el('div', 'meter'), r = el('div'), t = el('span', 'track'), q = invert ? 1 - v * 1.4 : v, i = el('i', q < 0.35 ? 'bad' : q < 0.6 ? 'mid' : ''); r.append(el('span', '', label), el('span', 'num', text)); i.style.width = Math.min(100, v * 100) + '%'; t.append(i); if (mark) { const u = el('u'); u.style.left = mark * 100 + '%'; t.append(u); } d.append(r, t); return d; }
  private drawInfo() {
    const p = this.pick; this.info.hidden = !p; if (!p) return; const s = this.sim, S = s.s, body: HTMLElement[] = [], acts: [string, () => string | null, boolean][] = []; let title = '', kind = '', say = '', why: { text: string; v: number }[] = [];
    if ('street' in p) {
      const i = p.street, q = S.streets[i], road = s.map.roads[i]; title = s.streetName(i); kind = `${Math.round(s.len[i])} m` + (road ? `, ${s.roadKind(i).toLowerCase()}` : ''); if (road) body.push(this.meter(`Carriageway: ${condWord(q.c)}`, q.c, Math.round(q.c * 100) + '%')); if (!road || road.c > 1) body.push(this.meter(`${WALKS[q.m]}: ${condWord(q.w)}`, q.w, Math.round(q.w * 100) + '%'));
      if (q.t > 0) say = `Being resurfaced, ${q.t} days left.`; else { say = 'New asphalt and paving, after a month of works.'; acts.push([`Resurface, ${eur(s.resurfaceCost(i))}`, () => s.resurface(i), S.money >= s.resurfaceCost(i)]); }
    } else if ('b' in p) {
      const b = S.b[p.b], d = s.defs[p.b]; title = s.name(p.b); kind = KIND[b.kind] + (d.series && b.kind === 'panel' ? `, series ${d.series}` : '') + `, ${b.lv} floor${b.lv > 1 ? 's' : ''}` + (s.homes[p.b] ? `, ${s.homes[p.b]} home${s.homes[p.b] > 1 ? 's' : ''}` : '');
      if (b.build < 0) say = 'The old house is gone. The developer is preparing the plot.';
      else if (b.build < 1) body.push(this.meter('Construction', b.build, Math.round(b.build * 100) + '%'));
      else {
        body.push(this.meter('Condition', b.cond, Math.round(b.cond * 100) + '%')); if (b.tags > 0.03 || b.buff > 0.03) body.push(this.meter(b.tags > 0.03 ? 'Walls under graffiti' : 'Walls painted over in patches', Math.max(b.tags, b.tags > 0.03 ? 0 : b.buff), Math.round((b.tags > 0.03 ? b.tags : b.buff) * 100) + '%', undefined, true));
        if (b.kind === 'panel' || b.kind === 'brick') {
          body.push(this.meter('Improvised balconies and insulation', b.chaos, Math.round(b.chaos * 100) + '%', undefined, true));
          if (b.works === 'none' || b.works === 'consent') { body.push(this.meter(b.works === 'none' ? 'Would sign today' : 'Signed so far', b.consent, `${Math.round(b.consent * 100)}% of ${Math.round(CONSENT_NEEDED * 100)}% needed`, CONSENT_NEEDED)); why = s.reasons(p.b); }
          const goal = s.consentGoal(p.b), later = Math.min(0.98, goal + (b.works === 'consent' ? 0.24 - Math.min(0.24, (b.t / 240) * 0.24) : 0.24));
          say = { none: `Nobody has asked them yet. Making the offer starts meetings that win people over for about 8 months${later >= CONSENT_NEEDED ? ', which should be enough here' : ', but that alone will not be enough here. Paying their share, or renovating a block nearby first, would help'}. Works cost the city ${eur(s.renoCost(p.b))} and take ${Math.round(s.worksDays(p.b) / 30)} months.`, consent: later >= CONSENT_NEEDED ? 'The offer is out and support is growing. Works start once enough people sign.' : 'The offer is out, but it will stall below the line. See what holds people back.', tender: b.t < 45 ? 'Residents agreed. The city is choosing a contractor.' : `Waiting for ${eur(s.renoCost(p.b))} in the budget.`, works: `Under scaffolding, ${Math.round((b.t / s.worksDays(p.b)) * 100)}% done.`, done: 'Renovated: insulated, repainted, one style of balcony.' }[b.works];
          if ((b.works === 'none' || b.works === 'consent') && !b.full) { const c = s.renoCost(p.b); acts.push([`Pay residents' share too, ${eur(c * 1.6)} in total`, () => { if (b.works === 'none') s.offerRenovation(p.b); return s.payInFull(p.b); }, true]); }
          if (b.works === 'none') acts.unshift(['Offer renovation to residents', () => s.offerRenovation(p.b), true]);
        } else if (b.derelict) say = b.clean ? 'Abandoned, but cleaned and boarded up by the city.' : 'Abandoned. The heirs cannot agree what to do with it.';
        if (b.tags > 0.08 || b.buff > 0.08) acts.push([`Clean the walls, ${eur(s.cleanCost(p.b))}`, () => s.cleanWalls(p.b), S.money >= s.cleanCost(p.b)]);
      }
    } else {
      const b = S.bins[p.bin], d = s.binDefs[p.bin]; title = d.street || 'Garbage containers'; kind = `${b.n} ${{ street: 'open containers at the kerb', screened: 'containers behind a screen', underground: 'underground containers' }[b.mode]}, ${b.load} homes`;
      body.push(this.meter('Full', Math.min(1, b.fill), Math.round(b.fill * 100) + '%', undefined, true)); if (b.fill > 1) say = 'Overflowing. Bags are spreading along the street.';
      if (b.works > 0) say = `${b.next === 'underground' ? 'The pavement is dug up' : 'A crew is building the screen'}, ${b.works} days left.`;
      else { if (b.mode === 'street') acts.push([`Hide behind a screen, ${eur(COST.screened)}`, () => s.upgradeBin(p.bin, 'screened'), S.money >= COST.screened]); if (b.mode !== 'underground') acts.push([`Move underground, ${eur(COST.underground)}`, () => s.upgradeBin(p.bin, 'underground'), S.money >= COST.underground]); }
    }
    const key = JSON.stringify([p, title, kind, say, this.err, acts.map((a) => [a[0], a[2]]), why.map((w) => w.text + Math.round(w.v * 100)), body.map((b) => b.textContent)]); if (key === this.infoKey) return; this.infoKey = key;
    const h = el('h3', '', title), x = el('button', 'close', '×'); x.setAttribute('aria-label', 'Close'); x.onclick = () => this.hooks.close(); h.append(x); this.info.replaceChildren(h, el('div', 'kind', kind), ...body); if (why.length) { const t = el('div', 'why'); t.append(el('h4', '', 'What residents say')); for (const w of why) { const v = Math.round(w.v * 100); if (!v) continue; const d = el('div', v > 0 ? 'pro' : 'con'); d.append(el('span', '', w.text), el('b', 'num', (v > 0 ? '+' : '−') + Math.abs(v))); t.append(d); } this.info.append(t); } if (say) this.info.append(el('p', 'say', say));
    if (acts.length) { const a = el('div', 'acts'); acts.forEach(([t, fn, ok]) => { const b = el('button', 'primary', t); b.disabled = !ok; b.onclick = () => { this.err = fn() ?? ''; this.hooks.changed(); }; a.append(b); }); this.info.append(a); } if (this.err) this.info.append(el('p', 'err', this.err));
  }
}
