---
name: autospine
description: Rig and animate a Spine 4.0 character or prop with the AutoSpine engine — bones, meshes, weights, IK, idle/loop or one-shot motion (entry, win, exit), a review video and handover notes — and compare it with the artist's version. Use when someone asks to 綁骨、做 Spine 動畫、做 idle／呼吸／進場／勝利動畫、自動建骨架網格權重, gives a .spine or Spine JSON with images to animate, or wants an automatic build checked against a hand-made .spine, or a Spine file checked against Cocos/Unity game delivery rules (交付規範、骨頭數上限、root/Actor、遮罩、命名).
---

# AutoSpine

AutoSpine turns an images-only Spine file plus a short brief into an editable Spine 4.0 project: bones, meshes, weights, constraints and sparse keyframed motion, a review video and handover notes. You run the engine; the requester only gives the brief, watches the video and says what to change. Reply in the requester's language.

## 1. Find the engine

Use whichever is available, in this order:

1. **MCP tools named `autospine_*`** (Claude Code, Cowork on the requester's computer, Codex). Their file tools read and write only inside their workspace (`autospine_get_status` reports it; default `~/AutoSpine`), so use them for in-memory work and for projects kept there. For a project folder anywhere else, use the command line for every file step.
2. **The bundled command line**, everywhere else or when a tool you need is missing:

   ```text
   node <skill>/scripts/autospine.mjs <command> ...
   ```

   `<skill>` is this skill's folder: `${CLAUDE_SKILL_DIR}` in Claude, otherwise the folder this SKILL.md was read from. It needs only Node.js 22.12 or later (`node --version`); there is nothing to install. The command line has no workspace limit; the folder rules below still apply.

**Check the MCP server's version** before you use its tools: compare `version` from `autospine_get_status` with `node <skill>/scripts/autospine.mjs --version`. The host keeps an MCP server running until it reconnects, so after a plugin update the old server may still answer with the old engine (its builds differ); a server from before 0.5.7 has no `version` at all. If they differ, ask the requester to reconnect the AutoSpine MCP server (Claude Code: `/mcp`, or a new session; Codex: restart it) and use the command line until then. Every build also writes the engine that made it as `engineVersion` in `build-record.json`.

Run the engine where the files are. If you reach the requester's files only through a file bridge (a cloud session linked to their computer), copy the inputs into your own working folder, run there, and copy the outputs back to a new folder beside the inputs.

Check the install once when it is new or failing: copy `<skill>/assets/example/` to a new folder under `~/AutoSpine/` and run `lint-plan plan.json` then `build-character plan.json build`. It must print a summary with `"bones":20` and `"setupDeviationPx"` below 0.5.

The references and the user guide write commands as `node <skill>/scripts/autospine.mjs`; MCP tool names are given beside them in [the plan runbook](references/character-plan.md).

### Delegating steps (Claude Code)

Where the host offers the plugin's subagents (ADR-055), hand them the steps whose output is long and keep the judgment in the main session: the brief, the plan, the Layout poses, what to change and what to tell the requester. Each subagent sees only its brief, so give it `<skill>` (this folder's absolute path), the project folder and the plan version, and nothing it should not be anchored on. The host lists them with the plugin's prefix, `autospine:autospine-build-qa` and so on.

| Subagent                    | Model  | Use it for                                                                                                                                                                                                                                                    |
| --------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `autospine-intake`          | haiku  | section 3: `init-project`, Spine export, image copy, `strip-images`                                                                                                                                                                                           |
| `autospine-reference-scout` | haiku  | the reference library lookup before Layout (read-only)                                                                                                                                                                                                        |
| `autospine-build-qa`        | sonnet | `lint-plan`, `build-character`, `compare-video`, `compare-reference`; it cannot edit plans, so a failed row comes back as a report                                                                                                                            |
| `autospine-visual-reviewer` | opus   | the self-review at each stage; give it the files and the intent, not your verdict                                                                                                                                                                             |
| `autospine-codex-reviewer`  | Codex  | a second opinion from OpenAI Codex, read-only, only when the requester asked for it or enabled it in their instructions: it sends the brief and the named files to OpenAI. `CODEX_UNAVAILABLE` means no Codex CLI; use `autospine-visual-reviewer` and say so |

