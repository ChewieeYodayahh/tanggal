# Graph Report - tanggal  (2026-12-26)

## Corpus Check
- 22 files · ~10,258 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 5 file(s) not represented in the graph (top: (none) 2, .woff2 2, .ico 1)

## Summary
- 294 nodes · 507 edges · 18 communities (13 shown, 5 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 9 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `77de64fa`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- video.rs
- app.js
- main.rs
- engine.rs
- window.mjs
- bundle
- windows
- with
- package.json
- Tanggal
- pull_request_template.md
- Tanggal design
- Tanggal
- REA: how Canva's background remover behaves
- tanggal
- cutout.rs

## God Nodes (most connected - your core abstractions)
1. `Engine` - 16 edges
2. `convert()` - 15 edges
3. `draw()` - 13 edges
4. `bundle` - 11 edges
5. `Result` - 10 edges
6. `Frame` - 10 edges
7. `open()` - 10 edges
8. `save()` - 10 edges
9. `work()` - 10 edges
10. `renderPanel()` - 9 edges

## Surprising Connections (you probably didn't know these)
- `convert()` --calls--> `blur_behind()`  [INFERRED]
  app/src-tauri/src/video.rs → app/src-tauri/src/engine.rs
- `cuts_photos_and_videos()` --calls--> `convert()`  [INFERRED]
  app/src-tauri/tests/cutout.rs → app/src-tauri/src/video.rs
- `cuts_photos_and_videos()` --calls--> `probe()`  [INFERRED]
  app/src-tauri/tests/cutout.rs → app/src-tauri/src/video.rs
- `save_video()` --references--> `Subject`  [EXTRACTED]
  app/src-tauri/src/main.rs → app/src-tauri/src/engine.rs
- `App` --references--> `Engine`  [EXTRACTED]
  app/src-tauri/src/main.rs → app/src-tauri/src/engine.rs

## Import Cycles
- None detected.

## Communities (18 total, 5 thin omitted)

### Community 0 - "video.rs"
Cohesion: 0.09
Nodes (21): Subject, Object, Person, Background, Blur, Color, Image, None (+13 more)

### Community 1 - "app.js"
Cohesion: 0.13
Nodes (43): addFiles(), background, blurred(), build(), camera, canvasOf(), checker, copyOf() (+35 more)

### Community 2 - "main.rs"
Cohesion: 0.11
Nodes (22): App, background(), body(), cancel(), first_frame(), gpu(), header(), local() (+14 more)

### Community 3 - "engine.rs"
Cohesion: 0.12
Nodes (16): blur_behind(), blur_rows(), box_blur(), cut_object(), Engine, Frame, Lookup, lookup() (+8 more)

### Community 4 - "window.mjs"
Cohesion: 0.10
Nodes (12): files, vendor, call(), click(), folder, openWithDriver(), photo, root (+4 more)

### Community 5 - "bundle"
Cohesion: 0.08
Nodes (24): app, security, windows, withGlobalTauri, build, frontendDist, bundle, active (+16 more)

### Community 6 - "windows"
Cohesion: 0.12
Nodes (16): run, jobs, windows, name, on, pull_request, push, permissions (+8 more)

### Community 7 - "with"
Cohesion: 0.12
Nodes (16): GH_TOKEN, TANGGAL_SHOTS, env, if, name, run, uses, with (+8 more)

### Community 8 - "package.json"
Cohesion: 0.17
Nodes (12): devDependencies, @tauri-apps/cli@2.13.1, license, name, private, scripts, build, dev (+4 more)

### Community 9 - "Tanggal"
Cohesion: 0.25
Nodes (7): Commands, Graphify, Known gaps, Layout, Release, Rules, Tanggal

### Community 10 - "pull_request_template.md"
Cohesion: 0.29
Nodes (6): Blockers, Checklist, Dependencies, Description, How it was tested, Notes

### Community 11 - "Tanggal design"
Cohesion: 0.40
Nodes (4): Colors, Rules, Tanggal design, Type

### Community 12 - "Tanggal"
Cohesion: 0.50
Nodes (3): Branches, License, Tanggal

## Knowledge Gaps
- **7 isolated node(s):** `Person`, `Object`, `Blur`, `Color`, `Image` (+2 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 128 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **5 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Engine` connect `engine.rs` to `video.rs`, `main.rs`?**
  _High betweenness centrality (0.023) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `convert()` (e.g. with `blur_behind()` and `.drop()`) actually correct?**
  _`convert()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `Person`, `Object`, `Blur` to the rest of the system?**
  _7 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `video.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.08819345661450925 - nodes in this community are weakly interconnected._
- **Why does `Frame` connect `engine.rs` to `video.rs`, `main.rs`, `cutout.rs`?**
  _High betweenness centrality (0.012) - this node is a cross-community bridge._
- **Should `app.js` be split into smaller, more focused modules?**
  _Cohesion score 0.12790697674418605 - nodes in this community are weakly interconnected._
- **Why does `Subject` connect `video.rs` to `main.rs`, `engine.rs`?**
  _High betweenness centrality (0.011) - this node is a cross-community bridge._