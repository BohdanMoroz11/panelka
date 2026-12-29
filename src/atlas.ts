// All signs, posters and graffiti are drawn once into a single texture.
import * as THREE from 'three';

const W = 2048, H = 2048, ROW = 64;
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
const TAGS = ['ЦСКА', 'ЛЕВСКИ', 'Обичам те Мими', 'БАНИШОРА', 'СФ 1887', 'KEIN', 'ОСТАВКА', 'Ники + Ели', 'PANEL BOYZ', '1948'];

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
  TAGS.forEach((s, i) => cell('graffiti', 340, ROW * 2, (w, hh) => {
    g.translate(w / 2, hh / 2); g.rotate(-0.05 + (i % 3) * 0.04); g.translate(-w / 2, -hh / 2);
    const col = ['#a3262a', '#23479c', '#1b1b1b', '#2c7a48', '#ddd', '#7b2f8c'][i % 6];
    if (i % 3 === 0) { g.lineWidth = 9; g.strokeStyle = '#111'; g.font = `italic 900 ${hh * 0.5}px Impact, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.strokeText(s, w / 2, hh / 2, w * 0.92); g.fillStyle = col; g.fillText(s, w / 2, hh / 2, w * 0.92); }
    else { g.font = `${hh * 0.42}px "Marker Felt", "Comic Sans MS", cursive`; g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, w / 2, hh / 2, w * 0.92); }
  }));
  x = 0; y += ROW * 2;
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
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
