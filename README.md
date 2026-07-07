# WebGL Terrain Explorer

A first-person explorable low-poly landscape written in raw WebGL 1.0, no engine and no libraries. Procedural terrain, trees, houses, boulders, a gradient sky dome, distance fog, and an animated water plane, all generated in JavaScript at load time. Built as a Computer Graphics course project to practice the full pipeline by hand: mesh generation, view and projection matrices, shading models, and shader programs.

## Running it

Open `index.html` in any WebGL-capable browser. No build step, no dependencies. If your browser restricts `file://` pages, serve the folder instead:

```
python3 -m http.server
# then open http://localhost:8000
```

## Controls

| Input | Action |
|---|---|
| W / A / S / D | Move forward / left / back / right, relative to view |
| Space / Shift | Move up / down |
| Mouse (click canvas to lock) | Look around (pitch and yaw) |
| Arrow keys | Pitch and yaw without the mouse |
| Q / E | Roll left / right |
| 1 / 2 / 3 | Wireframe / flat / smooth shading |
| R | Reset camera |
| Esc | Release mouse lock |

The side panel has sliders for all six frustum bounds (left, right, bottom, top, near, far) and movement speed.

## Shading modes

Three modes, sharing the same mesh data:

1. **Wireframe**: triangle edges are expanded into a separate line buffer at mesh build time and drawn with `gl.LINES` in a single color on a dark background.
2. **Flat**: each triangle's three vertices carry the same face normal (cross product of two edges), which gives the faceted low-poly look.
3. **Smooth (Phong)**: per-vertex normals, interpolated and re-normalized per fragment. The lit fragment shader computes ambient + Lambertian diffuse + specular (shininess 24), then blends toward the fog color with distance.

Every mesh keeps five buffers (positions, flat normals, smooth normals, colors, wireframe lines); switching modes just binds a different normal buffer or program. Vertices are fully expanded (non-indexed) so flat shading needs no tricks.

## How the procedural generation works

- **Terrain**: a 40x40 quad grid over a 40-unit square. Vertex height is a sum of three sine/cosine terms at different frequencies (`heightAt` in `scene.js`), so hills are smooth and deterministic with no noise library. Smooth normals come from the analytic height gradient (central differences). Vertex color is picked by height: brown valleys, green midlands, sandy peaks.
- **Trees**: an 8-segment cylinder trunk plus two stacked cones for foliage, with per-tree random height and radius jitter. Six trees at fixed positions, each snapped to the terrain height at its base.
- **Houses**: a box for walls plus a 4-segment cone rotated into a pyramid roof, three of them, also terrain-snapped.
- **Boulders and walls**: three low-res spheres, and four thin boxes along the terrain perimeter.
- **Sky dome**: a large sphere centered on the camera every frame, vertex-colored by a three-band vertical gradient, drawn with depth writes off so it stays behind everything.
- **Water**: a 40x40 grid at a fixed level below the valleys. Vertex heights are recomputed on the CPU each frame from three layered sine waves and re-uploaded with `bufferSubData`; rendered semi-transparent with blending.

## Architecture

| File | Role |
|---|---|
| `index.html` | Canvas, HUD, slider panel, script loading |
| `scene.js` | Everything else: mesh generators, GLSL shader sources, camera, input, render loop |
| `common.js` | Hand-rolled vec3/mat4 math (column-major, `Float32Array`) |
| `initShaders.js` | Shader compile/link helper with error logging |
| `webgl-utils.js` | Context creation fallback chain |

The camera avoids rotation matrices entirely: forward/right/up axes are computed from yaw, pitch, and roll trig directly, and the view matrix is assembled from those basis vectors. Position is clamped inside the boundary walls and held 1.7 units above the terrain height function, so you walk over hills rather than through them.

## Challenges

