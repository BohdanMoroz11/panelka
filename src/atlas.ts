// All signs, posters and graffiti are drawn once into a single texture.
import * as THREE from 'three';
import { h } from './rng.ts';

const W = 2048, H = 3072, ROW = 64;
export type Cell = [number, number, number, number, number]; // u0,v0,u1,v1, width/height
export const cells: Record<string, Cell[]> = {};

const SHOP: Record<string, [string, string, string][]> = {
  convenience: [['ХРАНИТЕЛНИ СТОКИ', '#b3261e', '#fff'], ['МИНИМАРКЕТ', '#1d6b3a', '#ffe14d'], ['ПЛОД И ЗЕЛЕНЧУК', '#2f7d32', '#fff'], ['МАГАЗИН 24 ЧАСА', '#1c3f94', '#fff']],
  supermarket: [['СУПЕРМАРКЕТ', '#c8102e', '#fff']],
  pharmacy: [['АПТЕКА', '#0b7a43', '#fff'], ['✚ АПТЕКА ✚', '#fff', '#0b8a4a']],
  beauty: [['САЛОН ЗА КРАСОТА', '#d9a6b8', '#4a1530'], ['МАНИКЮР • ПЕДИКЮР', '#f3dfe6', '#8b1e4f']],
  hairdresser: [['ФРИЗЬОР', '#222', '#f2d16b'], ['ФРИЗЬОРСКИ САЛОН', '#5b2a6e', '#fff']],
  clothes: [['ДРЕХИ ВТОРА УПОТРЕБА', '#e8b600', '#222'], ['МОДА', '#111', '#fff'], ['ОБУВКИ', '#7a4a22', '#fff']],
  car_parts: [['АВТОЧАСТИ', '#143a7b', '#ffd400'], ['ГУМИ • МАСЛА', '#ffd400', '#111']],
  alcohol: [['АЛКОХОЛ • ЦИГАРИ', '#681c1c', '#ffe9b0'], ['ВИНО И РАКИЯ', '#3e1020', '#e9cf9b']],
  food: [['БАНИЦИ • БОЗА', '#e57a17', '#fff'], ['ДЮНЕР', '#c4211b', '#ffe14d'], ['КАФЕ', '#4a2f20', '#f0dcc0'], ['БИРАРИЯ', '#14532d', '#ffe9b0'], ['ПИЦА НА ПАРЧЕ', '#d43a1a', '#fff']],
  bakery: [['БАНИЦИ • БОЗА', '#e57a17', '#fff'], ['ПЕКАРНА', '#7a4a22', '#ffe9b0'], ['ХЛЯБ И ЗАКУСКИ', '#f0d9a8', '#7a2a12']],
  greengrocer: [['ПЛОД И ЗЕЛЕНЧУК', '#2f7d32', '#fff'], ['ПЛОДОВЕ • ЯДКИ', '#e8b600', '#1d4a22']], florist: [['ЦВЕТЯ', '#e9f3e3', '#b0205c'], ['ЦВЕТАРНИЦА', '#b0205c', '#fff']],
  hardware: [['ЖЕЛЕЗАРИЯ', '#5c6670', '#fff'], ['ИНСТРУМЕНТИ • БОИ', '#e07a1a', '#111']], pawnbroker: [['ЗАЛОЖНА КЪЩА', '#ffd800', '#b3261e']], optician: [['ОПТИКА', '#e8f3f8', '#1a5b83']], pet: [['ЗООМАГАЗИН', '#3b8a3e', '#fff']], tailor: [['ШИВАШКО АТЕЛИЕ', '#e8e2d4', '#5b2a2a']],
  dentist: [['СТОМАТОЛОГ', '#e8f3f8', '#1a5b83']],
  other: [['КЛЮЧАРСКО АТЕЛИЕ', '#d9c48f', '#222'], ['КОПИРНИ УСЛУГИ', '#2a4d8f', '#fff'], ['ЗАЛОЖНА КЪЩА', '#ffd800', '#b3261e'], ['ШИВАШКО АТЕЛИЕ', '#e8e2d4', '#5b2a2a'], ['ЦВЕТЯ', '#e9f3e3', '#b0205c'], ['ТОТО', '#d11f2e', '#fff'], ['ЖЕЛЕЗАРИЯ', '#5c6670', '#fff'], ['ЗООМАГАЗИН', '#3b8a3e', '#fff']],
  vacant: [['ПОД НАЕМ', '#d8d2c0', '#b3261e'], ['ДАВА СЕ ПОД НАЕМ', '#efe9d8', '#222'], ['ПРОДАВА СЕ', '#e4d9b8', '#a02020']],
};
const ALIAS: Record<string, string> = { fast_food: 'food', restaurant: 'food', bar: 'food', pub: 'food', bakery: 'bakery', florist: 'florist', flowers: 'florist', cafe: 'food', hardware: 'hardware', pawnbroker: 'pawnbroker', optician: 'optician', pet: 'pet', tailor: 'tailor', greengrocer: 'greengrocer', car_repair: 'car_parts', shoes: 'clothes', cosmetics: 'beauty', wine: 'alcohol' };
export const shopSigns = (t: string): Cell[] => cells[ALIAS[t] ?? t] ?? cells.other;
const TAGS = ['ЦСКА', 'Левски', 'Мими те обичам', 'БНШ', 'СФ 1887', 'Kein', 'ОСТАВКА', 'Ники + Ели', 'PNLK', '1948', 'zmey one', '1914', 'Тук бях', 'RISK', 'Бате Гойко', 'dust 2'];