Do a step yourself when it is a command or two, when the subagents are not offered (Codex, Cowork without them), or when the next step needs its full output. A subagent's report is not proof: check the build record or the report file it names before you tell the requester a result. Separate characters in a batch are separate projects (ADR-031): run them as separate sessions, not subagents.

## 2. Take the brief

Ask only for what is missing, in one message:

- The Spine file: a `.spine` project with its image folder, or its JSON export with that folder. Which skeleton if there are several.
- Each animation: name, length in seconds or frames, loop or one-shot (entry, exit, win).
- If the setup stacks several pose sets: which set this animation uses, and a picture of that pose.
- Hands: holding a prop, or resting on a table or forehead. How large props (trees, flags) should sway.
- Blinks (which frames), eye looks.
- **One-shots:** a few key-pose pictures (storyboard or reference-video frames) labelled with frame numbers, start and end included, e.g. `0, 8, 14, 44, 60`. A name alone only guesses the motion ("win" may become a jump). Expressions and mesh deforms are not fitted from pictures.
- A reference video of the motion, if there is one (the artist's render, another project's export, a generated clip): on a single-colour background, starting at the animation's frame 0, or say the second it starts. Every build is then checked against it.
- An artist version to compare with, if one exists. Comparing is optional.
- Where to put the result.

Without a brief, the defaults are a light breath for characters and a small sway for props.

## 3. The project folder

The project folder is where the result goes: the folder the requester named, otherwise `AutoSpine/<animation>/` beside their `.spine` file (one folder per character project; several animations share one). Its top level holds only what the requester uses; every working file goes in `_work/` inside it, in this layout:

```text
<project folder>/
  <Name>.spine        delivered project          (written by deliver)
  <Name>.mp4          review video               (written by deliver)
  <Name>-vs-reference.mp4   reference | build | difference, when the plan has a reference video (written by deliver)
  images/             images the project draws   (written by deliver)
  _work/
    delivery.json     the delivered project's hash, to tell later edits in Spine (written by deliver)
    input/            export of their .spine, artist.json, imagesOnly.json, images/, reference pictures and videos
    plans/            plan-01.json, plan-02.json, ... one file per version; the highest is current
    builds/           build-01, build-02, ... one per build (old deliveries move into the build folder)
    checks/           comparisons, pose and key-pose fits, optimiser state, your own test videos
    notes/            anything else you must write: notes, and a script only when no command does the job
```

- Create the layout first with `node <skill>/scripts/autospine.mjs init-project "<project folder>"`. Never write a working file at the top level, and do not leave files outside this layout.
- Prefer editing the plan over writing helper scripts. Save each change as the next `plans/plan-NN.json`; never overwrite an older version.
- Plan paths are relative to the plan file: `"source": { "imagesOnly": "../input/imagesOnly.json", "images": "../input/images" }`.
- Every build and comparison goes into a new folder; the engine refuses existing ones.
- Never write into the requester's original art folders, and never touch a Spine project that is open with unsaved edits.

A `.spine` project is exported to JSON with the Spine 4.0.64 command line (`Spine.com` on Windows, usually `C:\Program Files\Spine\Spine.com`; `/Applications/Spine.app/Contents/MacOS/Spine` on macOS):

```text
"<Spine.com>" -u 4.0.64 -i <their.spine> -o <project>/_work/input/export -e <skill>/assets/spine-export-json.json
```

