# panelka · панелка

**A city management game about looking after a real post-socialist neighbourhood.** You run Banishora in Sofia, built from its real map, and every decision slowly shows up on the street: balconies, scaffolding, graffiti, garbage, potholes, buses.

![Panel blocks of Banishora seen from above](docs/hero.jpg)

| Before | After |
|---|---|
| ![A long panel block with improvised balconies](docs/before.jpg) | ![The same block, renovated](docs/after.jpg) |

It runs in the browser. This is a personal project and still in progress.

## What you do

- **Balance a yearly budget.** Tax depends on who lives and trades here. Unspent money is lost on 1 January.
- **Persuade, not command.** Streets, stops and containers belong to the city, so you decide. Blocks belong to their residents, who have to vote for a renovation.
- **Keep the place in shape.** Garbage trucks, street patching, road markings, greenery and graffiti all need money, and neglect is visible.
- **Untangle traffic.** Every car is on a real trip. Traffic lights, priority signs and crossings change who drives where.
- **Run the buses.** Draw lines, build stops, buy old Ikaruses or new articulated buses, and set the ticket price. Good lines take cars off the streets.
- **Walk through it.** Press Tab to go down to street level, where you hear the city as well: cars passing, trams, chatter, birds.

| Old Ikarus buses | New articulated ones |
|---|---|
| ![An old articulated Ikarus at a rusty bus stop](docs/bus.jpg) | ![A new articulated bus at a stop](docs/bus-new.jpg) |

| Trams | Dusk |
|---|---|
| ![Yellow trams on their own track](docs/tram.jpg) | ![Windows lighting up at dusk](docs/dusk.jpg) |

| Winning residents over | Planning bus lines |
|---|---|
| ![What residents think of a renovation](docs/block.jpg) | ![The bus map: lines, stops and how well each building is served](docs/buses.jpg) |

## Play

```sh
npm install
npm run dev
```

Then open http://localhost:5173.

| Control | What it does |
|---|---|
| Drag, right-drag, scroll | Move, turn, zoom |
| Click | Inspect a building, street, junction, stop, bus or container |
| Tab | Go down to the street, and back up |
| WASD, Shift, F | On the street: walk, run, act on what you clicked |
| Space | Pause |
| 1 | "Just live": people, traffic and daylight carry on, the calendar stands still |
| 2, 3, 4 | Run the calendar at 1×, 4× or 15× |
| M | Sound on and off |

**Dev mode**, a switch at the bottom of the left panel, skips approvals, works and time, and adds money. The pale model city beyond the green line is outside your district.

## What is real and what is made up

Building footprints, streets, tram tracks, crossings, shop locations and most garbage container spots come from OpenStreetMap, as do many floor counts. Building condition, street condition, house yards and the paths to them, storage lots, graffiti, some shops, balconies, abandoned houses, traffic volumes, priority signs, the state of road markings, budgets, most property owners and every shop sign are invented by the game. It makes no claim about any real building.

## For developers

TypeScript, three.js and Vite. `npm test` runs the simulation tests.

<details>
<summary>How the code fits together</summary>

- `tools/`: `map:fetch` downloads the area, `map:build` turns it into `public/maps/*.json`. The area is set in `tools/area.mjs`.
- `src/sim.ts`: the simulation, with no rendering in it. `npm test` covers it.
- `src/owners.ts`: who owns each building and each metre of land: the city, private owners or the state.
- `src/buildings.ts`: builds every facade from the footprint and the building's current state.
- `src/vehicles.ts`, `src/figures.ts`, `src/plants.ts`, `src/models.ts`: cars, buses and trucks; people and dogs; trees and weeds; trams. `node tools/models.mjs <dir> cars people trees` renders them up close.
- `src/industry.ts`: what stands in storage lots and on waste ground.
- `src/surface.ts`, `src/ground.ts`: which street owns each spot, and how its material and wear are drawn.
- `src/material.ts`: the shader for concrete, plaster, windows, shop interiors and grime.
- `src/net.ts`: traffic as numbers. Every trip picks its quickest way, so queues, junction controls and crossings change who drives where.
- `src/control.ts`: traffic lights, signs, stop lines and crossings on the street.
- `src/traffic.ts`, `src/people.ts`: everything that moves. Cars drive real trips from `net.ts`, obey lights and signs, and stop for people.
- `src/transit.ts`: buses as numbers: stops, lines, routes, who rides, tickets and costs. `src/buses.ts` drives them, `src/riders.ts` gets people on and off, `src/busmodels.ts` builds the four models, `src/stops.ts` the shelters, `src/buslayer.ts` the bus map. `node tools/buses.mjs <dir> 5 board turn depot` watches them for five minutes and takes pictures.
- `src/sound.ts`: everything you hear, placed where it comes from and dulled by the buildings in between. `src/noise.ts` generates tyres, wind and footsteps; the rest are recordings cut by `npm run sounds` from the list in `tools/sounds.config.mjs`. `node tools/listen.mjs <dir>` records what you would hear in eight places of the city.
- With the dev server running, `node tools/playtest.mjs` plays the game with real input and `node tools/shots.mjs <dir> <scene>` takes screenshots. Both expect Chrome on macOS.
- `node tools/gallery.mjs` retakes the pictures in this README.

</details>

## Licences

- **Map:** data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the ODbL. `public/maps` is a derived database under the same licence.
- **Sound:** the recordings in `public/sounds` come from Wikimedia Commons and keep their own licences: public domain, CC0, CC BY or CC BY-SA. Authors and links are in [CREDITS.md](public/sounds/CREDITS.md).