export function makeAtlas(): THREE.CanvasTexture {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d')!;
  let x = 0, y = 0;
  const cell = (key: string, w: number, hgt: number, draw: (w: number, h: number) => void) => {
    if (x + w > W) { x = 0; y += ROW * Math.ceil(hgt / ROW); }
    g.save(); g.translate(x, y); g.beginPath(); g.rect(0, 0, w, hgt); g.clip(); draw(w, hgt); g.restore();
    (cells[key] ??= []).push([(x + 1) / W, 1 - (y + hgt - 1) / H, (x + w - 1) / W, 1 - (y + 1) / H, w / hgt]);
    x += w;
  };
  const text = (s: string, w: number, hh: number, font: string, fill: string) => {
    let px = hh * 0.62; g.fillStyle = fill; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = font.replace('$', String(px)); const mw = g.measureText(s).width;
    if (mw > w * 0.9) { px *= (w * 0.9) / mw; g.font = font.replace('$', String(px)); }
    g.fillText(s, w / 2, hh * 0.54);
  };
  for (const [k, list] of Object.entries(SHOP)) for (const [s, bg, fg] of list)
    cell(k, 400, ROW, (w, hh) => { g.fillStyle = bg; g.fillRect(0, 0, w, hh); text(s, w, hh, `bold $px "Arial Narrow", Arial, sans-serif`, fg); g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 3; g.strokeRect(1, 1, w - 2, hh - 2); });
  x = 0; y += ROW;
  const rnd = (i: number, k: number) => h(i, k, 517);
  const letters = (str: string, i: number, w: number, hh: number, size: number, wild: number, font: string, paint: (ch: string, layer: number) => void, layers: number) => {
    g.font = font.replace('$', String(size)); const ws = [...str].map((c) => g.measureText(c).width * 0.86), tot = ws.reduce((p, q) => p + q, 0), k = Math.min(1, (w * 0.86) / tot);
    for (let l = 0; l < layers; l++) { let px = w / 2 - (tot * k) / 2; [...str].forEach((c, j) => { g.save(); g.translate(px + (ws[j] * k) / 2, hh * (0.52 + (rnd(i, j) - 0.5) * 0.12 * wild)); g.rotate((rnd(i, j + 20) - 0.5) * 0.4 * wild); const q = 1 + (rnd(i, j + 40) - 0.4) * 0.3 * wild; g.scale(k * q, q); paint(c, l); g.restore(); px += ws[j] * k; }); }
  };
  const drip = (x0: number, y0: number, l: number, c: string, lw: number) => { g.strokeStyle = c; g.lineWidth = lw; g.lineCap = 'round'; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0, y0 + l); g.stroke(); };
  // Marker and spray tags: one colour, one go.
  TAGS.forEach((s, i) => cell('tag', 256, 128, (w, hh) => {
    const col = ['#151515', '#1d3f9a', '#a51f24', '#151515', '#e9e6de', '#6a2a86', '#1c6b3c', '#151515'][i % 8]; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineCap = g.lineJoin = 'round';
    g.save(); g.transform(1, -0.08 + rnd(i, 1) * -0.1, -0.18, 1, hh * 0.1, 8); const f = ['italic 700 $px "Marker Felt", "Comic Sans MS", cursive', '400 $px "Bradley Hand", "Brush Script MT", cursive', '900 $px "Chalkduster", "Marker Felt", cursive'][i % 3]; let px = 62; g.font = f.replace('$', String(px)); const m = g.measureText(s).width; if (m > w * 0.8) { px *= (w * 0.8) / m; g.font = f.replace('$', String(px)); }
    g.fillStyle = g.strokeStyle = col; g.lineWidth = i % 3 === 1 ? 4 : 2; g.fillText(s, w / 2, hh * 0.45); g.strokeText(s, w / 2, hh * 0.45); g.lineWidth = 5; g.beginPath(); g.moveTo(w * 0.16, hh * 0.76); g.quadraticCurveTo(w * 0.5, hh * (0.62 + rnd(i, 3) * 0.3), w * 0.86, hh * 0.72); if (i % 2) g.lineTo(w * 0.6, hh * 0.84); g.stroke(); g.restore();
    for (let k = 0; k < 3; k++) drip(w * (0.25 + rnd(i, 5 + k) * 0.5), hh * 0.6, 8 + rnd(i, 9 + k) * 30, col, 2.5);
  }));
  x = 0; y += 128;
  // Throw-ups: fat bubble letters, two colours and an outline, done in five minutes.
  ['KEIN', 'SOFT', 'РИБА', 'ZMEY', 'TREK', 'МЪЖ', 'ОПА', 'BANI', 'DUST', 'ГРОМ', 'LEVI', 'NOVA'].forEach((s, i) => cell('throwup', 341, 160, (w, hh) => {
    const [fill, line, glow] = [['#d9dde0', '#121416', ''], ['#e8b8c8', '#5a1540', ''], ['#8fc3dc', '#122a5a', '#f2f0ea'], ['#e6d34a', '#1a1a1a', ''], ['#c9ccce', '#7a1a1e', ''], ['#9ad08a', '#153d22', '#f2f0ea']][i % 6]; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    letters(s, i, w, hh, 112, 1, '900 $px "Arial Rounded MT Bold", "Arial Black", Arial', (c, l) => { if (l === 0) { if (glow) { g.strokeStyle = glow; g.lineWidth = 34; g.strokeText(c, 0, 0); } g.strokeStyle = line; g.lineWidth = 24; g.strokeText(c, 0, 0); } else { g.strokeStyle = line; g.lineWidth = 17; g.strokeText(c, 0, 0); g.strokeStyle = g.fillStyle = fill; g.lineWidth = 9; g.strokeText(c, 0, 0); g.fillText(c, 0, 0); g.fillStyle = 'rgba(255,255,255,.65)'; g.beginPath(); g.ellipse(-13, -26, 8, 4, -0.6, 0, 7); g.fill(); } }, 2);
    for (let k = 0; k < 5; k++) drip(w * (0.15 + rnd(i, 60 + k) * 0.7), hh * 0.78, 6 + rnd(i, 70 + k) * 22, line, 3);
  }));
  x = 0; y += ROW * 3;
  // Pieces: somebody's whole night. Colour fade, 3D block, background cloud.
  ['БАНИШОРА', 'PANELKA', 'СОФИЯ', 'NORTH SIDE', 'МЕЧТА', 'ULTRA'].forEach((s, i) => cell('piece', 682, 190, (w, hh) => {
    const [c0, c1, b0, cl] = [['#f2c230', '#d9402a', '#1a1a40', '#58a6c9'], ['#7ae0d0', '#2a5fc0', '#1a1030', '#e8a0b8'], ['#f08ab0', '#7a3ac0', '#101418', '#f0dc78'], ['#a8e060', '#1f8a5a', '#141414', '#d8d4e8'], ['#ffffff', '#4a9fd8', '#1b2350', '#f0a050'], ['#ff9a3a', '#c02a5a', '#181818', '#8fd0a0']][i]; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.fillStyle = cl; for (let k = 0; k < 26; k++) { g.beginPath(); g.arc(w * (0.07 + (k / 25) * 0.86), hh * (0.5 + (rnd(i, k) - 0.5) * 0.45), 24 + rnd(i, k + 30) * 20, 0, 7); g.fill(); }
    letters(s, i + 50, w, hh, 138, 0.8, 'italic 900 $px Impact, "Arial Black", sans-serif', (c, l) => { if (l === 0) { g.strokeStyle = g.fillStyle = b0; g.lineWidth = 15; for (let q = 9; q >= 0; q -= 3) { g.strokeText(c, q, q); } } else if (l === 1) { const f = g.createLinearGradient(0, -60, 0, 60); f.addColorStop(0, c0); f.addColorStop(1, c1); g.strokeStyle = b0; g.lineWidth = 9; g.strokeText(c, 0, 0); g.fillStyle = f; g.fillText(c, 0, 0); g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 2; g.strokeText(c, -2, -3); } }, 2);
  }));
  x = 0; y += ROW * 3;
  // Paper notices taped to every entrance door: obituaries, plumbers, flats wanted.
  for (let i = 0; i < 8; i++) cell('paper', 64, 96, (w, hh) => {
    const nec = i % 2 === 0; g.fillStyle = ['#f3efe3', '#fffbe8', '#e9ecef', '#ffe97a'][i % 4]; g.fillRect(0, 0, w, hh); g.fillStyle = '#222'; g.strokeStyle = '#222';
    if (nec) { g.lineWidth = 3; g.strokeRect(4, 4, w - 8, hh - 8); g.font = 'bold 9px serif'; g.textAlign = 'center'; g.fillText('ВЪЗПОМЕНАНИЕ', w / 2, 17, w - 12); g.fillStyle = '#777'; g.fillRect(w / 2 - 11, 23, 22, 27); }
    else { g.font = 'bold 14px Arial'; g.textAlign = 'center'; g.fillText(['', 'КУПУВАМ', '', 'ВиК', '', 'РЕМОНТ', '', 'ИЗВОЗВАМ'][i], w / 2, 24, w - 8); }
    g.fillStyle = '#555'; for (let l = 0; l < 6; l++) g.fillRect(9, 57 + l * 5.5, w - 18 - ((l * 7) % 13), 2);
  });
  x = 0; y += 128;
  [['✚', '#0b8a4a', '#fff'], ['✂', '#222', '#f2d16b'], ['☕', '#5a3522', '#f5e6cf'], ['🥖', '#e08a2a', '#fff'], ['🍎', '#fff', '#222'], ['👕', '#2a4d8f', '#fff'], ['🔧', '#5c6670', '#fff'], ['💐', '#e9f3e3', '#222'], ['🍷', '#5a1524', '#fff'], ['€', '#ffd800', '#b3261e'], ['👓', '#e8f3f8', '#1a5b83'], ['🛒', '#c8102e', '#fff']].forEach(([s, bg, fg]) => cell('blade', 96, 96, (w, hh) => { g.fillStyle = bg; g.fillRect(0, 0, w, hh); g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 5; g.strokeRect(2, 2, w - 4, hh - 4); g.fillStyle = fg; g.font = '58px "Apple Color Emoji", "Segoe UI Emoji", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, w / 2, hh * 0.54); }));
  [['ОТВОРЕНО', '#1d7a4a', '#fff'], ['-50%', '#d8231f', '#ffe14d'], ['ПРЯСНА БАНИЦА', '#f6d36b', '#7a2a12'], ['КАФЕ 0.90€', '#3e2618', '#f0dcc0'], ['НОВА СТОКА', '#fff', '#c4211b'], ['РАБОТНО ВРЕМЕ 9-19', '#f4f1e8', '#222'], ['ТЪРСИМ ПРОДАВАЧ', '#fff9d8', '#1c3f94'], ['РАЗПРОДАЖБА', '#ffd800', '#111'], ['РАЗПИСАНИЕ 6 7 11 77', '#f4f1e8', '#1a4a8a'], ['ТЕАТЪР 21 МАЙ', '#5a1a3a', '#f2d9a0']].forEach(([s, bg, fg]) => cell('poster', 96, 128, (w, hh) => { g.fillStyle = bg; g.fillRect(0, 0, w, hh); const L = s.split(' '); L.forEach((q, i) => { g.save(); g.translate(0, (hh / (L.length + 1)) * (i + 1) - 24); text(q, w, 48, 'bold $px "Arial Narrow", Arial', fg); g.restore(); }); }));
  x = 0; y += 128;
  [['КЪЩА ЗА РЕМОНТ', 'ПРОДАВА СЕ'], ['ВНИМАНИЕ!', 'ОПАСНА СГРАДА'], ['СТРОИТЕЛЕН ОБЕКТ', 'ВХОД ЗАБРАНЕН'], ['ОБНОВЯВАНЕ', 'НА СГРАДАТА']].forEach(([a, b], i) =>
    cell(['forsale', 'danger', 'siteboard', 'renoboard'][i], 256, 128, (w, hh) => { g.fillStyle = ['#ffe14d', '#fff', '#1d4e9e', '#1d7a4a'][i]; g.fillRect(0, 0, w, hh); const f = ['#b3261e', '#c4211b', '#fff', '#fff'][i]; text(a, w, hh / 2, 'bold $px Arial', f); g.translate(0, hh / 2 - 6); text(b, w, hh / 2, 'bold $px Arial', f); }));
  // Sprays of leaves for whatever grows behind the garden fences: fruit tree, vine and vegetables, neglected scrub.
  x = 0; y += 128;
  [[82, 42, 34, 15], [104, 36, 30, 17], [70, 30, 36, 7]].forEach(([hue, sat, len, wid], i) => cell('leaves', 256, 256, (w, hh) => {
    for (let k = 0; k < 130; k++) { const q = (m: number) => h(k, m, i + 70), a = q(1) * 6.283, d = Math.sqrt(q(2)) * 104 * (0.75 + 0.25 * Math.sin(a * 3 + i)), l = len * (0.75 + q(3) * 0.5), v = wid * (0.8 + q(4) * 0.4), lum = 17 + (k / 130) * 20 + q(5) * 9; g.save(); g.translate(w / 2 + Math.cos(a) * d, hh / 2 + Math.sin(a) * d); g.rotate(a + (q(6) - 0.5) * 1.8); g.fillStyle = `hsl(${hue + q(7) * 14 - 7},${sat}%,${lum}%)`; g.beginPath(); g.moveTo(-l / 2, 0); g.bezierCurveTo(-l * 0.3, -v, l * 0.2, -v * 0.8, l / 2, 0); g.bezierCurveTo(l * 0.2, v * 0.8, -l * 0.3, v, -l / 2, 0); g.fill(); g.strokeStyle = `hsl(${hue},${sat}%,${lum * 0.8}%)`; g.lineWidth = 1.2; g.beginPath(); g.moveTo(-l / 2, 0); g.lineTo(l / 2, 0); g.stroke(); g.restore(); }
  }));
  if (y + 256 > H) console.warn('atlas is full');
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
