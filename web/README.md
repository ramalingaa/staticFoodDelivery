# Hyderabad 3D — open-world driving on the real city

A browser driving game where the whole of GHMC (~1,560 map tiles, 17.24–17.58 N, 78.20–78.66 E) is built in 3D
from OpenStreetMap, streamed around the player as they drive.

No build step. Plain ES modules + Three.js r170 (vendored) + earcut (vendored).

## Run locally

```bash
npx serve .          # or: python3 -m http.server 8000
```
Open the printed URL. Module workers need http(s), not file://.

## How it works

| Piece | File | What it does |
|---|---|---|
| Geography | `js/geo.js` | Local metre projection (origin Koti), 0.01° tile grid, the Overpass query, the compact tile format, teleport places |
| Tile worker ×2 | `js/tileworker.js` | Per tile: IndexedDB cache → baked `tiles/<key>.json` → Overpass (4 endpoints, retries). Builds all geometry off the main thread and draws the minimap tile |
| Game | `js/main.js` | Streaming manager, materials, car/auto physics, building collisions, flyover heights, cameras, HUD, minimap, city map, touch controls |
| Baker | `tools/bake-tiles.mjs` | Downloads tiles once into static JSON for production |

**Geometry per tile** (5–8 draw calls): extruded buildings (height from `height` / `building:levels`, otherwise a type-based
default), roof slabs + water tanks, road ribbons by class and lanes (marked texture for primary and up), flyovers and the
metro viaduct as elevated decks with ramps, parapets and instanced pillars, water bodies, rivers/nalas, parks and forests.
Roads and areas are clipped to tile edges; buildings are owned by the tile containing their centroid, so nothing is drawn twice.

**Flyovers**: any `bridge=*` way longer than 80 m becomes a deck at `layer × 6.8 m` (metro `× 10.5 m`). Ends that don't
join another elevated way ramp down at a 6.5 % grade. The car finds its ride height by ray-casting onto nearby decks.

**Physics**: arcade bicycle model with lateral grip (handbrake drift), boost, circle-vs-wall collisions against
building footprints through a 24 m spatial hash, gravity when you drive off a deck.

## Production checklist (important)

1. **Bake the tiles.** The public Overpass API is fine for development and a few testers, but a released game must not
   send every player's traffic there. Run `node tools/bake-tiles.mjs` (resumable; ~1,560 requests, run it overnight at
   concurrency 1, or point `--endpoint` at your own Overpass loaded with Geofabrik's *southern-zone* India extract).
   Ship the `tiles/` folder with the site, or put it on a CDN / object storage.
2. **Attribution.** OSM data is ODbL: keep the "© OpenStreetMap contributors" credit visible (it's in the HUD).
3. **Terrain.** The ground is flat. Hyderabad's rocky Deccan relief (Banjara/Jubilee Hills, Golconda) needs a DEM
   (SRTM 30 m / Copernicus GLO-30) sampled per tile — the worker is the place to add it.

## Next steps for the game

- Traffic AI on the road segment graph the worker already emits (`segs`, `segRank`, `segName`).
- Missions: rides between named places (auto/cab driver career), delivery runs, races on the PVNR Expressway.
- More hand-built landmarks like Charminar (Golconda, Buddha statue, Cyber Towers, Durgam Cheruvu bridge).
- If you later move to Unity/Unreal, keep `geo.js` + the worker's geometry code as an offline tile-to-glTF exporter.
