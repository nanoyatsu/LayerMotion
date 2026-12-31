# Model recipe v1

A JSON object in scene-pixel coordinates, origin top-left, y down. Angles are clockwise degrees. This is a native LayerMotion format, not a Cubism-compatible schema. `validateModel()` in the runtime is authoritative for supported fields and bounds. Keep the image alpha channel; all positions are local to the parent except the root.

```json
{
  "version": 1,
  "name": "Example",
  "width": 640,
  "height": 800,
  "parameters": {
    "look": {"min": -1, "max": 1, "default": 0, "response": 12},
    "hairFollow": {"min": -1, "max": 1, "default": 0, "response": 10}
  },
  "nodes": [
    {"id": "head", "x": 320, "y": 240,
     "bindings": [{"param": "look", "target": "rotation", "amount": 12}]},
    {"id": "hair", "parent": "head", "x": 30, "y": -30,
     "image": "assets/hair.png", "order": 15,
     "rect": {"x": -40, "y": -10, "w": 80, "h": 160}, "grid": [6, 12],
     "warps": [{"param": "hairFollow", "axis": "v", "start": 0, "end": 1,
                "power": 1.4, "dx": 35, "dy": 0}],
     "hit": {"type": "ellipse", "x": 0, "y": 60, "rx": 30, "ry": 70}}
  ],
  "springs": [{"source":"look","target":"hairFollow","amount":-0.8,"stiffness":80,"damping":10}],
  "motions": {"sway":{"duration":2,"loop":true,"tracks":{"look":[[0,0],[1,1],[2,0]]}}}
}
```

## Parameters

Each ID must be unique and contain alphanumeric/underscore/hyphen characters (starting with an ASCII letter). `min < max`; `default` is within the range. `response` in 0..60 is exponential response speed (zero/absent means immediate time-step target). `setParameter(id, value)` clamps to the range. Spring targets are driven by their spring instead of direct animation. For the most straightforward AI rigs, use 0 as neutral or explicitly account for the parameter default.

## Nodes

All nodes have unique `id`, optional `parent`, `x`,`y` (pivot position, default 0), `rotation` (default 0), `scaleX`,`scaleY` (default 1), `opacity` (default 1) and `order` (default 0). Groups without an image are transforms only. Children inherit their parent's affine transform and opacity. `image` is an asset path resolved by the host, or a supported embedded PNG data URL. `rect` is the drawing rectangle relative to the pivot; image origin and alpha are preserved. `grid` specifies x/y subdivision counts (1–32). Layers render in ascending `order`, ties use model order.

- `bindings`: array of `{param,target,amount}`. For each binding the target field receives `parameter × amount` in addition to its base node value. Valid target fields: x, y, rotation, scaleX, scaleY, opacity. Opacity is clamped to 0..1.
- `warps`: array of `{param,dx,dy,axis,start,end,power}`. Grid vertex displacement is the current parameter times `dx/dy` times a smoothstep envelope raised to `power`. Axis `u`/`v` means normalized texture width/height, `center` means peak at horizontal center. `start` and `end` may be reversed (e.g. root at top vs bottom). Each displacement is local to the image node then inherits world transforms.
- `hit`: node-local ellipse `{type:"ellipse",x,y,rx,ry}`. The topmost matching node wins after inverse affine transformation. This is an explicit approximate interaction region; **not** an exact alpha mask or warped mesh collision test. A custom application may define its own hit rules.

## Motions and physics

`motions` is an object keyed by clip ID. Each clip has `duration` in seconds, optional `loop`, and `tracks` mapping parameter IDs to strictly time-increasing `[seconds,value]` pairs. Smoothstep interpolation between keys, optional fade in/out. Active clips combine in play order; later clips blend over earlier ones for overlapping tracks. Use `play(id,{loop,fade})`, `stop(id,fade)`, `reset()`.

`springs` is an array of scalar damped spring drivers. `source` is a parameter, `target` is another parameter, `amount` scales source displacement from its default, `stiffness` and `damping` are bounded coefficients. Integration uses 1/120 s substeps and clamps frame time to 0.05 s to avoid large updates when a browser tab is suspended. Targets are range-clamped; unique targets and no spring-to-spring chains in v1.

## AI instructions for a new character

Supply the reference design, named transparent part files, scene dimensions, exact pivots and occlusion diagram. Ask the agent to produce the JSON plus PNGs, then validate the recipe with the runtime, inspect neutral and every parameter endpoint before testing combined pose. Keep the game logic separate (on tap/drag, drive bounded parameters and motions). A JSON-only model can be imported with matching PNGs; portable export embeds the PNG blobs in JSON. Do not put scripts, user identities, access tokens, absolute computer paths or unsupported links in recipes.


## Host resource policy

Model version 1 is unchanged. Host JavaScript may supply `limits` to `LayerMotion.create(canvas, model, {limits})`, or pass overrides as the second argument to `validateModel(model, limits)` / `new Animator(model, limits)`. Omitted keys use `DEFAULT_LIMITS`. All values must be positive safe integers. Unknown keys are rejected. The recipe cannot raise this budget by including its own `limits` key.

`getBudgetUsage()` reports total and visible layer/mesh counts, decoded RGBA texture estimate and estimated visible draw calls, plus the effective limit values. The loader checks total mesh and drawable counts before allocating render resources, then accumulates texture bytes during image load and disposes a failed new runtime. This estimate is per loaded layer, not measured VRAM. See README for defaults and remaining per-image restrictions.
