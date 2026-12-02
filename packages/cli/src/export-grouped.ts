import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import {
  DELIVERY_TARGETS,
  checkExportGroups,
  groupedSkeletons,
  parseAtlasPages,
  parseExportGroups,
  type AtlasPage,
  type DeliveryRow,
  type DeliveryTarget,
  type ExportGroupsCheck,
  type ExportGroupsConfig,
} from "@autospine/spine";
import { runSpine, spineExecutable } from "./character.js";
import { checkExport } from "./delivery.js";
import { exportProject } from "./keys.js";

type Json = Record<string, unknown>;

/** A groups file (ADR-058) with its export settings read. */
export async function readGroupsFile(path: string) {
  const file = resolve(path);
  let raw: unknown;
  try {
    raw = JSON.parse((await readFile(file, "utf8")).replace(/^\uFEFF/, ""));
  } catch (e) {
    throw new Error(`GROUPS_CONFIG: ${file}: ${(e as Error).message}`, { cause: e });
  }
  const config = parseExportGroups(raw);
  let preset: Json | undefined;
  if (typeof config.preset === "string") {
    const p = resolve(dirname(file), config.preset);
    preset = JSON.parse((await readFile(p, "utf8")).replace(/^\uFEFF/, "")) as Json;
  } else preset = config.preset;
  return { file, config, preset };
}

/**
 * The project of every grouped skeleton: a folder holding `<skeleton>.spine` (or `.json`), or the
 * files themselves, named after their skeleton. G1 rows for a skeleton without a file and a file
 * outside every group.
 */
export async function groupSources(
  inputs: string[],
  config: ExportGroupsConfig,
): Promise<{ sources: Record<string, string>; rows: DeliveryRow[] }> {
  const rows: DeliveryRow[] = [];
  const sources: Record<string, string> = {};
  const wanted = groupedSkeletons(config);
  if (inputs.length === 1 && (await stat(inputs[0]!)).isDirectory()) {
    const dir = resolve(inputs[0]!);
    for (const s of wanted) {
      const found = [".spine", ".json"].map((e) => join(dir, s + e)).find((f) => existsSync(f));
      if (found) sources[s] = found;
      else rows.push({ id: "G1", level: "error", message: `no ${s}.spine in ${dir}` });
    }
    return { sources, rows };
  }
  const byName = new Map(inputs.map((f) => [basename(f, extname(f)), resolve(f)]));
  for (const [name, file] of byName)
    if (!wanted.includes(name))
      rows.push({ id: "G1", level: "error", message: `${file}: skeleton ${name} is in no group` });
  for (const s of wanted) {
    const file = byName.get(s);
    if (file) sources[s] = file;
    else rows.push({ id: "G1", level: "error", message: `no project for skeleton ${s}` });
  }
  return { sources, rows };
}

/**
 * Exports every .spine source to JSON with the editor (a .json source is read as it is). A
 * project whose skeleton is not named after its file is a G1 row.
 */
async function loadDocs(
  sources: Record<string, string>,
  editor: string,
  temp: string,
  spine?: string,
): Promise<{ docs: Record<string, Json>; files: Record<string, string>; rows: DeliveryRow[] }> {
  const docs: Record<string, Json> = {};
  const files: Record<string, string> = {};
  const rows: DeliveryRow[] = [];
  let exe: string | undefined;
  for (const [s, src] of Object.entries(sources)) {
    let json = src;
    if (extname(src).toLowerCase() === ".spine") {
      exe ??= spineExecutable(spine);
      if (!exe)
        throw new Error(
          "CLI_SPINE: a .spine input needs the Spine editor (--spine=exe or AUTOSPINE_SPINE)",
        );
      json = (await exportProject(exe, editor, src, join(temp, "json", s))).json;
      if (basename(json, ".json") !== s) {
        rows.push({
          id: "G1",
          level: "error",
          message: `${src} holds skeleton ${basename(json, ".json")}, not ${s}`,
        });
        continue;
      }
    }
    files[s] = json;
    docs[s] = JSON.parse((await readFile(json, "utf8")).replace(/^\uFEFF/, "")) as Json;
  }
  return { docs, files, rows };
}