The export holds only `<export>/<skeleton>.json`: Spine writes no images with a JSON export. The art is the project's own image folder, the path in the export's `skeleton.images` (for example `"./image/"`), taken from the `.spine` file's folder when it is relative. Copy that folder to `_work/input/images/`, then `strip-images <export>/<skeleton>.json _work/input/images _work/input/imagesOnly.json`. The folder may hold more than this skeleton draws (thumbnails, archives, other skeletons' images); that does no harm, and `deliver` copies only the images the project draws. If `skeleton.images` is empty or the folder is missing, ask the requester where the images are. If Spine is not installed where you run, ask the requester to export JSON from Spine (File › Export, JSON, nonessential data on) and send it with the image folder.

## 4. Build

Every animation follows [Layout → Blocking → Final, with important poses first](references/pose-first-workflow.md). Before Layout, consult relevant reviewed entries in [the animation reference library](references/animation-knowledge.md) and record source IDs and adaptations. Save a versioned plan, pose sheet, preview and self-review at each stage. Neutralize decorative secondary motion until the main poses and breakdowns work; add curves, overlap and detail in Final. The engine does not enforce these authoring stages automatically. After a stage passes self-review, continue without an extra approval question unless the requester asks for one.

Reviewed image references include key poses, pose sequences, storyboards and gesture/expression sheets. Retrieve them by action and reference form as well as technique. Check creator/provenance labels; a Pinterest collector is not a verified artist credit. Static pose order and arrows do not establish frame timing, speed or a studio's style.

Follow [the plan runbook](references/character-plan.md); the short form:

1. `strip-images <artist.json> _work/input/images _work/input/imagesOnly.json` — keep placements only; the images are the project's image folder copied above, not an `images/` of the export. Check `summary.over2px` is empty.
2. **Write the plan** as `_work/plans/plan-01.json`. Start from a previous character's plan or `<skill>/assets/example/plan.json`. Part names are slot names (`slot#attachment` for non-setup attachments). Lay out the skeleton by the template in [the engine pipeline](references/engine-pipeline.md): every bone from its joint to the next, soft strands and ornaments as chains, mesh every shown part (`meshing: { all: true }`). For horizontal, oblique or mirrored strands, use `chain.near` at the body attachment so the chain grows outward; verify both sides in the bone view. Meshes default to artist wiring, deforming parts too (ADR-041: hull count from the outline and the weighting bones): give `hullVertices` / `interiorVertices` only where a part folds, and `density: "fine"` only when B1/B3 fail with fewer. Start motion from the measured priors there, not guesses; the brief and references override them. The build re-keys every bone timeline with as few keys as play within `motion.keyTolerance` (default 0.25 degree or px).
3. `lint-plan plan.json` (`autospine_lint_character_plan`) until it reports no errors.
4. `build-character plan.json _work/builds/build-01` (`autospine_build_character`). Check `setupDeviationPx` ≤ 0.5 in `build-record.json`.
5. Pose pictures: `fit-pose plan.json _work/builds/build-01 pose.png pose.json` for a rest pose; `fit-pose plan.json _work/builds/build-01 0=f00.png 14=f14.png ... keyposes.json --animation=<name> --zero=0` for one-shot key poses (`autospine_fit_pose`). A rest-pose result is an offset from the fitted build: add its channels to an existing animation `pose`, preserving unspecified values; with no existing pose, use it directly. Key-pose output already includes the plan's existing key poses. Save the next plan and build into a new folder. Pictures with coverage below 0.6 are not used; say which.
6. Check your work with `review-video plan.json <build> [artist.json] _work/checks/check-01.mp4` (or `--reference-video=<video>` to see the reference beside the build) (`autospine_review_video`, needs ffmpeg) when you need to look at it yourself; the requester's video comes from `deliver`.
7. **Reference video**: copy it to `_work/input/` and record it in the plan, `motion.animations[].reference: { "video": "../input/<file>.mp4", "start": <seconds of frame 0> }`. Check a build with `compare-video plan.json <build> _work/checks/video-01 [--animation=<name>]` (`autospine_compare_video` with `videoPath`; needs ffmpeg). It prints V1–V5 as PASS/FAIL with hints and writes `compare.mp4` and `report.json` per animation; exit 2 means not passed. A V5 hint "squashed to … of its own width on frames a-b" or "turns over through a line" means a part is flattened to a line on screen (ADR-045); where the reference hides that part, hiding it (attachment off) is the change to propose. A hint "drawn mirrored (left-right) in the reference on frames a-b" means the reference turns those parts the other way (their mirror image matches clearly better; a part that is only redrawn, such as an expression or a deform, is not reported); tell the requester, and if they want it, add `motion.animations[].mirror: { bone, keep, frames: [[a, b]] }` (ADR-035: usually the base, keeping the head). It needs a single-colour background (`CLI_VIDEO` otherwise) and the reference starting at frame 0 (`--start` skips a lead-in).
   - **To follow the video** (the requester asks for it; not for a generated clip that redraws the figure): `fit-video plan.json <build> _work/checks/fit-01 [--animation=<name>]` (`autospine_fit_video` with `videoPath`; ADR-036). It needs `qa.view` and `motion.fps`; fit the rest pose from the video's frame 0 first. The hint "frame 0 of the video draws N% of the matched parts ... more than 1.5% of the figure height from the build's frame 0" means that rest pose is off (a quarter of the parts by area or more); `summary.json` `zero.shifted` is that share, and `zero.largestOffset` the largest single bone offset on frame 0, usually the matching's own error on a look-alike part (a finger), which the zero frame takes off. It fits every frame over the plan without its guessed main motion, following each part from the frame before in both directions (ADR-039), folds a loop onto the period the video repeats with, keys sparse key poses (a bone that trails the bone it hangs from keeps that lag as `keyposeLag`, ADR-040), and builds and compares up to 3 rounds; `best/` holds the round with the lowest penalty and `best/plan.json` is the plan to continue from (copy it to `_work/plans/`). Exit 2 means no round passed, or a refusal before fitting (frame 0 covers under 0.6: another pose set or other art). Or set `reference.use: "fit"` and `deliver` fits first. Report the rounds, the period and stretch, the keys against the prior and every hint (parts not fitted: expressions, mesh deforms, scale, parts the video redraws; bones the forward and backward tracks disagree on) and the bones kept timed off their parents (`keys.lag`, in the handover notes as `head` 比 `spine` 晚 N 幀). For a run that must not see the artist's Spine file, keep the images and the video in their own folder and report `summary.json` `inputs`. The result is **reference-fitted**, not blind.