- **No engine, so every matrix is hand-written.** With no three.js there's nothing to fall back on for the view and projection math. The view matrix is assembled by hand in `getViewMat` from the camera's right/up/forward basis vectors, and the projection comes from `m4frustum` in `common.js`. Getting the signs right took a while, especially the third row (`-forward`) and the translation column, which is the negative dot of each basis vector with the camera position. I pinned down the conventions (yaw+ turns right, pitch+ looks up) in a comment block and made the arrow-key handlers match them exactly so I stopped second-guessing the direction of every rotation.
- **Smooth terrain normals without a normal-averaging pass.** Instead of accumulating and averaging face normals across shared vertices, `genTerrain` computes the normal analytically from the height field: sample `heightAt` at small offsets in x and z, take the central-difference gradient, and build `[-dx, 1, -dz]`. That sidesteps the whole "which triangles touch this vertex" bookkeeping and gives clean Phong shading straight from the same function that sets vertex height.
- **Flat and smooth shading from one mesh.** The faceted look needs per-face normals and Phong needs per-vertex normals, but I didn't want two meshes. Because vertices are fully expanded (non-indexed), `makeMesh` can carry both a `flatN` and a `smoothN` buffer for the same positions. Switching modes in `renderLit` just binds `flatBuf` or `smoothBuf`, no rebuild. It costs memory (three copies of most vertices) but keeps the mode switch to a single buffer bind.
- **Four separate GLSL programs, four sets of state.** Terrain/props (`litProgram`), wireframe (`wireProgram`), the sky dome (`skyProgram`), and water (`waterProgram`) each need their own attributes and render state. The sky has to draw with depth writes off (`gl.depthMask(false)`) and culling disabled so it sits behind everything, and water needs alpha blending plus culling off so both sides show. The fix was to make each render function fully responsible for setting and then restoring its own state (depth mask, cull, blend) so the passes don't leak state into each other.
- **CPU water animation is an allocation trap.** `updateWater` rebuilds the whole 40x40 water surface every frame from three layered sine waves in `waveH`, pushing roughly 19,000 floats into a plain JS array and wrapping it in a fresh `Float32Array` before `bufferSubData`. That per-frame allocation is the obvious cost. I kept it on the CPU for the assignment (it's easy to read and the grid is small), but reused a single `DYNAMIC_DRAW` buffer and only updated its contents rather than recreating the buffer each frame.
- **Procedural trees and houses from primitive generators.** There are no model files, so trees are an 8-segment `genCylinder` trunk plus two stacked `genCone` foliage layers, and house roofs are a 4-segment cone reused as a square pyramid. Terrain-snapping each object meant calling `heightAt` at its base position and offsetting the model translation, otherwise props float above or sink into the hills. The per-tree `Math.random` jitter on height and radius makes the six trees look less identical.
- **Writing the exhaustive project documentation honestly.** Producing an honest explainer meant flagging what looks like dead code rather than describing it as active: common.js fully implements two matrix-math functions that are never actually called anywhere in scene.js, and a couple of debug toggles are commented out with no explanation of their intended use.

## What I learned

- Building the frustum and view matrices by hand made the perspective divide and the near/far clip planes concrete in a way that calling a library function never did. The six adjustable frustum sliders in the panel came directly out of wanting to see what each `m4frustum` term does.
- A normal matrix is the inverse-transpose of the model-view matrix for a reason: it keeps normals perpendicular to surfaces under non-uniform transforms. `m4normalMatrix` in `common.js` is where that clicked.
- Non-indexed geometry trades memory for simplicity. Carrying separate flat and smooth normal buffers is wasteful, but it removed an entire class of vertex-sharing bugs and made the flat/smooth toggle trivial.
- WebGL is a state machine, and unbalanced state is a silent bug. Forgetting to re-enable `CULL_FACE` or restore `depthMask` after the sky pass produced glitches that only showed up two draw calls later. Setting and restoring state inside each pass is worth the extra lines.
- Analytic normals from a height function are cheaper and cleaner than averaging face normals, as long as the surface comes from a function you can sample. Central differences on `heightAt` were enough.
- Per-frame CPU work shows up fast. Reallocating the water vertex array every frame is fine at 40x40 but wouldn't scale, which is what pushed me to understand why a vertex-shader displacement from a time uniform would be nearly free.

## What I'd do differently

- `scene.js` is a 960-line file holding mesh generation, shaders, camera, input, and rendering. Splitting it into modules would make it navigable.
- Uniform and attribute locations are looked up with `getUniformLocation`/`getAttribLocation` every frame, and the lit pass re-looks-up per program each frame. Caching locations once at init is the obvious fix.
- The water animation rebuilds a JavaScript array of ~19,000 floats and allocates a new `Float32Array` every frame. Displacing vertices in the vertex shader from a time uniform would cost near zero.
- Tree dimensions use `Math.random()`, so the scene differs slightly per reload. A seeded PRNG would make it reproducible.
- Meshes are non-indexed, which simplifies flat shading but roughly triples vertex data. Indexed drawing with a separate flat-shaded copy only where needed would be leaner.