const sha256 = async (file: string) =>
  createHash("sha256")
    .update(await readFile(file))
    .digest("hex");

/** The atlases of a grouped export, by group (null when the file is missing). */
async function readAtlases(dir: string, config: ExportGroupsConfig, extensions: string[]) {
  const out: Record<string, AtlasPage[] | null> = {};
  for (const g of config.groups) {
    const file = extensions.map((e) => join(dir, g.atlas + e)).find((f) => existsSync(f));
    out[g.name] = file ? parseAtlasPages(await readFile(file, "utf8")) : null;
  }
  return out;
}

function tally<T extends { rows: DeliveryRow[] }>(result: T) {
  const errors = result.rows.filter((r) => r.level === "error").length;
  return {
    ...result,
    pass: errors === 0,
    errors,
    warnings: result.rows.length - errors,
  };
}

export interface GroupedDeliveryOptions {
  /** The grouped export (skeleton binaries and one atlas per group) to check: G1-G4 and E1-E3. */
  exportDir?: string;
  spine?: string;
}

/**
 * check-delivery --groups: the grouped export rules (ADR-058) over every skeleton of the groups
 * file. G1 sources, G5 attachments never shown but exported; with `exportDir`, G1 binaries, G2
 * missing images, G3 images of other groups or of none, G4 pages over `maxPages`, and E1-E3.
 */
