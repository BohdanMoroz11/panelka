// The mayor's desk. Plain DOM, redrawn a few times a second.
import { CONSENT_NEEDED, COST, dateOf, SITES_PER_TRUCK, type Note, type Policy, type Sim } from './sim.ts';
import { area } from './map.ts';

export type Pick = { b: number } | { bin: number } | null;
export interface Hooks { speed(n: number): void; hour(h: number | null): void; walk(): void; go(n: Note): void; reset(): void; close(): void; changed(): void }
const el = <K extends keyof HTMLElementTagNameMap>(t: K, cls = '', text = ''): HTMLElementTagNameMap[K] => { const e = document.createElement(t); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const eur = (n: number) => (n < 0 ? '−' : '') + '€' + Math.abs(Math.round(n / 1000)).toLocaleString('en') + 'k';
const POL: { key: keyof Policy; title: string; opts: string[]; cost?: (v: number) => number; text: (v: number, s: Sim) => string }[] = [
  { key: 'trucks', title: 'Garbage trucks', opts: ['0', '1', '2', '3', '4', '5', '6'], cost: (v) => v * COST.truck, text: (v, s) => `Empties ${v * SITES_PER_TRUCK} of ${s.binDefs.length} container sites a day. ${s.s.bins.filter((b) => b.fill > 1).length} are overflowing now.` },
  { key: 'roads', title: 'Streets and pavements', opts: ['None', 'Patching', 'Repairs', 'Full'], cost: (v) => COST.roads[v], text: (v) => ['Potholes and missing slabs spread.', 'Holds back the worst potholes.', 'Asphalt and slabs slowly recover.', 'Smooth streets, within a couple of years.'][v] },
  { key: 'greens', title: 'Yards and greenery', opts: ['None', 'Basic', 'Good', 'Lush'], cost: (v) => COST.greens[v], text: (v) => ['Yards turn to bare dirt.', 'Mowed now and then.', 'Grass comes back between the blocks.', 'Proper green yards.'][v] },
  { key: 'reno', title: 'Block renovation programme', opts: ['Off', 'Small', 'Medium', 'Large'], text: (v, s) => { const w = s.s.b.filter((b) => b.works === 'works').length, d = s.s.b.filter((b) => b.works === 'done').length; return (v ? 'Invites the worst blocks first. Residents still have to agree.' : 'You can still offer it to one block at a time by clicking it.') + ` ${w} in scaffolding, ${d} renovated.`; } },
  { key: 'balcony', title: 'Balcony rules', opts: ['Anything goes', 'No new ones', 'Restore'], text: (v) => ['People enclose and insulate as they please.', 'Nothing new, and the oddest ones slowly go. Mildly unpopular.', 'Owners must undo them, one flat at a time. Unpopular.'][v] },
  { key: 'vacant', title: 'Abandoned houses', opts: ['Ignore', 'Vacancy tax', 'Tax + clean-up'], text: (v, s) => `${s.s.b.filter((b) => b.derelict).length} stand empty. ` + ['Heirs argue, roofs fall in.', 'Owners restore or sell. Sold plots become new blocks.', 'The city also clears and boards them up (€3.5k each).'][v] },
];
const KIND: Record<string, string> = { panel: 'Panel block', brick: 'Older brick block', newb: 'New apartment block', house: 'House', garage: 'Garages', retail: 'Shops', public: 'Public building', industrial: 'Industrial building', church: 'Church', site: 'Construction site' };

export class UI {
  private hooks: Hooks; private sim: Sim; private top: Record<string, HTMLElement> = {}; private pol: { seg: HTMLButtonElement[]; cost: HTMLElement; text: HTMLElement }[] = []; private info: HTMLElement; private notes: HTMLElement; private hint: HTMLElement; private slider: HTMLInputElement; private speeds: HTMLButtonElement[] = [];
  private noteKey = ''; private infoKey = ''; pick: Pick = null; private err = '';
  constructor(root: HTMLElement, sim: Sim, hooks: Hooks) {
    this.sim = sim; this.hooks = hooks;
    const t = el('div', 'card top'); t.append(el('span', 'name', 'Banishora'));
    for (const [k, label] of [['date', ''], ['money', 'Budget'], ['flow', 'Monthly'], ['mood', 'Approval']]) { const s = el('span', 'stat num'); if (label) s.append(el('span', '', label)); s.append((this.top[k] = el('b'))); t.append(s); }
    t.append(el('span', 'grow'));
    const l = el('label', '', 'Time of day'); this.slider = el('input'); Object.assign(this.slider, { type: 'range', min: '0', max: '24', step: '0.1' }); this.slider.title = 'Drag to set and hold the hour, double-click to let it run'; this.slider.oninput = () => hooks.hour(+this.slider.value); this.slider.ondblclick = () => hooks.hour(null); l.append(this.slider); t.append(l);
    const sp = el('div', 'speed'); [['❚❚', 'Pause (Space)'], ['1×', ''], ['4×', ''], ['15×', '']].forEach(([s, tip], i) => { const b = el('button', '', s); b.title = tip; b.setAttribute('aria-label', i ? `Speed ${s}` : 'Pause'); b.onclick = () => hooks.speed(i); this.speeds.push(b); sp.append(b); }); t.append(sp);
    this.top.walk = el('button', 'primary', 'Walk (Tab)'); this.top.walk.onclick = () => hooks.walk(); t.append(this.top.walk);
    const p = el('div', 'card policy');
    for (const d of POL) { const s = el('section'), h = el('h3', '', d.title), cost = el('em', 'num'), seg = el('div', 'seg'), text = el('p'); h.append(cost); const bs = d.opts.map((o, i) => { const b = el('button', '', o); b.onclick = () => { sim.s.policy[d.key] = i; hooks.changed(); }; seg.append(b); return b; }); s.append(h, seg, text); p.append(s); this.pol.push({ seg: bs, cost, text }); }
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
    this.top.date.textContent = this.sim.date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    this.speeds.forEach((b, i) => b.classList.toggle('on', i === speed)); if (document.activeElement !== this.slider) this.slider.value = String(hour);
    this.top.walk.textContent = walking ? 'Leave street (Tab)' : 'Walk (Tab)'; this.refresh();
  }
  private refresh() {
    const s = this.sim, S = s.s; this.top.money.textContent = eur(S.money); const f = s.monthlyIncome() - s.monthlyCosts(); this.top.flow.textContent = (f > 0 ? '+' : '') + eur(f); this.top.mood.textContent = Math.round(S.approval * 100) + '%';
    const m = s.moodParts(), pc = (v: number) => Math.round(v * 100) + '%'; this.top.mood.parentElement!.title = `Cleanliness ${pc(m.clean)}\nStreets ${pc(m.streets)}\nGreenery ${pc(m.greens)}\nHomes ${pc(m.homes)}\nUnpopular rules ${pc(m.rules)}\nDisruption from works ${pc(m.works)}`;
    POL.forEach((d, i) => { const v = S.policy[d.key], u = this.pol[i]; u.seg.forEach((b, k) => { b.classList.toggle('on', k === v); b.setAttribute('aria-pressed', String(k === v)); }); u.cost.textContent = d.cost ? eur(d.cost(v)) + '/mo' : ''; u.text.textContent = d.text(v, s); });
    const nk = S.notes.slice(0, 4).map((n) => n.day + n.text).join(); if (nk !== this.noteKey) { this.noteKey = nk; this.notes.replaceChildren(...S.notes.slice(0, 4).map((n) => { const b = el('button', n.good === undefined ? '' : n.good ? 'good' : 'bad'); b.append(el('small', 'num', dateOf(n.day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })), n.text); b.onclick = () => this.hooks.go(n); return b; })); }
    this.drawInfo();
  }
  private meter(label: string, v: number, text: string, mark?: number, invert = false) { const d = el('div', 'meter'), r = el('div'), t = el('span', 'track'), q = invert ? 1 - v : v, i = el('i', q < 0.35 ? 'bad' : q < 0.6 ? 'mid' : ''); r.append(el('span', '', label), el('span', 'num', text)); i.style.width = Math.min(100, v * 100) + '%'; t.append(i); if (mark) { const u = el('u'); u.style.left = mark * 100 + '%'; t.append(u); } d.append(r, t); return d; }
  private drawInfo() {
    const p = this.pick; this.info.hidden = !p; if (!p) return; const s = this.sim, S = s.s, body: HTMLElement[] = [], acts: [string, () => string | null, boolean][] = []; let title = '', kind = '', say = '';
    if ('b' in p) {
      const b = S.b[p.b], d = s.defs[p.b]; title = s.name(p.b); kind = KIND[b.kind] + (d.series && b.kind === 'panel' ? `, series ${d.series}` : '') + `, ${b.lv} floor${b.lv > 1 ? 's' : ''}` + (s.homes[p.b] ? `, ${s.homes[p.b]} home${s.homes[p.b] > 1 ? 's' : ''}` : '');
      if (b.build < 0) say = 'The old house is gone. The developer is preparing the plot.';
      else if (b.build < 1) body.push(this.meter('Construction', b.build, Math.round(b.build * 100) + '%'));
      else {
        body.push(this.meter('Condition', b.cond, Math.round(b.cond * 100) + '%'));
        if (b.kind === 'panel' || b.kind === 'brick') {
          body.push(this.meter('Improvised balconies and insulation', b.chaos, Math.round(b.chaos * 100) + '%', undefined, true));
          if (b.works === 'none' || b.works === 'consent') body.push(this.meter('Residents in favour of renovation', b.consent, Math.round(b.consent * 100) + '%', CONSENT_NEEDED));
          say = { none: `Renovation would cost the city about ${eur(s.renoCost(p.b))} and take ${Math.round(s.worksDays(p.b) / 30)} months of scaffolding.`, consent: `The offer is on every entrance door. Works can start once ${Math.round(CONSENT_NEEDED * 100)}% agree. Renovated neighbours help.`, tender: b.t < 45 ? 'Residents agreed. The city is choosing a contractor.' : `Waiting for ${eur(s.renoCost(p.b))} in the budget.`, works: `Under scaffolding, ${Math.round((b.t / s.worksDays(p.b)) * 100)}% done.`, done: 'Renovated: insulated, repainted, one style of balcony.' }[b.works];
          if (b.works === 'none') acts.push(['Offer renovation to residents', () => s.offerRenovation(p.b), true]);
        } else if (b.derelict) say = b.clean ? 'Abandoned, but cleaned and boarded up by the city.' : 'Abandoned. The heirs cannot agree what to do with it.'; else if (area(d.p) < 1) say = '';
      }
    } else {
      const b = S.bins[p.bin], d = s.binDefs[p.bin]; title = d.street || 'Garbage containers'; kind = `${b.n} ${{ street: 'open containers at the kerb', screened: 'containers behind a screen', underground: 'underground containers' }[b.mode]}, ${b.load} homes`;
      body.push(this.meter('Full', Math.min(1, b.fill), Math.round(b.fill * 100) + '%', undefined, true)); if (b.fill > 1) say = 'Overflowing. Bags are spreading along the street.';
      if (b.works > 0) say = `${b.next === 'underground' ? 'The pavement is dug up' : 'A crew is building the screen'}, ${b.works} days left.`;
      else { if (b.mode === 'street') acts.push([`Hide behind a screen, ${eur(COST.screened)}`, () => s.upgradeBin(p.bin, 'screened'), S.money >= COST.screened]); if (b.mode !== 'underground') acts.push([`Move underground, ${eur(COST.underground)}`, () => s.upgradeBin(p.bin, 'underground'), S.money >= COST.underground]); }
    }
    const key = JSON.stringify([p, title, kind, say, this.err, acts.map((a) => [a[0], a[2]]), body.map((b) => b.textContent)]); if (key === this.infoKey) return; this.infoKey = key;
    const h = el('h3', '', title), x = el('button', 'close', '×'); x.setAttribute('aria-label', 'Close'); x.onclick = () => this.hooks.close(); h.append(x); this.info.replaceChildren(h, el('div', 'kind', kind), ...body); if (say) this.info.append(el('p', 'say', say));
    if (acts.length) { const a = el('div', 'acts'); acts.forEach(([t, fn, ok]) => { const b = el('button', 'primary', t); b.disabled = !ok; b.onclick = () => { this.err = fn() ?? ''; this.hooks.changed(); }; a.append(b); }); this.info.append(a); } if (this.err) this.info.append(el('p', 'err', this.err));
  }
}
