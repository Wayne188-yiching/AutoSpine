<!-- Generated from docs/adr/ADR-058-grouped-atlas-export.md by tools/build-plugin.mjs. Edit the source, then rebuild. -->

# ADR-058 — grouped atlas export

Status: Accepted (on branch, waiting for review)
Date: 2026-12-02 (plugin version set at merge)
Builds on: ADR-053 (game-runtime delivery), ADR-054 (delivery item folder)

## Context

A game often loads several skeletons together: the symbols of one reel set, the wilds of a feature. The programmers want one atlas per such group, so a group costs one texture set and a skeleton never needs the atlas of another group. Spine 4.0 packs either one atlas for every skeleton of a project (`packTarget: single`) or one per skeleton (`perskeleton`); it has no "these skeletons together". The first project with this rule (a slot game's 11 symbol skeletons in 4 groups) was exported with a script: export each skeleton, import each group's skeletons into a temporary project named after the atlas, pack that project. The rules agreed for it:

1. A groups file says which skeletons share an atlas; one atlas per group (it may take several pages; each group may set a page limit).
2. Region names (the image paths) stay as they are; premultiplied alpha and the other pack settings come from the project's export settings.
3. An image two groups draw goes into both atlases.
4. Every image a skeleton draws is in its own group's atlas: no missing image, and no image of another group in an atlas.
5. An attachment that no skin shows, in the setup pose or any animation, must not be exported. The export stops and lists it; the artist unticks its Export in Spine. The tool never changes a `.spine`.
6. The sources are the skeletons' own `.spine` files, one skeleton each; no merged project is needed.

## Decision

- Groups file (`export-groups.json`, any name), parsed by `parseExportGroups` in `@autospine/spine`:

  ```json
  {
    "target": "unity",
    "preset": {
      "class": "export-binary",
      "extension": ".skel.bytes",
      "packSource": "attachments",
      "packAtlas": { "...": "Spine pack settings" }
    },
    "keep": ["Symbol_Multi/default/HP_Bar/*"],
    "groups": [
      {
        "name": "Normal",
        "atlas": "Game_SYMBOL_Normal",
        "skeletons": ["Symbol", "Symbol_04"],
        "maxPages": 1
      }
    ]
  }
  ```

  - `groups`: `name`, `atlas` (file name without folders: `<atlas><atlasExtension>` and its pages), `skeletons` (each skeleton is in one group only), `maxPages` (optional).
  - `target`: the runtime of ADR-053 (`cocos`, `unity`, `unity-4.1`); it sets the editor version. `--target` overrides it.
  - `preset`: the Spine export settings (class `export-binary`, with `packAtlas`), inline or a path relative to the groups file. The export uses them as they are, but packs by attachments (`packSource: attachments`; another source is refused) and one atlas per temporary project (`packTarget: single`).
  - `keep`: attachments the game shows by code that no animation shows, as `skeleton/skin/slot/attachment` patterns with `*`. Rule 5 lets them through. Empty by default.
  - Other keys (a `note`) are ignored.

- `autospine export-grouped <projects-dir|project.spine...> <new-output-dir> --groups=<file> [--target] [--report] [--spine]` (`exportGroupedFiles` in `packages/cli/src/export-grouped.ts`):
  1. Finds `<skeleton>.spine` for each grouped skeleton in the folder, or takes the listed files (a listed file outside every group is G1). Hashes the sources.
  2. Exports each project to JSON with the target's editor (a project whose skeleton is not named after its file is G1) and checks G5. Any error stops here: nothing is exported, the report lists the rows.
  3. Exports each skeleton's binary from its own project, with the preset and no packing.
  4. For each group, imports the group's JSON (its `skeleton.images` made absolute; only that string changes) into a temporary `<atlas>.spine` and exports it with the preset, which packs `<atlas><atlasExtension>` and its pages. Only the atlas and the pages are kept: the JSON round trip can reorder mesh triangles, so the binaries come from step 3. Output names that two groups would write are refused.
  5. Checks the output with G2-G4 and E1-E3 and hashes the sources again (a change is G1). Writes `<out>.report.json` (groups, pages, per-skeleton pages used, shared images, every output file's sha256, source hashes before and after) and `<out>.spine.log` beside the output folder. Exit code 2 when an error remains.
- `check-delivery <projects-dir|project.spine|skeleton.json...> --groups=<file> --target=... [--export=<dir>]` (`checkGroupedDelivery`): G1 and G5 on the sources; with `--export`, also a binary per skeleton (G1), G2-G4 on the group atlases and E1-E3 on the folder. The per-skeleton conventions (bones, names, limits, F rows) are not repeated: run `check-delivery` on each project for them.
- Rules (`checkExportGroups` in `@autospine/spine`, all errors):
  - G1: sources: a skeleton without a project, a listed project outside every group, a project whose skeleton has another name, a skeleton binary missing from the export, a source changed during the export.
  - G2: a skeleton draws an image its group's atlas does not hold (the row names the atlas that does), or the group's atlas is missing.
  - G3: an atlas holds an image no skeleton of its group draws (the row names the group that draws it, if any).
  - G4: a group has more pages than its `maxPages`.
  - G5: an exported attachment that draws an image (region, mesh, linked mesh; sequences expanded) and that no skin shows. Shown means: the slot's setup attachment, unless the slot is fully transparent and no animation keys its colour; or the name of an attachment key, in any animation. Names resolve in each skin and then in `default`; with skins besides `default`, each of them is a skin the game can set. A shown linked mesh keeps its parent mesh (`skin` default `default`, same slot, `parent`). Bounding boxes, clipping, paths and points draw no image and are left alone. `checkDelivery` (single skeleton, CLI and MCP) reports the same as a warning: without a groups file it is advice.
- An attachment's image is its `path`, else its `name`, else its key in the skin (`attachmentRegions`); the region names of the atlas are the same strings.
- `parseAtlasPages` moves to `@autospine/spine`; `check-delivery` uses it as before.
- The MCP adds no tool: the export needs the Spine editor and the grouped check reads `.spine` projects and export folders, which the MCP does not read. `autospine_check_delivery` reports G5 as a warning through `checkDelivery`.

## Consequences

- An attachment shown only by code is blocked until `keep` names it; the row says what to untick or keep.
- The binaries are byte for byte the editor's own export of each project; the atlases are the editor's packer on the group's attachments, so pages and positions follow Spine's packer, not ours.
- A group whose images do not fit `maxPages` is exported and reported (G4); the tool does not scale images.
- The temporary group project needs the images by absolute path, so the images folder must be reachable from the source project's `skeleton.images`.

## Evidence

- `tests/export-groups.test.ts` (9 tests): groups file problems, image names, G5 shown/unshown cases (setup, keys, transparent setup, skin fallback, linked mesh parent), a clean grouped export with a shared image, G2-G5 rows, the G5 warning of `checkDelivery`, `absoluteImages`, and `checkGroupedDelivery` on JSON sources with an export folder (clean, a list with an ungrouped file and a missing skeleton, an unexported attachment ticked again with an image taken out of an atlas).
- A slot game's 11 symbol projects in 4 groups (Spine 4.0.56, Unity): `export-grouped` took 2 min 13 s; its 11 `.skel.bytes`, 4 atlases and 5 pages are byte for byte the files of the earlier accepted script export (sha256 of all 20 equal); 8 images are in two atlases; missing 0, other groups' images 0, unshown exported 0; the 11 sources hashed the same before and after. `check-delivery --groups --export` on that export passes. On the projects before their unused attachments were unticked, G5 lists 244 attachments, the same 244 (skeleton, skin, slot, attachment) as the script's list. A copy with one attachment's Export ticked again and one region taken out of an atlas gives exactly G5 for that attachment, G2 for the removed region and G2 for the re-ticked attachment's image; `export-grouped` on that copy stops with the G5 row and writes no export folder.
