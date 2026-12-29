// Downloads raw OpenStreetMap data for the area into data/raw (not committed).
import { writeFileSync, mkdirSync } from 'node:fs';
import { AREA } from './area.mjs';
const b = `(${AREA.s},${AREA.w},${AREA.n},${AREA.e})`;
const ways = ['building', 'highway', 'railway', 'landuse', 'leisure', 'amenity', 'natural', 'barrier'].map((k) => `way["${k}"]${b};`);
const nodes = ['natural"="tree', 'amenity', 'shop', 'highway', 'railway'].map((k) => `node["${k}"]${b};`);
const q = `[out:json][timeout:90];(${ways.join('')}relation["building"]${b};${nodes.join('')});out body geom;`;
const res = await fetch('https://overpass-api.de/api/interpreter', {
  method: 'POST', headers: { 'User-Agent': 'osm-game-prototype' }, body: new URLSearchParams({ data: q }),
});
if (!res.ok) throw new Error(`Overpass answered ${res.status}`);
mkdirSync('data/raw', { recursive: true });
writeFileSync(`data/raw/${AREA.id}.json`, await res.text());
console.log('saved', AREA.id);
