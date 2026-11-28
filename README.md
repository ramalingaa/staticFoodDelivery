# Hyderabad 3D

A mobile open-world driving game set in the real Hyderabad. The whole of GHMC (~1,560 map tiles, 17.24–17.58 N,
78.20–78.66 E) is rebuilt in 3D from OpenStreetMap and streamed around the player.

```
pipeline/   Node: OpenStreetMap → baked mesh tiles (.bin.gz) + minimap PNGs → Cloudflare R2   (tested)
unity/      Unity 6 LTS game for Android + iOS (C#, built-in render pipeline, landscape)
web/        Browser prototype (Three.js) — same geometry code, handy for quick demos
store/      Store listing copy, privacy policy, icon, feature graphic
.github/    CI: bake tiles → R2, build Android .aab, build iOS → TestFlight
```

To publish, follow **[PUBLISHING.md](PUBLISHING.md)**.

## Architecture

**All map geometry is built once, offline**, by `web/js/build.js` (shared by the browser prototype and the pipeline):
extruded buildings with OSM heights or type-based defaults, roof slabs and water tanks, road ribbons by class and lanes,
flyovers and the metro viaduct as elevated decks with ramps, parapets and pillars, lakes, rivers/nalas, parks.
`pipeline/src/encode.js` converts each 0.01° tile into Unity's coordinate frame (x east, z north) and writes a compact
binary: int16 positions, int8 normals, RGBA colours, optional UVs, plus building-wall segments for collisions and road
segments (with names and heights) for the HUD, respawning and races. Tiles are gzip-compressed; size depends on how dense the area is.

**The Unity client stays thin**: `TileStreamer` downloads tiles around the car (disk cache → CDN), parses on a worker
thread (`TileParser`), and builds one mesh per material group on the main thread, at most one tile per frame. Flyover
decks get a `MeshCollider` on layer 8 so the car can ray-cast its ride height; building walls go into a 24 m spatial hash
for circle-vs-wall collisions and camera pull-in.

| Script | Role |
|---|---|
| `Game.cs` | Boots everything from an empty scene, state (menu/drive/pause), quality tiers, time of day |
| `TileStreamer.cs` / `TileParser.cs` | Streaming, caching, meshes, spatial queries |
| `Vehicle.cs` | Car and auto-rickshaw models + arcade physics (grip, handbrake drift, boost, gravity off decks) |
| `CameraRig.cs` | Chase / far / bonnet / drone cameras, wall avoidance, menu orbit |
| `Controls.cs` | Multi-touch hold buttons, tilt steering, keyboard |
| `GameUI.cs` / `UIKit.cs` | All UI built in code: menu, races, settings, HUD, heading-up minimap, pause, finish |
| `RaceManager.cs` | Checkpoint races, snapping checkpoints to roads, best times |
| `Landmarks.cs` | Hand-built Charminar (OSM buildings there are skipped by the pipeline) |
| `EngineAudio.cs` | Synthesised engine sound |
| `Editor/BuildScript.cs` | One-click project setup + CI build entry points |

## Status and honest caveats

- **Pipeline**: tested end to end on synthetic data (`cd pipeline && npm test`): it decodes every tile the way the C#
  does and checks that every triangle faces the right way in Unity's coordinate system.
- **Web prototype**: tested in headless Chrome (streaming, driving, flyovers, collisions, night mode, minimap).
- **Unity C#**: compiles with 0 errors and 0 warnings against the Unity 6000.0.85f1 libraries (*C# compile check*
  workflow, runs on every push to `unity/`, no licence needed). It has not yet been run in the editor or on a phone,
  so expect some tuning (camera, controls, lighting) on the first device test.
- **Real map data**: baked successfully on GitHub Actions for the 9 tiles around Charminar (≈9,300 buildings,
  2 MB). Building heights are estimated where OSM has no `height` / `building:levels`; terrain is flat.
- **Race checkpoints and place coordinates** are approximate and snap to the nearest road (within 200 m).

## Local commands
```bash
cd pipeline && npm ci && npm test                       # pipeline self-test
node bake.mjs --place 17.3616,78.4747 --radius 1        # bake 9 tiles around Charminar (needs internet)
cd ../web && npx serve .                                # browser prototype (streams from Overpass)
```

Map data © OpenStreetMap contributors, ODbL. The game must show this credit (it does, on the menu).
