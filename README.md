# panelka

A city management game about looking after a real post-socialist neighbourhood. You run Banishora in Sofia, and every decision shows up on the street: garbage, graffiti, balconies, scaffolding, potholes, weeds.

| May 2027 | Two years of good decisions later |
|---|---|
| ![Before](docs/estate.jpg) | ![After](docs/later.jpg) |
| ![Street level](docs/street.jpg) | ![Dusk](docs/dusk.jpg) |
| ![Graffiti](docs/graffiti.jpg) | ![Industrial yards](docs/industry.jpg) |

## Play

```sh
npm install
npm run dev
```

Open http://localhost:5173. Drag to move, right-drag to turn, scroll to zoom, click anything to inspect it.
**Tab** drops you onto the street (WASD, Shift to run, F to act on what you clicked). Space pauses. M turns the sound off and on. 1 is "Just live": people, traffic and daylight carry on while the calendar, and with it every building and street, stands still. 2 to 4 run the calendar.
**Dev mode**, a switch at the bottom of the left panel, lets you skip approvals, works and time, and add money, for testing.
The pale model city beyond the green line is outside your district.

## What is real and what is made up

Building footprints, streets, tram tracks, crossings, shop locations and most garbage container spots come from OpenStreetMap, as do many floor counts. Building condition, street condition, house yards and the paths to them, storage lots, graffiti, some shops, balconies, abandoned houses, traffic volumes, priority signs, the state of road markings, budgets, most property owners and every shop sign are invented by the game. It makes no claim about any real building.

## How it fits together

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

## Sound licence

The recordings in `public/sounds` come from Wikimedia Commons and keep their own licences: public domain, CC0, CC BY or CC BY-SA. Authors and links are in [CREDITS.md](public/sounds/CREDITS.md).

## Data licence

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the ODbL. `public/maps` is a derived database under the same licence.
