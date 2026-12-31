// Everything the mayor can do, as plain lists. To add a service, a rule, a project or a funding programme, add an entry:
// the panel, the budget and the save file follow. What a policy level does to the city lives in sim.ts.
import type { Who } from './owners.ts';
import type { Note, Policy, Sim } from './sim.ts';

export const SITES_PER_TRUCK = 6;
export interface PolicyDef {
  key: keyof Policy; group: 'service' | 'rule' | 'bus'; /** Whose property it works on. */ on: Who | 'any'; title: string; opts: string[];
  /** Euro a year for each level. */
  cost: number[];
  /** What its meter measures, and whether more of it is better. */
  label: string; up?: boolean;
  text: (v: number, s: Sim) => string;
}
export const POLICIES: PolicyDef[] = [
  { key: 'trucks', on: 'city', group: 'service', title: 'Garbage trucks', opts: ['0', '1', '2', '3', '4', '5', '6'], cost: [0, 1, 2, 3, 4, 5, 6].map((n) => n * 168000), label: 'Container sites overflowing', text: (v, s) => `Empties ${v * SITES_PER_TRUCK} of ${s.binDefs.length} container sites a day.` },
  { key: 'roads', on: 'city', group: 'service', title: 'Street patching', opts: ['None', 'Worst holes', 'Thorough'], cost: [0, 168000, 384000], label: 'Average street condition', up: true, text: (v) => ['Every street slowly wears out.', 'Crews keep the very worst streets passable. For new asphalt, start a project.', 'Crews keep every street at least half decent. For new asphalt, start a project.'][v] },
  { key: 'paint', on: 'city', group: 'service', title: 'Road markings', opts: ['None', 'Crossings', 'Everything'], cost: [0, 24000, 72000], label: 'Paint left on the streets', up: true, text: (v) => ['Traffic slowly wears the paint away.', 'A crew repaints a faded crossing every other day. Lane lines are left to wear off.', 'Crossings, and also a faded street every third day, main ones first.'][v] },
  { key: 'greens', on: 'city', group: 'service', title: 'Yards and greenery', opts: ['None', 'Basic', 'Good', 'Lush'], cost: [0, 96000, 216000, 408000], label: 'Greenery', up: true, text: (v) => ['Yards turn to bare dirt.', 'Mowed now and then.', 'Grass comes back between the blocks.', 'Proper green yards.'][v] },
  { key: 'graffiti', on: 'any', group: 'service', title: 'Graffiti', opts: ['Leave it', 'Paint over', 'Clean properly'], cost: [0, 60000, 168000], label: 'Reachable walls covered in graffiti', text: (v) => ['Every free wall fills up sooner or later.', 'Crews roll grey over the worst walls, three buildings a day. The patches never quite match.', 'Five buildings a day are cleaned and repainted properly. New tags still appear, but they do not last.'][v] },
  { key: 'buses', on: 'city', group: 'bus', title: 'Workshop', opts: ['None', 'Basic', 'Thorough'], cost: [0, 42000, 108000], label: 'Average state of the buses', up: true, text: (v) => ['Buses rust, fade and break down. Even a new one looks bad in two or three years.', 'Keeps buses running. Paint and panels are patched, not renewed.', 'New buses stay like new. Old ones become tidy and reliable, though never pristine.'][v] },
  { key: 'balcony', on: 'private', group: 'rule', title: 'Balcony rules', opts: ['Anything goes', 'No new ones', 'Restore'], cost: [0, 0, 0], label: 'Flats with improvised balconies or insulation', text: (v) => ['People enclose and insulate as they please, so it slowly spreads.', 'New ones are banned. Old ones go when flats change hands, a few each month. Costs a little approval.', 'Owners must return the façade to the original, one flat at a time over about two years. Costs approval and makes people less keen on renovation.'][v] },
  { key: 'vacant', on: 'private', group: 'rule', title: 'Abandoned houses', opts: ['Ignore', 'Vacancy tax', 'Tax + clean-up'], cost: [0, 0, 36000], label: 'Houses standing abandoned', text: (v) => ['Heirs argue, roofs fall in.', 'Owners pay €1,500 a year for an empty house, so they restore it or sell it. Sold plots become new blocks.', 'The same tax, and a crew clears the plots and boards them up.'][v] },
];
export const POLICY = Object.fromEntries(POLICIES.map((p) => [p.key, p])) as Record<keyof Policy, PolicyDef>;

