# Composite scene benchmark

Run from the repository root with Node 24, pnpm and a hardware-accelerated
Chromium desktop. Use a fresh output directory for each invocation. Keep
the display, power settings, browser build, fonts and other GPU load fixed.
Run one browser benchmark at a time.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
node --test scripts/bench/composite/composite.test.mjs
pnpm bench:composite --smoke --out smoke
pnpm bench:composite --out baseline
pnpm bench:composite --renderer webgl --api block --distribution adjacent --out adjacent
pnpm bench:composite --diagnostic --out counters
pnpm bench:composite --matrix --out matrix
```

The smoke subset uses 1,000 owners and eight measured frames on both API
paths and both renderers. Use it to validate setup only. Defaults are 4,000
owners, 200 scattered content updates, 200 measured frames and seed 42.
Each case gets a fresh page at 1280 × 800, DPR 1. The runner bundles the
current checkout with esbuild in production mode. A private export exists
only in this bundle to allow instrumentation. No package build is needed.

## Opt-in 9,000-owner grid

The default, smoke and unfiltered matrix retain their original sizes.
Use `--size 9000` to select the 120 × 75 grid. The first command exercises
the reference case with 200 scattered edits per frame, seed 42, 24 warm-up
frames and 200 measured frames. The second runs the full 118-case matrix
for this size only. Use separate output directories for each run.

```sh
pnpm bench:composite --size 9000 --renderer webgl --api block --out large
pnpm bench:composite --matrix --size 9000 --out large-matrix
pnpm bench:composite --size 9000 --renderer webgl --api block --frames 60 --diagnostic --out large-uploads
```

At 9,000 owners the stride 548 has period 2,250 within a frame, so all
supported counts select distinct owners. The starting ID advances by 47.
In the reference case each ID occurs four to six times in frames 24–223
and two to three times in frames 124–223. Seed affects random selection only.

## Workloads

Use one value per option. With `--matrix`, unspecified dimensions expand
to the 1,000 and 4,000 grids, both renderers and API paths, all applicable scenarios and the
full count × distribution sweep for content. Other scenarios default to
200 scattered IDs. For a short pass through all scenarios use

```sh
pnpm bench:composite --matrix --size 1000 --count 200 --distribution scattered --frames 4 --out controls
pnpm bench:composite --scenario churn --frames 1000 --out sustained
```

- `--size 1000|4000|9000` selects a 40 × 25, 80 × 50 or 120 × 75 grid. Initial scales
  are 0.19, 0.095 and approximately 0.0633. Each owner paints four rounded rectangles, twelve
  ports, four more rounded rectangles and two labels in that order.
- `--renderer canvas|webgl` selects Canvas2D or WebGL2. The runner checks
  CDP acceleration, the active canvas, renderer transitions, context and
  draw counts. It rejects known software devices and any WebGL fallback.
  CDP reports capabilities, without proving acceleration of every Canvas operation.
- `--api store|block` selects direct SceneStore edits with eight z bands
  and twelve named parts, or a registered Block subclass updated through
  Graph.updateEntities (meta.tick). Schematic and detailed levels share
  the complete list. The Block path retains normal component scheduling
  and equality checks. Compare each path against itself.
- `--scenario content|geometry|text|camera` works on both paths. Every case
  pans and zooms. Content animates progress width and a variable-length
  percentage label. Geometry and text isolate those changes. Camera skips edits.
- Store also supports `drag` (move 20% of owners), `styles` (switch prepared
  styles), `raise`, `mixed` (move 20%, raise 10%, edit selected content)
  and `churn` (delete selected owners and insert fresh IDs every frame).
  Drag models position writes without pointer events. Count and distribution
  apply to selected edits, independent of fixed movement and mixed raises.
- `--count 1|20|50|100|200|500` and `--distribution adjacent|scattered|clustered|random`
  select distinct owners. Scattered uses `(47 * frame + stride * index) % size`.
  The 4,000 and 9,000 grids use stride 548.
  The small grid uses stride 137 to avoid duplicates above 250. Clusters
  grow from four equally spaced IDs. Random samples without replacement
  using a per-frame generator with `--seed` (uint32).
- `--frames` sets the measured length (at least two). The counter advances
  through 16 warm-up frames, forced GC, eight more frames, then measurement
  starting at frame 24. Use long runs to expose delayed stalls.

## Strict Canvas image checks

Hardware Canvas2D can produce slightly different pixels across identical
runs, particularly around subpixel circles. Keep the hardware run for
performance and device-specific inspection. For a separate visual check,
use a dedicated software Canvas2D baseline on the same host and fonts.

```sh
pnpm bench:composite --visual-only --size 9000 --smoke --out visual-a
pnpm bench:composite --visual-only --size 9000 --smoke --out visual-b
node scripts/bench/composite/compare.mjs visual-a visual-b
```

This mode disables accelerated 2D canvas in Chromium and checks its CDP
status. It keeps both API paths, detail, paint order, frame sequence and
image checks. It omits timing, memory and lifecycle results. It cannot
be combined with WebGL or diagnostics. Software and hardware images may
differ substantially. The comparator rejects mixed modes. No pixel tolerance
is enabled automatically.

## Paired comparisons

Use two checkouts with the same benchmark code and dependencies. Keep clean
and diagnostic pairs separate. The following shell commands run two pairs in
AB/BA order. Set BASE and CANDIDATE to the two checkout roots, and run from
a fresh results directory. Each invocation must finish before the next starts.

```sh
set -e
out=$PWD
measure() {
  (cd "$1" && pnpm bench:composite --api block --renderer webgl --out "$out/$2")
}
measure "$BASE" A1
measure "$CANDIDATE" B1
measure "$CANDIDATE" B2
measure "$BASE" A2
node "$BASE/scripts/bench/composite/compare.mjs" A1 B1 A2 B2 > pairs.jsonl
```

Pass directories in **pair order** (baseline then candidate), regardless of
execution order. Append more pairs to increase the sample size. Each JSONL
line contains all pairs for one case and baseline/candidate medians of the
steady-window FPS, interval percentiles and slow-frame counts and fractions.
Medians summarize per-run statistics without pooling individual frames.

The comparison requires matching case sets, options, GPU, browser,
`workloadHash` (fixture and selections) and `harnessHash` (runner, page,
instrumentation and metrics). Different builds are expected across A and B.
Each side must retain its own bundle hash across repeats. Regenerate results
that predate these hashes.

The default requires byte-identical PNGs at overview and 1:1. The comparator
verifies the files against their recorded SHA-256 digests. For each mismatch,
it emits the changed pixel count, maximum absolute channel delta, sum of
absolute RGBA deltas and a magenta-on-black mask in a fresh directory.
Use `--diff-dir` to choose an existing parent directory. Inspect these masks
and the originals for changes to order, detail and labels.

To explicitly accept at most one affected pixel, a maximum channel change
of one level out of 255 and a total change of three levels per image, use

```sh
node scripts/bench/composite/compare.mjs baseline candidate --tolerance 1,1,3
```

All three limits must hold. An accepted difference still reports `exact: false`
and writes a mask. A rejected image makes the command exit nonzero. These
samples cover two camera states after the final edit. CI runs deterministic
tests only, including comparison and upload accounting. There is no shared
FPS threshold.

## Reading a case JSON

- `metadata` includes HEAD, dirty status of graph and benchmark sources, bundle digest,
  browser, GPU and feature flags. `initial` records renderer history, device,
  dimensions and wall time through the first populated render on the requested
  renderer. After screenshots the overview is restored. WebGL `replay`
  rebuilds the backend from the store. `replacement` replaces all owners
  using setEntities or store delete/add. Their edit time includes scheduling,
  wall time ends at the first observed redraw, and render time includes settling.
- `first`, `warmup` and `rows` retain the frame sequence. `summary` gives
  all frames and equal first/last halves (middle omitted for odd lengths).
  FPS is 1000 / mean rAF interval in ms. Percentiles use nearest rank.
  over16, over33 and over50 count intervals above 1000/60, 1000/30 and 50 ms.
  over33Fraction is the share above 1000/30 in [0, 1]. editMs covers
  data generation and synchronous changes. renderMs measures layer render.
  Deferred component work can fall outside both. rAF measures scheduling,
  without a GPU fence or physical presentation feedback.
- `memory` gives CDP usedSize and backingStorageSize in bytes after forced
  collection on the empty bundled page, after frame 15 and after measurement.
  Subtract empty separately for retained heap and backing storage. Neither
  includes a measurement of total VRAM, RSS or peak memory.
- WebGL rows include backend encoded primitives, draw calls and logical
  upload writes/bytes (including table textures). `--diagnostic` adds main-thread
  GC trace events with microsecond offsets and durations where available.
  WebGL hooks count element encodes, instance spans and bytes after compaction
  before gap merging (full uploads count the live prefix), DynamicBuffer
  resizes, size-only and data-bearing bufferData calls, CPU buffer writes
  and bytes (bufferSubData and data-bearing bufferData), and copyBufferSubData
  calls and bytes. Repeated bufferData calls can reuse storage. Physical
  allocations are unknown. Capacity tracks the latest size of live GL buffers.
  stagingBytes classifies buffers last specified via COPY_READ_BUFFER,
  workingBytes counts the rest. This target-based estimate can miss staging
  buffers populated via other bindings. Texture and driver overhead are excluded.
  Instrumentation and tracing perturb timing. Use the clean runs for performance claims.

## Visibility experiment

This opt-in suite uses WebGL and a composite Block with 22 primitives.
Every content edit goes through Graph.updateEntities. The workload changes
200 scattered owners per step, including the variable-width percentage.
Seed 42 is recorded. Scattered selection uses a deterministic stride of 548
without a random generator. Choose 4000 (default) or 9000 owners.

The plain profile keeps both original labels. The lod profile adds
minScale 0.125 to both labels for this experiment only. Keep the profile
fixed between implementations. All owners stay in the scene.

### Routes and controls

| Route | Full length | Motion | Schedule |
| --- | ---: | --- | --- |
| tour (default) | 644 | both (default) or camera | Overview, threshold in both directions, fast zoom, Fit, 1:1, pan, jump, offscreen hold, return, hide and reenter |
| tour | 200 | update | Stationary manual overview or 1:1 with `--view detail` |
| waves | 249 | both or camera | 200 overview frames, then 12 cycles of 0.124 → 0.125 → 0.126 → 0.1245 at the origin, then 0.124 |
| hold | 403 | both | 200 overview frames, 0.124, first entry at 0.125, 200 stationary edits at 0.125, then 0.124 |

Camera skips content edits. Both applies edits throughout the route.
Moving overview, near and away phases each use 200 frames with horizontal
motion of 1–32 pixels. Manual overview uses 7.6 / columns. Fit calls
graph.zoomTo("center") and verifies the actual camera against the grid.

### Reproduce a comparison

Use the same benchmark code and environment in the baseline and candidate
checkouts. Run each command once per implementation with a fresh output
directory. Use a single browser at a time. For example, run the following
with side=A in the baseline and side=B in the candidate, using a common
output parent outside both checkouts.

```sh
side=A
out=../results
mkdir -p "$out"
for motion in camera both; do
  for mode in clean diagnostic visual; do
    case "$mode" in
      clean) flag="" ;;
      diagnostic) flag=--diagnostic ;;
      visual) flag=--visual-only ;;
    esac
    pnpm bench:composite --visibility lod --size 9000 --route waves --motion "$motion" $flag --out "$out/$side-$motion-$mode"
  done
