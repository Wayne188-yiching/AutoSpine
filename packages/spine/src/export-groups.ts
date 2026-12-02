import type { DeliveryRow, DeliveryTarget } from "./delivery-check.js";
import { DELIVERY_TARGETS } from "./delivery-check.js";

type Json = Record<string, unknown>;

/**
 * Grouped atlas export (ADR-058): skeletons that the game loads together share one atlas, one
 * atlas per group. An image two groups draw goes into both atlases; region names stay the image
 * paths, so the skeleton files do not change.
 */
export interface ExportGroup {
  /** Group name, for reports. */
  name: string;
  /** Atlas name: `<atlas><atlasExtension>` and its pages `<atlas>.png`, `<atlas>_2.png`... */
  atlas: string;
  /** Skeleton names; each is exported from `<skeleton>.spine` (one skeleton per project). */
  skeletons: string[];
  /** Most atlas pages the group may take (G4); none when absent. */
  maxPages?: number;
}
export interface ExportGroupsConfig {
  /** Game runtime: the editor version of the export (`--target` overrides). */
  target?: DeliveryTarget;
  /**
   * The Spine export settings (an `export-binary` settings file with `packAtlas`): inline, or a
   * path relative to the groups file. Pack settings (padding, size, pma) are taken as they are;
   * the export packs by attachments, one atlas per group.
   */
  preset?: Json | string;
  /**
   * Attachments the game shows by code and no animation shows, as
   * `skeleton/skin/slot/attachment` (`*` matches any run of characters): G5 lets them through.
   */
  keep?: string[];
  groups: ExportGroup[];
}

