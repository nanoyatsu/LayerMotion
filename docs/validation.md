# v0.1 validation record

## Passed: deterministic runtime tests (Node)

14/14 tests: demo schema; duplicate nodes; grid bounds; parent references/cycles; malformed/unsafe IDs and numeric references; affine composition and inversion; UV grid; warp endpoint behavior; clip interpolation; parameter clamp and inheritance; motion completion; spring stability (including interrupted large frame time); transformed hit ellipses; reset; Canvas2D triangle mapping.

## Observed: managed cloud Chrome preview

The actual standalone HTML loaded in Chrome. The cloud browser's WebGL context request returned null; after adding a Canvas2D fallback, it rendered 19 drawable PNG layers and displayed ~59–60 fps during interactive observation. This is the demo readout, not an external performance benchmark.

- Pointer moved off center: look ~0.86, ear follow −0.29, scarf follow −0.23 at one sampled frame; the screenshot showed head/eye changes.
- Clicking the face triggered the greeting; visible smile and arm motion changed. Scarf drag and release changed the tug parameter transiently; screenshot showed flutter and the parameter returning toward neutral. Initial Canvas2D triangle seams were observed and refined; follow-up screenshot showed substantially cleaner warped ear and scarf artwork.
- The UI exported a JSON file. Independently parsed the downloaded file: 304,467 bytes, 19 drawable-layer image references, all embedded as PNG data URLs.
- **Browser roundtrip passed:** imported the exact 304,467-byte file through the file chooser. The runtime rebuilt all controls, rendered 19 drawable layers, and displayed a 24-node recipe with all image references embedded. A subsequent face tap visibly triggered the greeting (smile and arm gesture). The exported JSON independently passed the runtime validator (24 nodes, 19 drawable layers).
- Real WebGL draw and mobile touch/layout have not yet been verified. Desktop screenshots and on-screen QA used Canvas2D, not WebGL. Optional `tests/browser_test.py` is a reproducible acceptance test for an environment with Chromium/Playwright; it was not completed on this cloud because Chromium binary/dependency download was unavailable.

The original character art is deliberately simple to exercise layer transforms; it is not a benchmark for production anime portrait quality. The code and assets are prototype review materials. This record describes observed behavior, not a general compatibility guarantee.

## v0.2 resource budget verification

- 19 Node unit tests passed, including 600 and 1,200 nodes, a 12,000-node host-configured deep parent chain, cycle/missing parent handling, all-loaded mesh/texture/encoded-image budgets, and rollback/disposal behavior.
- `tests/budget-browser.mjs` uses Node 22+ and local Chromium via CDP (set `CHROMIUM_PATH`). Tested the actual standalone HTML in desktop headless Chrome, WebGL with ANGLE/SwiftShader and forced Canvas2D. Original 24-node / 19-layer demo loaded; a synthetic 320-node model with 300 visible 4×4 PNGs rendered non-transparent pixels with no reported WebGL error. A 1,120-node model was rejected at default 1,024 and accepted with a host override. Low node/texture budgets rejected the replacement while preserving the active runtime, on both backends.
- This is a correctness test, not a production FPS benchmark, mobile hardware validation, or proof of memory capacity for large real art. Actual memory includes browser/GPU overhead. Device size limits and normal image restrictions still apply.