export async function checkGroupedDelivery(
  inputs: string[],
  target: DeliveryTarget,
  groupsPath: string,
  opts: GroupedDeliveryOptions = {},
) {
  const spec = DELIVERY_TARGETS[target];
  const { file, config, preset } = await readGroupsFile(groupsPath);
  const found = await groupSources(inputs, config);
  const temp = await mkdtemp(join(tmpdir(), "autospine-groups-"));
  try {
    const loaded = await loadDocs(found.sources, spec.editor, temp, opts.spine);
    const exportDir = opts.exportDir ? resolve(opts.exportDir) : undefined;
    const extensions = [
      ...new Set([
        String((preset?.packAtlas as Json | undefined)?.atlasExtension ?? spec.atlas),
        spec.atlas,
      ]),
    ];
    const atlases = exportDir ? await readAtlases(exportDir, config, extensions) : undefined;
    const check = checkExportGroups(config, loaded.docs, atlases);
    const rows = [...found.rows, ...loaded.rows, ...check.rows];
    if (exportDir) {
      const ext = String(preset?.extension ?? spec.skeleton);
      for (const s of groupedSkeletons(config))
        if (![ext, spec.skeleton].some((e) => existsSync(join(exportDir, s + e))))
          rows.push({ id: "G1", level: "error", message: `no ${s}${ext} in ${exportDir}` });
      rows.push(...(await checkExport(exportDir, target, "other")));
    }
    return tally({
      target,
      groupsFile: file,
      ...(exportDir ? { exportDir } : {}),
      sources: found.sources,
      groups: check.groups,
      shared: check.shared,
      unshown: check.unshown,
      totals: check.totals,
      rows,
    });
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

export interface ExportGroupedOptions {
  /** Runtime target (default the groups file's). */
  target?: DeliveryTarget;
  spine?: string;
  /** Report file (default `<out-dir>.report.json` beside the output folder). */
  report?: string;
}

/** Spine's command line reports some failures with exit code 0. */
const failed = (output: string, images = false) =>
  /\b(Error|Exception)\b/.test(output) || (images && /not found/i.test(output));

/**
 * export-grouped (ADR-058): one skeleton binary per project and one atlas per group, with the
 * Spine editor's own packer. G5 is checked first and blocks the export: attachments that nothing
 * shows must have their Export unticked in Spine (the tool never changes a .spine). Then each
 * skeleton's binary is exported from its project, and for each group the group's skeletons are
 * imported (as exported JSON, images by absolute path) into a temporary project named after the
 * atlas, which the editor packs by attachments into `<atlas><atlasExtension>` and its pages.
 * Spine 4.0 packs one atlas for all skeletons or one per skeleton only, hence the temporary
 * projects. The output is checked with G1-G4 and E1-E3; the sources are hashed before and after.
 */
export async function exportGroupedFiles(
  inputs: string[],
  groupsPath: string,
  outDir: string,
  opts: ExportGroupedOptions = {},
) {
  const { file, config, preset } = await readGroupsFile(groupsPath);
  const target = opts.target ?? config.target;
  if (!target || !(target in DELIVERY_TARGETS))
    throw new Error(
      `CLI_DELIVERY_TARGET: give --target or "target" in the groups file (${Object.keys(DELIVERY_TARGETS).join(", ")})`,
    );
  const spec = DELIVERY_TARGETS[target];
  const pack = preset?.packAtlas as Json | undefined;
  if (!preset || preset.class !== "export-binary" || !pack)
    throw new Error(
      'GROUPS_PRESET: "preset" is Spine export settings of class export-binary with packAtlas',
    );
  if (preset.packSource !== undefined && preset.packSource !== "attachments")
    throw new Error(
      "GROUPS_PRESET: packSource is attachments (a group packs the images its attachments draw)",
    );
  const exe = spineExecutable(opts.spine);
  if (!exe)
    throw new Error(
      "CLI_SPINE: export-grouped needs the Spine editor (--spine=exe or AUTOSPINE_SPINE)",
    );
  const out = resolve(outDir);
  if (existsSync(out) && (await readdir(out)).length)
    throw new Error(`CLI_OUTPUT_EXISTS: ${out} is not empty`);
  const reportPath = resolve(opts.report ?? `${out}.report.json`);
  const found = await groupSources(inputs, config);
  for (const [s, src] of Object.entries(found.sources))
    if (extname(src).toLowerCase() !== ".spine")
      found.rows.push({
        id: "G1",
        level: "error",
        message: `${s}: export from the .spine project, not ${src}`,
      });
  const before: Record<string, string> = {};
  for (const [s, src] of Object.entries(found.sources)) before[s] = await sha256(src);
  const ext = String(preset.extension ?? spec.skeleton);
  const atlasExt = String(pack.atlasExtension ?? spec.atlas);
  const temp = await mkdtemp(join(tmpdir(), "autospine-grouped-"));
  const log: string[] = [];
  const spine = async (args: string[], images = false) => {
    const run = await runSpine(exe, ["-u", spec.editor, ...args]);
    log.push(`$ Spine ${["-u", spec.editor, ...args].join(" ")}\n${run.output.trim()}`);
    if (run.code !== 0 || failed(run.output, images))
      throw new Error(
        `CLI_SPINE: ${args.join(" ")} failed (${run.code}): ${run.output.trim().slice(-600)}`,
      );
    return run.output;
  };
  const report = {
    groupsFile: file,
    target,
    editor: spec.editor,
    output: out,
    sources: found.sources,
    sourcesSha256: before,
  };
  const finish = async (
    rows: DeliveryRow[],
    check: ExportGroupsCheck | undefined,
    extra: { blocked: boolean; outputFiles: Record<string, string> },
  ) => {
    const after: Record<string, string> = {};
    for (const [s, src] of Object.entries(found.sources)) after[s] = await sha256(src);
    const changed = Object.keys(before).filter((s) => before[s] !== after[s]);
    if (changed.length)
      rows.push({
        id: "G1",
        level: "error",
        message: `sources changed during the export: ${changed.join(", ")}`,
      });
    const result = tally({
      ...report,
      ...extra,
      ...(check
        ? {
            groups: check.groups,
            shared: check.shared,
            unshown: check.unshown,
            totals: check.totals,
          }
        : {}),
      sourcesUnchanged: !changed.length,
      rows,
    });
    await mkdir(dirname(reportPath), { recursive: true });
    await writeFile(reportPath, `${JSON.stringify(result, null, 2)}\n`);
    await writeFile(reportPath.replace(/\.json$/i, "") + ".spine.log", `${log.join("\n\n")}\n`);
    return { ...result, report: reportPath };
  };
  try {
    const loaded = await loadDocs(found.sources, spec.editor, temp, opts.spine);
    const first = checkExportGroups(config, loaded.docs);
    const blocking = [...found.rows, ...loaded.rows, ...first.rows];
    if (blocking.some((r) => r.level === "error"))
      return await finish(blocking, first, { blocked: true, outputFiles: {} });

    // 1. Skeleton binaries, straight from each project, without packing.
    const skelSettings = join(temp, "skel-settings.json");
    await writeFile(skelSettings, JSON.stringify({ ...preset, packAtlas: null }));
    for (const [s, src] of Object.entries(found.sources)) {
      await spine(["-i", src, "-o", join(temp, "skel"), "-e", skelSettings]);
      if (!existsSync(join(temp, "skel", s + ext)))
        throw new Error(`CLI_SPINE: the export of ${src} wrote no ${s}${ext}`);
    }
    // 2. One atlas per group, from a temporary project holding that group's skeletons.
    const packSettings = join(temp, "pack-settings.json");
    await writeFile(
      packSettings,
      JSON.stringify({ ...preset, packTarget: "single", packSource: "attachments" }),
    );
    await mkdir(out, { recursive: true });
    const atlases: Record<string, AtlasPage[] | null> = {};
    for (const [i, g] of config.groups.entries()) {
      const dir = join(temp, `group-${i + 1}`);
      await mkdir(join(dir, "json"), { recursive: true });
      const project = join(dir, `${g.atlas}.spine`);
      for (const s of g.skeletons) {
        const json = join(dir, "json", `${s}.json`);
        await writeFile(
          json,
          absoluteImages(await readFile(loaded.files[s]!, "utf8"), found.sources[s]!),
        );
        await spine(["-i", json, "-o", project, "-r", s]);
      }
      await spine(["-i", project, "-o", join(dir, "out"), "-e", packSettings], true);
      const atlas = join(dir, "out", g.atlas + atlasExt);
      if (!existsSync(atlas))
        throw new Error(`CLI_SPINE: group ${g.name} wrote no ${g.atlas}${atlasExt}`);
      const pages = parseAtlasPages(await readFile(atlas, "utf8"));
      atlases[g.name] = pages;
      for (const f of [basename(atlas), ...pages.map((p) => p.file)]) {
        if (existsSync(join(out, f))) throw new Error(`CLI_OUTPUT_EXISTS: two groups write ${f}`);
        await copyFile(join(dir, "out", f), join(out, f));
      }
    }
    for (const s of groupedSkeletons(config))
      await copyFile(join(temp, "skel", s + ext), join(out, s + ext));
    const check = checkExportGroups(config, loaded.docs, atlases);
    const rows = [...check.rows, ...(await checkExport(out, target, "other"))];
    const outputFiles: Record<string, string> = {};
    for (const f of (await readdir(out)).sort()) outputFiles[f] = await sha256(join(out, f));
    return await finish(rows, check, { blocked: false, outputFiles });
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

/**
 * The exported JSON with `skeleton.images` made absolute (from the project's folder), so that the
 * temporary group project finds the images. Only that string changes: the numbers stay as the
 * editor wrote them.
 */
export function absoluteImages(text: string, project: string): string {
  const doc = JSON.parse(text.replace(/^\uFEFF/, "")) as { skeleton?: { images?: string } };
  const images = doc.skeleton?.images;
  if (!images)
    throw new Error(`GROUPS_IMAGES: ${project} has no images path; set it in Spine's skeleton`);
  const abs = `${resolve(dirname(project), images).replace(/\\/g, "/").replace(/\/+$/, "")}/`;
  const m = /"images"\s*:\s*"(?:[^"\\]|\\.)*"/.exec(text);
  if (!m) throw new Error(`GROUPS_IMAGES: ${project}: no images path in the export`);
  const next =
    text.slice(0, m.index) + `"images": ${JSON.stringify(abs)}` + text.slice(m.index + m[0].length);
  if ((JSON.parse(next.replace(/^\uFEFF/, "")) as typeof doc).skeleton?.images !== abs)
    throw new Error(`GROUPS_IMAGES: ${project}: the images path is not the skeleton's`);
  return next;
}
