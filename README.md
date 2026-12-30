# LayerMotion (prototype v0.1.0)

A small, dependency-free browser runtime for animating layered 2D illustrations from a JSON recipe. The demo uses original, separately drawn PNG layers. It does **not** read or produce Live2D Cubism files, require Cubism, or claim feature parity.

## Try it

Open the supplied `LayerMotion.html` in a WebGL or Canvas2D-capable browser. It is a standalone, offline HTML demo with all artwork embedded. No account, server, CDN, telemetry, or install is required.

- Move the pointer to follow with eyes/head and spring-driven ears/scarf.
- Tap the face for a greeting; drag the scarf; release to relax.
- Use **Greet**, **Blink**, **Pause idle**, or the parameter sliders.
- Open **Model recipe** to edit the JSON, then **Apply recipe**.
- Export portable JSON containing all PNGs, or import JSON alongside its PNG assets using the file picker.

日本語：透過PNGをパーツに分け、座標・回転軸・メッシュ変形・描画順をJSONで記述して動かす小型エンジンです。HTML単体で動作するデモを用意しました。既存のLive2D形式への対応や自動リグ生成はまだありません。

## Develop

Requirements: recent Node.js (18+), Python 3 (only build/development). No JavaScript dependencies.

```sh
npm test                    # deterministic runtime/math/model tests
npm run build               # dist/LayerMotion.html, fully offline
npm run dev                 # open http://127.0.0.1:3000/
# Or use a static server for the modular source:
npm run serve               # open http://127.0.0.1:8080/demo/
```

Files:

- `src/engine.js`: renderer-independent animator, model validation, affine transforms, grids, warp, motion tracks, spring integration, hit testing; WebGL and Canvas2D renderers.
- `demo/model.json`: human-/AI-editable example recipe (24 total nodes, 19 drawable layers; source of truth).
- `demo/assets/*.png`: transparent parts; `demo/art/*.svg`: original design sources. Run `python3 scripts/make-demo.py` with Inkscape installed to regenerate PNGs.
- `demo/`: HTML UI, CSS and import/export, pointer binding; example interactions are application code, not hard-coded into the engine.
- `docs/model-format.md`: data format and AI workflow; `docs/validation.md`: measured validation and remaining checks.

## Runtime API

```js
import { LayerMotion } from './src/engine.js';
const recipe = await (await fetch('./demo/model.json')).json();
const canvas = document.querySelector('canvas');
const engine = await LayerMotion.create(canvas, recipe, {
  resolveAsset: path => new URL(path, new URL('./demo/', location.href)).href
});
engine.play('idle');
engine.play('blinkCycle');
engine.setParameter('lookX', 0.5);
let last = performance.now();
function frame(now) {
  engine.update((now - last) / 1000);
  last = now;
  engine.render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
// engine.screenToModel(clientX, clientY) converts screen to model coordinates.
// engine.hitTest(x, y) returns topmost configured ellipse ID or null.
// engine.dispose() releases resources when you replace the model.
```

`LayerMotion.create` defaults to WebGL; when unavailable it selects Canvas2D with the same model and animation rules. The Canvas2D fallback draws affine layers directly and warps a subdivided textured grid using triangles. `backend: 'canvas2d'` can force that backend on a fresh canvas. Set canvas backing dimensions for device pixel ratio and call `render()` on each frame; the demo does this automatically. Switching existing canvas context types requires a new canvas.

## Authoring flow for AI-created models

1. Create a coherent reference view and manually or procedurally split it into independent transparent PNG parts. Include overlapped/hidden artwork that could be revealed, not only the visible pixels of the flat image.
2. Assign each layer's parent, pivot, local drawing rectangle and draw order. Maintain a stable neutral pose and use the same coordinate system.
3. Add bounded parameter controls, and test each one independently before combining them. Bind parameters to transforms, or specify grid warps where a rigid transform is insufficient.
4. Define hit ellipses, motion tracks and spring targets. Keep the host game's state, event mapping, and user interface separate from the model recipe.
5. Review neutral, extremes, transitions and silhouette/occlusion in the browser. Export the recipe and images together. The demo exports single portable JSON for ease of transfer.

Make a character-specific rig with this API rather than a model-specific engine. See the detailed schema in `docs/model-format.md`.

## Prototype scope and limitations

The engine offers smooth interpolation, bounded parameters, parent transforms, mesh warp, layer opacity/draw order, ellipse hit tests, and simple fixed-step spring follow. It does **not yet** include editor-grade masking/clipping between parts, automatic segmentation or completion of hidden art, automatic rigging, mesh collision/contact, inverse kinematics, lip-sync input analysis, facial tracking, or a dedicated visual rig editor. The reaction examples are general-purpose UI interactions. Canvas triangle overlap suppresses seam cracks; alpha-edge/intersection artifacts remain possible on complex art. Springs are damped scalar drivers, not cloth/tissue collision simulation. Test on intended hardware and real art before production use.

## Privacy and publishing

The runtime has no network service, analytics, user accounts, or personal machine paths. Demo assets are original vectors/PNGs and carry no third-party character. The preview only handles local model data; an integrator controls asset URLs. The demo restricts nonembedded asset names to relative PNG paths and permits `data:image/png;base64,` assets; it never evaluates recipe code. Use models from trusted sources and enforce aggregate file/texture budgets before accepting general public uploads. Current validation includes numeric bounds, references, parent cycles, parameter ranges, keyframes, and per-image decoded size checks, not a complete hostile-file security boundary.

This is a local review prototype. No publication, remote push, or final distribution license has been selected. See `LICENSE-PROPOSAL.md` before release.