done
pnpm bench:composite --visibility lod --size 9000 --route hold --out "$out/$side-hold"
pnpm bench:composite --visibility plain --motion both --out "$out/$side-tour"
pnpm bench:composite --visibility lod --motion update --view detail --out "$out/$side-detail"
```

Use one suite per workload when reporting results together. Supply alternating
baseline and candidate directories, keeping each pair in the same mode.
Append more pairs in the same order for repeats. A mismatch exits nonzero.

```sh
check=scripts/bench/composite/check-visibility.mjs
for motion in camera both; do
  node "$check" --suite \
    "$out/A-$motion-clean" "$out/B-$motion-clean" \
    "$out/A-$motion-diagnostic" "$out/B-$motion-diagnostic" \
    "$out/A-$motion-visual" "$out/B-$motion-visual" || exit 1
done
for key in hold tour detail; do
  node "$check" "$out/A-$key" "$out/B-$key" || exit 1
done
```

A single pair checks only those two runs. Separate invocations cannot
establish that images and timings came from the same implementation.
`--suite` checks two or more pairs and pins both sourceHash and bundleHash
for each side independently across the supplied modes and repeats. It
requires the same workload, protocol and environment throughout. Only the
visual mode may differ in Canvas2D acceleration. The checker reports the
number of pairs per mode and cannot verify omitted runs. Keep each side
in one checkout. Build paths can affect bundleHash even for identical
sources. Rerun a moved build instead of mixing its results into a suite.

The checker accepts only 200 frames per long phase. Custom lengths such
as `--frames 60` are exploratory. Use `--smoke` on both the runner and the
checker for eight-frame phases. Smoke is excluded from final comparisons.
Clean, diagnostic and visual runs must each be paired with the same mode.
The checker reconstructs each trajectory and verifies every pose, frame
index, phase, ordered edit fingerprint (32-bit, IDs and ticks), build and
primitive counts, options, environment, protocol hashes and checkpoint PNGs.
It recomputes summaries from rows and validates the empty and post-run
memory samples, initial WebGL render and full replay, including renderer
history, GL status, visibility, dimensions, timings and scene counts.
The current profile requires one build per edited owner and 22 encoded
primitives per build. A change to scene construction that skips such work
needs its own workload profile with explicit invariants.
The two sides may use different Git revisions, source hashes and bundle hashes.

The runner resolves Git and esbuild from the script checkout, independent
of the launch directory. A Git checkout is required. The sourceHash covers
relative names and file contents in packages/graph and scripts/bench/composite,
including non-ignored untracked files. Keep outputs outside these trees.
The workloadHash and harnessHash identify the scenario and measurement code.
The bundleHash identifies the generated browser script. Record dependency
and display settings separately and keep the checkout stable during a run.

### Interpret visibility.json

- Use clean runs for timings. Steady numbers cover the last half of each
  long phase. In summary.entries, first is the first entry after overview.
  Repeats and their median cover entries 2–12 on waves. Each entry includes
  renderMs (layer render call), toDrawMs (edit start through render return),
  nextDt (the following rAF timestamp interval) and logical uploadBytes.
  These include scheduling or driver waits where applicable. Neither a
  render return nor an rAF timestamp establishes display presentation.
- Diagnostic runs add GL buffer writes, copies, tracing and glyph counts.
  The two main glyph arrays report live instances, slots including holes,
  and CPU capacity. Empty and post-run JS heap and backing values are
  post-GC samples before replay. They exclude peak usage and do not measure
  VRAM. Initial render and replay are recorded separately.
- Visual runs capture the WebGL canvas synchronously at the first render
  of each checkpoint. Canvas2D acceleration is disabled for these runs.
  Ignore their timings. Compare all PNGs against a known good baseline.
  At each entry, the end of hold and origin 1:1 checkpoints, the runner
  reconstructs the latest ticks from the schedule and edits every owner
  again at the visible scale after replay. Adding multiples of 2800 ticks preserves
  percentage and progress geometry. The rebuilt PNG must match exactly.
  At 1:1 a crop also checks the Done label of block 1. Percentages repeat
  modulo 100 and cannot identify every revision. At 0.125 a brightness
  check detects a missing text pass for this palette. Tiny digits cannot
  be decoded reliably, and common rendering defects may affect both images.