8. With an artist version: `compare-reference plan.json <build> artist.json _work/checks/compare-01 [--animation=<name>]` (`autospine_compare_reference`). The full export of the artist's project works as it is: the plan's animations it also has are compared, and the first lines (`artistOnly`, `planOnly`) say which were left out. If D1/D2 fail, `optimize-motion plan.json artist.json _work/checks/opt --budget=150` (`autospine_optimize_motion`; exit 3 means run it again to resume), then build with `--params=_work/checks/opt/best-params.json`.
9. Several animations of one character: plan them apart if easier, then `merge-plans _work/plans/plan-NN.json plan-a.json plan-b.json ...` (`autospine_merge_plans`) and build once, so the artist gets **one project per character**.

When a step fails, read its error code and fix the plan; the [pitfalls list](references/character-plan.md#pitfalls-seen-so-far) covers the common ones. Do not edit the engine's output JSON by hand.

Use CLI `check-video-fit` to inspect frame 0 without starting dense fitting. Complete and review Layout anchors before dense motion fitting, and review its proposed breakdowns during Blocking. Before fitting motion, read `first-frame.json`: coverage is based on unique visible sampled picture pixels; `unobserved` layers are not fitted. `CLI_FIT_REST_POSE` means compose the fitted offsets with the existing rest pose, rebuild and check again. `CLI_FIT_RIG` means correct joints, weights or part ownership first. Never lower the limits or ignore a visible problem part to continue. A ready preflight is not animation acceptance. Check `<part>:direction` for every chain in `build-record.json`; ambiguous or unverified roots need review in Spine.

## 5. Deliver

When the requester explicitly authorizes using an existing artist rig, follow [existing rig motion](references/existing-rig-motion.md): retain the static bones/meshes/weights/constraints with `prepare-rig`, author new motion from the supplied reference, then `apply-rig-motion`. Do not rebuild that binding with `build-character`, reuse old animation keys, or claim this route is automatic rigging. The two commands preserve/apply supplied data; they are not an automatic video-to-motion command.

Deliver with the command line (the MCP tools cannot write outside their workspace):

```text
node <skill>/scripts/autospine.mjs deliver _work/plans/plan-NN.json _work/builds/build-NN "<project folder>" [_work/input/artist.json] --name=<Name>
```

- It writes `<Name>.spine`, `images/` (only the images the project draws, `imageFiles` of them) and `<Name>.mp4` at the top of the project folder, and `<Name>-vs-reference.mp4` (`<Name>-<animation>-vs-reference.mp4` with several animations) for every animation whose plan names a reference video; nothing else. The project points at that `images/`, so the folder opens anywhere. The video plays every animation as wireframe, bones, then plain motion; artist | AutoSpine side by side when an artist file is given.
- Use `--name` for a readable file name such as `RedRobedReindeer`; one project per character holds every animation. `--images=<folder>` takes the art from another folder than the plan's `source.images`; a missing image stops with `CLI_DELIVER_IMAGES` before anything is written to the project folder.
- Spine's command line is found at the standard install path, or pass `--spine=<path>`. Without Spine it delivers `<Name>.json` instead, for Spine › Import Data; say so.
- The project is a Spine 4.0.64 project unless the requester works in another editor: then add `--spine-version=4.2` (or `4.1`, `3.8`, or an exact `4.2.43`). The launcher fetches that editor the first time. The delivery (and the JSON without Spine) is laid out for that editor (ADR-046): a 4.1 or later editor given 4.0 data drops every deform key and a kept bone's `noScaleOrReflection`; 3.8 gets its own layout (ADR-047) and stops with `SPINE_38_UNSUPPORTED` on what it cannot hold (split translate or scale keys, separate alpha). Tell the requester that 4.0 cannot open a 4.1 or later project again.
- **For a game runtime** (the project goes into Cocos Creator or Unity, not only to an artist): add `--target=cocos|unity|unity-4.1` and `--kind=<type>` (`character`, `symbol-high`, `bigwin`, ...; `--large-board` for more than 25 symbols). It delivers with that runtime's editor (3.8.99, 4.0.56, 4.1.24) unless `--spine-version` is given, puts an `Actor` bone under the root without moving anything, and reports `check` against [the delivery conventions](references/delivery-conventions.md) (ADR-053). Ask which runtime and kind when the brief says the file goes into a game; never guess the kind's limits.
- Delivering again needs `--replace`; the previous project and video move into that build's folder. If it stops with `CLI_DELIVER_EDITED`, the project's bytes differ from the hash recorded when it was delivered (`_work/delivery.json`; a 0.5.7–0.5.8 delivery kept it as `.autospine-delivery.json` beside the project, which the next delivery moves): the requester has saved it in Spine since. Ask before passing `--force`, because their hand edits would be replaced. `strayImages` lists images in `images/` the project no longer draws (left by an earlier delivery); they are kept, so mention them and let the requester remove them.
- With reference videos, its output has `reference` (pass, `rows` and `hints` per animation, and the `report` path). `referenceError` means the comparison could not run (missing video, no plain background); the delivery still happened, so say why it was not checked. `--no-reference` skips it. With `use: "fit"` animations, `fitted` lists each fit (pass, best round, folder) and the delivery is that best build; `fitError` means a fit could not run and the build as given was delivered: say why.
- `deliver` reports anything else at the top of the project folder as `stray`. Move each into `_work/notes/` (or the folder it belongs in) before you finish: only `<Name>.spine`, `<Name>.mp4`, the `-vs-reference.mp4` videos, `images/` and `_work/` stay at the top level. A reference video the requester left at the top level is theirs: leave it.

Then tell the requester, in the chat (not as files):

- Where the project and the video are, and what to look at in the video. `_work/` can be deleted once the character is final; it is only needed to change it again (with it goes the delivery record, so a later delivery tells hand edits by the files' times only).
- The rig in a few lines from `HANDOVER.md` in the build folder: bones by role (blue main, red control, orange face followers, green chains), constraints, what each animation keys. Offer the full notes if they want them.
- With a reference video, the V1–V5 results as PASS/FAIL lines (V1 outline, V2 each part's position, V3 whole-figure timing and size, V4 loop seam, V5 parts squashed to a line), the `hints` in plain words, and the comparison video to watch. **When a row fails, only report it**: say what differs and what could be changed, and let the requester decide. Do not change the plan and rebuild on your own because of a failed row; only a fit the requester asked for (`fit-video`, `use: "fit"`) rebuilds by itself, within its rounds. Numbers that pass still need the video.
- With an artist version, the A–D results as PASS/FAIL lines (A placement and loops, B mesh folds and seams, C parts that should move, D timing and size against the artist). All PASS only means the numbers are close; the video decides. Results tuned against the artist are **benchmark-tuned**, not blind.
- With `--target`, the `check` rows grouped by rule id with what to change, errors first, and what it cannot check (triangles inside a mask, peak triangles, real draw calls, texture budget, the images themselves).

Then ask what to change. Feedback such as "the cane should follow the hand" or "sway the tree more" goes into the plan; save the next plan version, build into the next `builds/` folder and deliver again with `--replace`. Hand edits in Spine are not written back to the plan, so the last 5–10 % of polishing is done in Spine after the plan is final.

**Fewer keys for editing** (精簡 Key; any Spine 4.0 project, artist or AutoSpine; ADR-044): `node <skill>/scripts/autospine.mjs reduce-keys "<project>.spine" "<new folder>"` (`autospine_reduce_keys` on workspace JSON, without the editor check). It writes `fidelity/` (保真精簡: the fewest original keys, refitted Beziers) and `posable/` (可編修姿勢: main bones on shared pose frames on whole frames, follow parts on their own turns), each with a `.spine` imported by the editor, its re-export and `key-report.json`, plus `preview.mp4` (original | both) and `key-reduction-report.html`. Each mode has its own world-vertex limit (default 0.1 % / 0.3 % of the skeleton height, RMS 0.03 % / 0.1 %; `--fidelity-max=`, `--posable-max=` px): set it from the project's scale and say why; never raise it to delete more. Report per mode keys before → after and how many came from constant "key all" channels, max/RMS error with the worst frame and part, keys added back and fallbacks, follow lag, contacts, seams and the editor round trip, and list what was not checked. `--lock=<anim>::<timeline>@<s>` keeps keys; `--baseline=<earlier source JSON>` re-reduces an edited result without compounding. For plan builds, `motion.keyReduction: { "mode": "posable" }` does it on every rebuild. The source file is never written.

**Check a file for a game runtime** (交付規範檢查; any Spine 3.8/4.x project, artist or AutoSpine; ADR-053): `node <skill>/scripts/autospine.mjs check-delivery "<project>.spine" --target=cocos|unity|unity-4.1 --kind=<type> [--large-board] [--export=<export folder>] [--folder=<item folder>|--no-folder]` (`autospine_check_delivery` on workspace JSON; exit 2 when not passed). The `.spine` is exported with the target's editor; one that editor cannot open fails V1 with the version it was made in. `--export` also checks the `.skel`/`.atlas` files and pages. For a `.spine` the folder it sits in is checked too (ADR-054): F1 `.psd` (not PSB, ≤ 2 GB) and `Images`/`Previews` (.mp4)/`Export` beside each `.spine`, F2 image names and images no attachment draws, F3 even static symbol sizes, F4–F5 loading and lobby icon (`--kind=icon`) file names and sizes; its `Export` folder is checked as the export when `--export` is not given. Pass the item folder with `--folder` when it is above the `.spine`, or for a JSON. Report errors first, each with its rule id, where and how to fix it in Spine's own terms; then warnings; then what needs the Metrics view or a look at the images ([delivery conventions](references/delivery-conventions.md) lists the manual rules). It reads only; never edit the requester's file to make it pass.

**Export skeletons in groups, one atlas per group** (分組匯出、一組一份圖集; ADR-058): when the game loads several skeletons together and wants one atlas per group (symbols of a reel set, a feature's wilds), and the groups are written in a groups file (`export-groups.json`: `target`, the Spine export `preset`, `groups` with `name`, `atlas`, `skeletons`, `maxPages`, and `keep` for attachments the game shows by code). Each skeleton is its own `.spine` (one skeleton each, named after the file). Run `node <skill>/scripts/autospine.mjs export-grouped "<folder of the .spine files>" "<new export folder>" --groups="<export-groups.json>"` instead of Spine's own export, which packs either one atlas for all skeletons or one per skeleton. It first exports each project to JSON and **stops without exporting** (G5) when an attachment that no skin shows, in the setup pose or any animation, is still ticked for export; it lists skeleton, skin, slot and attachment. Tell the requester to untick Export on those in Spine, or add the ones the game switches by code to `keep`; never patch the `.spine`. Then it writes each skeleton's binary from its own project and one atlas per group with Spine's packer (region names unchanged, an image two groups draw goes into both, the preset's padding, size and pma), and checks the result: G2 an image a skeleton draws missing from its group's atlas, G3 an image in an atlas that no skeleton of the group draws (another group's), G4 more pages than `maxPages` (reported, never scaled), G1 sources and files, E1–E3. `<export folder>.report.json` beside the output lists pages, shared images, output hashes and the source hashes before and after (unchanged). To check an existing grouped export: `check-delivery "<folder of the .spine files>" --groups="<export-groups.json>" --target=<runtime> --export="<export folder>"` (G1–G5 and E1–E3; the per-skeleton conventions still come from `check-delivery <project>.spine`). Exit 2 when not passed.

## 6. Limits

- Expressions (a smile to a closed mouth) are not generated or fitted. A shape the art lacks can be keyed by hand as control-point mesh deforms (`motion.deforms`, with `meshing.parts` for vertex counts; ADR-037), or drawn and swapped (ADR-027). Colours are not checked automatically.
- Mesh deforms, scaling and hands moved off their arms are not fitted from pictures.
- Numeric acceptance is not artist approval; the editor round trip and an artist's review stay separate.

## References

Read only what the current step needs:

- [User guide (中文)](references/user-guide.md) — what the requester sees and can ask for.
- [Plan runbook and plan reference](references/character-plan.md) — every plan block, commands, pitfalls.
- [Engine pipeline](references/engine-pipeline.md) — skeleton template, meshes, weights, motion priors.
- [Rig and deformation rules](references/rig-deformation.md), [controls and animation rules](references/controls-animation.md), [production workflow and capability map](references/production-workflow.md).
- [MCP tools](references/mcp-tools.md) — every `autospine_*` tool and its limits.
- [Delivery conventions (中文)](references/delivery-conventions.md) — game-runtime versions, names, root and Actor, masks, limits per kind, export settings, item folders and loading/icon files, grouped atlas export (ADR-053, ADR-054, ADR-058).
- [Spine application knowledge](references/spine-application-knowledge.md), [tutorial engineering notes](references/spine-tutorial-notes.md).
- `references/adr/` — why each engine rule exists (ADR-017 plans, ADR-024 rest pose, ADR-031 one project per character, ADR-033 key poses, ADR-034 reference-video acceptance, ADR-055 subagents and the Codex reviewer).