export interface ProjectDef {
  /** Whose property it works on. Private owners must agree first. */
  on: Who | 'any';
  id: string; title: string; text: string; unit: [string, string]; sizes: [number, number];
  /** Current state of the thing it improves. */
  meter: (s: Sim) => [label: string, now: number, good: boolean];
  /** Worst cases first. */
  targets: (s: Sim, n: number) => number[];
  cost: (s: Sim, i: number) => number;
  /** Paid later, once residents have signed. */
  later?: boolean;
  start: (s: Sim, i: number) => string | null;
  at: (i: number) => Partial<Note>;
}
const worst = (ids: number[], bad: (i: number) => number, n: number) => ids.map((i): [number, number] => [bad(i), i]).filter(([v]) => v > 0).sort((a, b) => b[0] - a[0]).slice(0, n).map(([, i]) => i);
export const PROJECTS: ProjectDef[] = [
  { id: 'streets', on: 'city', title: 'New asphalt and paving', text: 'Digs up the worst streets, main ones first. About a month of works, with new markings as the last step.', unit: ['street', 'streets'], sizes: [5, 15],
    meter: (s) => ['Average street condition', s.metrics().roads, true],
    targets: (s, n) => worst(s.map.roads.map((_, i) => i).filter((i) => !s.map.roads[i].depot && !s.s.streets[i].t), (i) => 0.72 - (s.s.streets[i].c * 0.6 + s.s.streets[i].w * 0.4) - (s.map.roads[i].c > 1 ? 0 : 0.2), n),
    cost: (s, i) => s.resurfaceCost(i), start: (s, i) => s.resurface(i), at: (i) => ({ street: i }) },
  { id: 'marks', on: 'city', title: 'Repaint road markings', text: 'Fresh lines and crossings on the most faded streets. The asphalt itself stays as it is.', unit: ['street', 'streets'], sizes: [10, 30],
    meter: (s) => ['Paint left on the streets', s.paintAvg(), true],
    targets: (s, n) => worst(s.map.roads.map((_, i) => i).filter((i) => s.marked(i) && !s.s.streets[i].t && !s.s.streets[i].p), (i) => 0.6 - s.paintOf(i) + (s.paintOf(i) < 0.6 ? s.map.roads[i].c * 0.05 : 0), n),
    cost: (s, i) => s.paintCost(i), start: (s, i) => s.repaint(i), at: (i) => ({ street: i }) },
  { id: 'blocks', on: 'private', title: 'Block renovation', text: 'Offers renovation to the worst blocks. Once enough residents sign, the city pays its whole share and the scaffolding goes up.', unit: ['block', 'blocks'], sizes: [3, 10], later: true,
    meter: (s) => ['Old blocks renovated', s.renovated(), true],
    targets: (s, n) => worst(s.s.b.map((_, i) => i).filter((i) => ['panel', 'brick'].includes(s.s.b[i].kind) && s.s.b[i].works === 'none' && s.s.b[i].build === 1), (i) => 2 - s.s.b[i].cond + s.s.b[i].consent * 0.4, n),
    cost: (s, i) => s.renoCost(i), start: (s, i) => s.offerRenovation(i), at: (i) => ({ b: i }) },
  { id: 'bins', on: 'city', title: 'Underground containers', text: 'Replaces the fullest container sites with underground ones that hold twice as much. The pavement is dug up for six weeks.', unit: ['site', 'sites'], sizes: [2, 6],
    meter: (s) => ['Container sites underground', s.s.bins.filter((b) => b.mode === 'underground').length / s.s.bins.length, true],
    targets: (s, n) => worst(s.s.bins.map((_, i) => i).filter((i) => s.s.bins[i].mode !== 'underground' && !s.s.bins[i].works), (i) => 0.1 + s.s.bins[i].fill, n),
    cost: () => 45000, start: (s, i) => s.upgradeBin(i, 'underground'), at: (i) => ({ bin: i }) },
  { id: 'walls', on: 'any', title: 'Clean the worst walls', text: 'One thorough clean-up. Without a regular crew the tags slowly come back.', unit: ['building', 'buildings'], sizes: [10, 30],
    meter: (s) => ['Reachable walls covered in graffiti', s.tagAvg(), false],
    targets: (s, n) => worst(s.s.b.map((_, i) => i).filter((i) => s.s.b[i].build === 1), (i) => s.s.b[i].tags + s.s.b[i].buff * 0.4 - 0.1, n),
    cost: (s, i) => s.cleanCost(i), start: (s, i) => s.cleanWalls(i), at: (i) => ({ b: i }) },
];

/** Money from outside: `amount` arrives at once, and again every 1 January until `years` payments are made. */
export interface GrantDef { id: string; title: string; text: string; amount: number; years: number }
export const GRANTS: GrantDef[] = [
  { id: 'homes', title: 'Energy-saving homes programme', text: 'European money meant for insulating old blocks.', amount: 600000, years: 3 },
  { id: 'roads', title: 'National street fund', text: 'A state programme for worn-out city streets.', amount: 300000, years: 2 },
  { id: 'green', title: 'Green districts programme', text: 'A small but long-lasting grant for parks and yards.', amount: 120000, years: 5 },
  { id: 'state', title: 'One-off state transfer', text: 'A single payment from the national budget. Available once a year.', amount: 250000, years: 1 },
];

/** How much a shop turns over: scales its yearly tax, together with how good trade is around it. */
const BIG: Record<string, number> = { supermarket: 26000, bank: 14000, furniture: 11000, electronics: 11000, appliance: 11000, building_materials: 10000, garden_centre: 9000, car_repair: 6000, restaurant: 6500, pharmacy: 6000, dentist: 5500, optician: 4500, hardware: 4000, clothes: 3500, cafe: 3500, bakery: 3200, fast_food: 3200, car_parts: 3200, convenience: 2400, kiosk: 900, newsagent: 900, lottery: 1200, tailor: 1000 };
export const shopSize = (type: string) => (type === 'vacant' ? 0 : BIG[type] ?? 2600);
/** Who moves into an empty shop, from poorer to richer surroundings. */
export const NEWCOMERS = ['pawnbroker', 'alcohol', 'fast_food', 'convenience', 'hairdresser', 'greengrocer', 'bakery', 'pharmacy', 'cafe', 'pet', 'beauty', 'florist', 'dentist', 'optician', 'restaurant', 'books'];
export const LOW_END = ['pawnbroker', 'money_lender', 'alcohol', 'lottery'];
export const shopName = (t: string) => ({ vacant: 'Empty shop', convenience: 'Corner shop', alcohol: 'Drinks shop', cafe: 'Café', beauty: 'Beauty salon', pet: 'Pet shop', books: 'Bookshop', dentist: 'Dental practice', clothes: 'Clothes shop', optician: "Optician's", fast_food: 'Fast food' })[t] ?? (t[0].toUpperCase() + t.slice(1)).replaceAll('_', ' ');