/** Checks a parsed groups file; throws `GROUPS_CONFIG: ...` naming every problem. */
export function parseExportGroups(raw: unknown): ExportGroupsConfig {
  const problems: string[] = [];
  const c = raw as Partial<ExportGroupsConfig> | null;
  if (!c || typeof c !== "object" || !Array.isArray(c.groups) || !c.groups.length)
    throw new Error("GROUPS_CONFIG: the groups file needs a non-empty `groups` list");
  if (c.target !== undefined && !(c.target in DELIVERY_TARGETS))
    problems.push(`target ${String(c.target)}: use ${Object.keys(DELIVERY_TARGETS).join(", ")}`);
  if (c.preset !== undefined && typeof c.preset !== "string" && typeof c.preset !== "object")
    problems.push("preset is a settings object or a path");
  if (
    c.keep !== undefined &&
    !(Array.isArray(c.keep) && c.keep.every((k) => typeof k === "string"))
  )
    problems.push("keep is a list of skeleton/skin/slot/attachment patterns");
  const seen = new Map<string, string>();
  const atlases = new Set<string>();
  const names = new Set<string>();
  for (const [i, g] of c.groups.entries()) {
    const label = typeof g?.name === "string" && g.name ? g.name : `#${i + 1}`;
    if (typeof g?.name !== "string" || !g.name) problems.push(`group ${label}: no name`);
    else if (names.has(g.name)) problems.push(`group ${g.name} is listed twice`);
    else names.add(g.name);
    if (typeof g?.atlas !== "string" || !/^[^\\/:*?"<>|]+$/.test(g.atlas))
      problems.push(`group ${label}: atlas is a file name without folders`);
    else if (atlases.has(g.atlas.toLowerCase()))
      problems.push(`group ${label}: atlas ${g.atlas} is used by another group`);
    else atlases.add(g.atlas.toLowerCase());
    if (g?.maxPages !== undefined && !(Number.isInteger(g.maxPages) && g.maxPages > 0))
      problems.push(`group ${label}: maxPages is a whole number above 0`);
    if (!Array.isArray(g?.skeletons) || !g.skeletons.length)
      problems.push(`group ${label}: no skeletons`);
    else
      for (const s of g.skeletons) {
        if (typeof s !== "string" || !s) problems.push(`group ${label}: a skeleton has no name`);
        else if (seen.has(s))
          problems.push(`skeleton ${s} is in group ${seen.get(s)} and in group ${label}`);
        else seen.set(s, label);
      }
  }
  if (problems.length) throw new Error(`GROUPS_CONFIG: ${problems.join("; ")}`);
  return c as ExportGroupsConfig;
}

/** Every skeleton of the groups file, in group order. */
export function groupedSkeletons(config: ExportGroupsConfig): string[] {
  return config.groups.flatMap((g) => g.skeletons);
}

const DRAWN = new Set(["region", "mesh", "linkedmesh"]);
const COLOR_TIMELINES = ["color", "twoColor", "rgba", "rgb", "alpha", "rgba2", "rgb2"];

/** skin -> slot -> attachment name -> attachment, 3.8 and 4.x layouts alike. */
function skinMap(doc: Json): Map<string, Record<string, Record<string, Json>>> {
  let skins = doc.skins as Json[] | Record<string, Json> | undefined;
  if (skins && !Array.isArray(skins))
    skins = Object.entries(skins).map(([name, attachments]) => ({ name, attachments }));
  return new Map(
    (skins ?? []).map((s) => [
      String(s.name),
      (s.attachments ?? {}) as Record<string, Record<string, Json>>,
    ]),
  );
}

/**
 * The atlas regions an attachment draws: its `path`, else its `name`, else its key in the skin;
 * a sequence expands to its numbered frames. None for attachments that draw no image.
 */
export function attachmentRegions(key: string, a: Json): string[] {
  if (!DRAWN.has(String(a.type ?? "region"))) return [];
  const path = String(a.path ?? a.name ?? key);
  const seq = a.sequence as { count?: number; start?: number; digits?: number } | undefined;
  if (!seq) return [path];
  const start = seq.start ?? 1;
  return Array.from(
    { length: seq.count ?? 0 },
    (_, i) => path + String(start + i).padStart(seq.digits ?? 0, "0"),
  );
}

/** Every atlas region a skeleton's exported attachments draw (all skins). */
export function skeletonRegions(doc: Json): Set<string> {
  const out = new Set<string>();
  for (const slots of skinMap(doc).values())
    for (const list of Object.values(slots))
      for (const [key, a] of Object.entries(list))
        for (const r of attachmentRegions(key, a)) out.add(r);
  return out;
}

export interface UnshownAttachment {
  skeleton?: string;
  skin: string;
  slot: string;
  attachment: string;
  type: string;
  images: string[];
}

/**
 * G5: exported attachments that draw an image and that no skin shows, neither in the setup pose
 * nor in any animation. An attachment is shown when a slot's setup attachment is visible (not
 * fully transparent, or an animation keys the slot's colour) and no key replaces it on frame 0, or
 * when an attachment key names it. Names resolve in each skin, then in `default`, as the runtime
 * does; with skins other than `default`, each of them is a skin the game can set. A linked mesh
 * that is shown keeps its parent mesh. An attachment whose Export is off is not in the export and
 * so not listed: this lists what the artist has to untick.
 */
export function unshownAttachments(doc: Json): UnshownAttachment[] {
  const skins = skinMap(doc);
  const active = [...skins.keys()].filter((s) => s !== "default");
  if (!active.length) active.push("default");
  const used = new Set<string>();
  const id = (skin: string, slot: string, name: string) => `${skin}\u0000${slot}\u0000${name}`;
  const resolve = (skin: string, slot: string, name: string) => {
    for (const s of [skin, "default"])
      if (skins.get(s)?.[slot]?.[name]) {
        used.add(id(s, slot, name));
        return;
      }
  };
  const slots = (doc.slots ?? []) as Json[];
  const visible = (slot: Json) =>
    String(slot.color ?? "ffffffff")
      .slice(6, 8)
      .toLowerCase() !== "00";
  // The setup pose.
  for (const slot of slots)
    if (slot.attachment && visible(slot))
      for (const skin of active) resolve(skin, String(slot.name), String(slot.attachment));
  // Every animation.
  for (const anim of Object.values((doc.animations ?? {}) as Record<string, Json>)) {
    const timelines = (anim.slots ?? {}) as Record<string, Json>;
    for (const slot of slots) {
      const tl = timelines[String(slot.name)] ?? {};
      const keys = (tl.attachment ?? []) as Json[];
      const names: string[] = [];
      const coloured = COLOR_TIMELINES.some((t) => t in tl);
      if (slot.attachment && !(keys.length && Number(keys[0]!.time ?? 0) === 0))
        if (visible(slot) || coloured) names.push(String(slot.attachment));
      for (const k of keys) if (typeof k.name === "string") names.push(k.name);
      for (const skin of active) for (const n of names) resolve(skin, String(slot.name), n);
    }
  }
  // A shown linked mesh keeps its parent.
  for (let changed = true; changed;) {
    changed = false;
    for (const [skin, bySlot] of skins)
      for (const [slot, list] of Object.entries(bySlot))
        for (const [name, a] of Object.entries(list)) {
          if (a.type !== "linkedmesh" || !used.has(id(skin, slot, name))) continue;
          const parent = id(String(a.skin ?? "default"), slot, String(a.parent));
          if (!used.has(parent)) {
            used.add(parent);
            changed = true;
          }
        }
  }
  const out: UnshownAttachment[] = [];
  for (const [skin, bySlot] of skins)
    for (const [slot, list] of Object.entries(bySlot))
      for (const [name, a] of Object.entries(list)) {
        const images = attachmentRegions(name, a);
        if (images.length && !used.has(id(skin, slot, name)))
          out.push({ skin, slot, attachment: name, type: String(a.type ?? "region"), images });
      }
  return out;
}

/** `skeleton/skin/slot/attachment` patterns with `*`, as in the groups file's `keep`. */
export function keepMatcher(patterns: readonly string[] = []) {
  const res = patterns.map(
    (p) =>
      new RegExp(
        `^${p
          .split("*")
          .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
          .join(".*")}$`,
      ),
  );
  return (u: UnshownAttachment) =>
    res.some((r) => r.test(`${u.skeleton ?? ""}/${u.skin}/${u.slot}/${u.attachment}`));
}

export interface AtlasPage {
  file: string;
  size: [number, number] | null;
  regions: string[];
}
/** An atlas's pages: file, size and region names (3.8 and 4.x layouts). */
export function parseAtlasPages(text: string): AtlasPage[] {
  const pages: AtlasPage[] = [];
  for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    if (!line.trim() || /^\s/.test(line)) continue;
    const s = line.trim();
    if (/\.(png|jpe?g|webp)$/i.test(s) && !s.includes(":"))
      pages.push({ file: s, size: null, regions: [] });
    else if (s.includes(":")) {
      const [key, value] = s.split(":");
      const page = pages.at(-1);
      if (key!.trim() === "size" && page && !page.size) {
        const [w, h] = value!.split(",").map(Number);
        page.size = [w!, h!];
      }
    } else pages.at(-1)?.regions.push(s);
  }
  return pages;
}

export interface GroupSummary {
  name: string;
  atlas: string;
  skeletons: string[];
  /** Regions in the group's atlas; null when the atlas is missing. */
  regions: number | null;
  pages: { file: string; size: string; regions: number }[];
  maxPages?: number;
  /** Images the group's skeletons draw. */
  images: number;
  missing: { skeleton: string; image: string }[];
  /** Regions no skeleton of the group draws, with the groups that do draw them. */
  extra: { image: string; drawnBy: string[] }[];
  perSkeleton: { skeleton: string; images: number; pagesUsed: string[] }[];
}
export interface ExportGroupsCheck {
  rows: DeliveryRow[];
  groups: GroupSummary[];
  /** Images two or more groups draw, each kept in every atlas that needs it. */
  shared: { image: string; groups: string[] }[];
  unshown: UnshownAttachment[];
  totals: { missing: number; extra: number; unshown: number; overPages: number };
}

/**
 * G2-G5 over a set of skeletons (exported JSON, by skeleton name) and, when given, the atlases of
 * the grouped export (by group name; null when the atlas file is missing). G2: a skeleton draws an
 * image its group's atlas does not hold (it would need another group's atlas). G3: an atlas holds
 * an image no skeleton of its group draws (another group's, or unused). G4: more pages than
 * `maxPages`. G5: exported attachments that are never shown, unless `keep` names them.
 */
export function checkExportGroups(
  config: ExportGroupsConfig,
  docs: Record<string, Json>,
  atlases?: Record<string, AtlasPage[] | null>,
): ExportGroupsCheck {
  const rows: DeliveryRow[] = [];
  const error = (id: string, message: string) => rows.push({ id, level: "error", message });
  const keep = keepMatcher(config.keep);
  const unshown: UnshownAttachment[] = [];
  for (const s of groupedSkeletons(config)) {
    if (!docs[s]) continue; // The caller reports a skeleton without a project (G1).
    for (const u of unshownAttachments(docs[s]!)) {
      const row = { skeleton: s, ...u };
      if (keep(row)) continue;
      unshown.push(row);
      error(
        "G5",
        `${s} skin ${u.skin}, slot ${u.slot}, attachment ${u.attachment} (${u.type}, ${u.images.join(", ")}) is never shown in the setup pose or any animation but is exported; untick its Export in Spine`,
      );
    }
  }
  const need = new Map(
    groupedSkeletons(config).map((s) => [
      s,
      docs[s] ? skeletonRegions(docs[s]!) : new Set<string>(),
    ]),
  );
  const groupNeed = new Map(
    config.groups.map((g) => [g.name, new Set(g.skeletons.flatMap((s) => [...need.get(s)!]))]),
  );
  const drawnBy = new Map<string, string[]>();
  for (const [g, images] of groupNeed)
    for (const i of images) drawnBy.set(i, [...(drawnBy.get(i) ?? []), g]);
  const groups: GroupSummary[] = [];
  let overPages = 0;
  for (const g of config.groups) {
    const pages = atlases?.[g.name];
    const regions = pages ? new Set(pages.flatMap((p) => p.regions)) : null;
    const summary: GroupSummary = {
      name: g.name,
      atlas: g.atlas,
      skeletons: g.skeletons,
      regions: regions?.size ?? null,
      pages: (pages ?? []).map((p) => ({
        file: p.file,
        size: p.size ? `${p.size[0]}x${p.size[1]}` : "?",
        regions: p.regions.length,
      })),
      ...(g.maxPages ? { maxPages: g.maxPages } : {}),
      images: groupNeed.get(g.name)!.size,
      missing: [],
      extra: [],
      perSkeleton: [],
    };
    groups.push(summary);
    if (!atlases) continue;
    if (!pages || !regions) {
      error("G2", `group ${g.name}: no atlas ${g.atlas}`);
      continue;
    }
    for (const s of g.skeletons) {
      const images = need.get(s)!;
      summary.perSkeleton.push({
        skeleton: s,
        images: images.size,
        pagesUsed: pages.filter((p) => p.regions.some((r) => images.has(r))).map((p) => p.file),
      });
      for (const image of [...images].sort())
        if (!regions.has(image)) {
          summary.missing.push({ skeleton: s, image });
          const elsewhere = config.groups
            .filter((o) => o !== g && atlases[o.name]?.some((p) => p.regions.includes(image)))
            .map((o) => o.atlas);
          error(
            "G2",
            `${s} (group ${g.name}) draws ${image}, which ${g.atlas} does not hold${elsewhere.length ? ` (only ${elsewhere.join(", ")} does)` : ""}`,
          );
        }
    }
    for (const image of [...regions].sort())
      if (!groupNeed.get(g.name)!.has(image)) {
        const by = drawnBy.get(image) ?? [];
        summary.extra.push({ image, drawnBy: by });
        error(
          "G3",
          `${g.atlas} holds ${image}, which no skeleton of group ${g.name} draws${by.length ? ` (group ${by.join(", ")} draws it)` : ""}`,
        );
      }
    if (g.maxPages && pages.length > g.maxPages) {
      overPages++;
      error(
        "G4",
        `group ${g.name}: ${g.atlas} has ${pages.length} pages, more than maxPages ${g.maxPages}`,
      );
    }
  }
  const shared = [...drawnBy]
    .filter(([, gs]) => gs.length > 1)
    .map(([image, gs]) => ({ image, groups: gs }))
    .sort((a, b) => a.image.localeCompare(b.image));
  return {
    rows,
    groups,
    shared,
    unshown,
    totals: {
      missing: groups.reduce((n, g) => n + g.missing.length, 0),
      extra: groups.reduce((n, g) => n + g.extra.length, 0),
      unshown: unshown.length,
      overPages,
    },
  };
}
