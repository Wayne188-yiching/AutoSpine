import { describe, expect, it } from "vitest";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { absoluteImages, checkGroupedDelivery } from "@autospine/cli/export-grouped";
import {
  attachmentRegions,
  checkDelivery,
  checkExportGroups,
  parseAtlasPages,
  parseExportGroups,
  skeletonRegions,
  unshownAttachments,
  type ExportGroupsConfig,
} from "@autospine/spine";

type Json = Record<string, unknown>;

/** A symbol: a setup image, an image an animation switches to, and one nothing shows. */
function symbol(prefix: string, shared = "Shared/Glow"): Json {
  return {
    skeleton: { spine: "4.0.56", images: "./Images/" },
    bones: [{ name: "root" }, { name: "Actor", parent: "root" }],
    slots: [
      { name: "Body", bone: "Actor", attachment: "Body" },
      { name: "Glow", bone: "Actor", attachment: "Glow", color: "ffffff00" },
      { name: "Spare", bone: "Actor", attachment: "Spare" },
    ],
    skins: [
      {
        name: "default",
        attachments: {
          Body: {
            Body: { path: `${prefix}/Body` },
            Win: { name: `${prefix}/Win` },
            Old: { path: `${prefix}/Old` },
          },
          Glow: { Glow: { path: shared } },
          Spare: {
            Spare: { path: `${prefix}/Spare` },
            Box: { type: "boundingbox", vertexCount: 3, vertices: [0, 0, 1, 0, 0, 1] },
          },
        },
      },
    ],
    animations: {
      Win: {
        slots: {
          Body: { attachment: [{ name: "Win" }, { time: 0.5, name: "Body" }] },
          Glow: { alpha: [{ value: 1 }] },
          // Hidden on frame 0 of every animation: the setup pose still shows it.
          Spare: { attachment: [{ name: null }] },
        },
      },
    },
  };
}

const atlas = (pages: [string, string[]][]) =>
  pages
    .map(
      ([file, regions]) =>
        `${file}\nsize:256,256\npma:true\n${regions.map((r) => `${r}\nbounds:0,0,8,8`).join("\n")}\n`,
    )
    .join("\n");

const config: ExportGroupsConfig = {
  target: "unity",
  groups: [
    { name: "A", atlas: "Set_A", skeletons: ["SymA"], maxPages: 1 },
    { name: "B", atlas: "Set_B", skeletons: ["SymB"], maxPages: 1 },
  ],
};
const fixed = (doc: Json) => {
  // The artist unticks Export on the attachment nothing shows.
  delete (((doc.skins as Json[])[0]!.attachments as Json).Body as Json).Old;
  return doc;
};
const okAtlas = (p: string) =>
  parseAtlasPages(
    atlas([[`Set_${p}.png`, [`${p}/Body`, `${p}/Win`, `${p}/Spare`, "Shared/Glow"]]]),
  );

describe("grouped atlas export rules (ADR-058)", () => {
  it("reads a groups file and names every problem in it", () => {
    expect(parseExportGroups(config).groups).toHaveLength(2);
    expect(() =>
      parseExportGroups({
        target: "web",
        groups: [
          { name: "A", atlas: "X", skeletons: ["S1", "S2"], maxPages: 0 },
          { name: "A", atlas: "x", skeletons: ["S1"] },
          { name: "C", atlas: "a/b", skeletons: [] },
        ],
      }),
    ).toThrow(
      /GROUPS_CONFIG: target web.*maxPages.*group A is listed twice.*atlas x is used by another group.*skeleton S1 is in group A and in group A.*atlas is a file name.*group C: no skeletons/,
    );
    expect(() => parseExportGroups({ groups: [] })).toThrow(/non-empty `groups`/);
  });

  it("takes an attachment's image from path, then name, then key, with sequences expanded", () => {
    expect(attachmentRegions("K", { path: "P", name: "N" })).toEqual(["P"]);
    expect(attachmentRegions("K", { name: "N" })).toEqual(["N"]);
    expect(attachmentRegions("K", { type: "linkedmesh", parent: "M" })).toEqual(["K"]);
    expect(attachmentRegions("K", { type: "clipping" })).toEqual([]);
    expect(attachmentRegions("K", { sequence: { count: 3, start: 9, digits: 2 } })).toEqual([
      "K09",
      "K10",
      "K11",
    ]);
    expect([...skeletonRegions(symbol("A"))].sort()).toEqual([
      "A/Body",
      "A/Old",
      "A/Spare",
      "A/Win",
      "Shared/Glow",
    ]);
  });

  it("lists exported attachments that no skin shows in the setup pose or any animation", () => {
    // Shown: Body (setup), Win (key), Glow (transparent setup, alpha keyed), Spare (setup pose).
    expect(unshownAttachments(symbol("A"))).toEqual([
      { skin: "default", slot: "Body", attachment: "Old", type: "region", images: ["A/Old"] },
    ]);
    // A transparent setup image nothing keys is not shown.
    const doc = symbol("A");
    delete ((doc.animations as Json).Win as { slots: Json }).slots.Glow;
    expect(unshownAttachments(doc).map((u) => u.attachment)).toEqual(["Old", "Glow"]);
  });

  it("resolves names in each skin, then default, and keeps the parent of a shown linked mesh", () => {
    const doc: Json = {
      slots: [{ name: "Face", bone: "root", attachment: "Face" }],
      skins: [
        { name: "default", attachments: { Face: { Face: {}, Base: { type: "mesh" } } } },
        {
          name: "Red",
          attachments: { Face: { Face: { type: "linkedmesh", parent: "Base", skin: "default" } } },
        },
        { name: "Blue", attachments: { Face: { Other: {} } } },
      ],
    };
    // Red shows its own Face (keeping Base); Blue falls back to the default Face.
    expect(unshownAttachments(doc).map((u) => `${u.skin}/${u.attachment}`)).toEqual(["Blue/Other"]);
  });

  it("passes a grouped export with every image in its group's atlas and shared images in both", () => {
    const docs = { SymA: fixed(symbol("A")), SymB: fixed(symbol("B")) };
    const check = checkExportGroups(config, docs, { A: okAtlas("A"), B: okAtlas("B") });
    expect(check.rows).toEqual([]);
    expect(check.totals).toEqual({ missing: 0, extra: 0, unshown: 0, overPages: 0 });
    expect(check.shared).toEqual([{ image: "Shared/Glow", groups: ["A", "B"] }]);
    expect(check.groups[0]!.perSkeleton).toEqual([
      { skeleton: "SymA", images: 4, pagesUsed: ["Set_A.png"] },
    ]);
  });

  it("blocks a missing image (G2), another group's image (G3), extra pages (G4) and unshown exports (G5)", () => {
    const docs = { SymA: symbol("A"), SymB: fixed(symbol("B")) };
    const a = parseAtlasPages(
      atlas([
        ["Set_A.png", ["A/Body", "A/Win", "A/Spare", "A/Old", "B/Body"]],
        ["Set_A_2.png", ["Unused/Thing"]],
      ]),
    );
    const check = checkExportGroups({ ...config, keep: ["SymB/*/Nothing/*"] }, docs, {
      A: a,
      B: okAtlas("B"),
    });
    expect(check.rows.map((r) => `${r.id} ${r.message}`)).toEqual([
      expect.stringMatching(
        /^G5 SymA skin default, slot Body, attachment Old \(region, A\/Old\) is never shown/,
      ),
      "G2 SymA (group A) draws Shared/Glow, which Set_A does not hold (only Set_B does)",
      "G3 Set_A holds B/Body, which no skeleton of group A draws (group B draws it)",
      "G3 Set_A holds Unused/Thing, which no skeleton of group A draws",
      "G4 group A: Set_A has 2 pages, more than maxPages 1",
    ]);
    expect(check.rows.every((r) => r.level === "error")).toBe(true);
    expect(check.totals).toEqual({ missing: 1, extra: 2, unshown: 1, overPages: 1 });
    // keep lets an attachment the game switches by code through.
    const kept = checkExportGroups({ ...config, keep: ["SymA/default/Body/O*"] }, docs);
    expect(kept.rows).toEqual([]);
  });

  it("warns about unshown exports in a single-skeleton delivery check", () => {
    const rows = checkDelivery(symbol("A"), "unity").rows.filter((r) => r.id === "G5");
    expect(rows).toEqual([
      {
        id: "G5",
        level: "warning",
        message: expect.stringContaining("slot Body, attachment Old (A/Old) is never shown"),
      },
    ]);
  });

  it("makes the images path of an exported JSON absolute without touching anything else", () => {
    const text =
      '{\n"skeleton": { "hash": "x", "spine": "4.0.56", "images": "./Images/" },\n"bones": [ { "name": "root", "x": 1.0E-4 } ]\n}';
    const project = resolve("art", "Sym", "SymA.spine");
    const images = `${resolve("art", "Sym", "Images").replace(/\\/g, "/")}/`;
    expect(absoluteImages(text, project)).toBe(text.replace('"./Images/"', JSON.stringify(images)));
    expect(() => absoluteImages('{"skeleton":{}}', "x.spine")).toThrow(/GROUPS_IMAGES/);
  });

  it("check-delivery --groups checks the sources and the grouped export folder", async () => {
    const dir = await mkdtemp(join(tmpdir(), "autospine-groups-test-"));
    const src = join(dir, "src");
    const out = join(dir, "export");
    await mkdir(src);
    await mkdir(out);
    const groups = join(dir, "export-groups.json");
    await writeFile(
      groups,
      JSON.stringify({
        ...config,
        preset: {
          class: "export-binary",
          extension: ".skel.bytes",
          packAtlas: { atlasExtension: ".atlas.txt" },
        },
      }),
    );
    await writeFile(join(src, "SymA.json"), JSON.stringify(fixed(symbol("A"))));
    await writeFile(join(src, "SymB.json"), JSON.stringify(fixed(symbol("B"))));
    await writeFile(join(src, "Other.json"), "{}");
    const skel = Buffer.concat([Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 6]), Buffer.from("4.0.56")]);
    for (const s of ["SymA", "SymB"]) await writeFile(join(out, `${s}.skel.bytes`), skel);
    for (const p of ["A", "B"]) {
      const regions = [`${p}/Body`, `${p}/Win`, `${p}/Spare`, "Shared/Glow"];
      await writeFile(join(out, `Set_${p}.atlas.txt`), atlas([[`Set_${p}.png`, regions]]));
    }
    const ok = await checkGroupedDelivery([src], "unity", groups, { exportDir: out });
    expect(ok.rows).toEqual([]);
    expect(ok.pass).toBe(true);

    // A folder holds the grouped projects; a list names them and may not add others.
    const listed = await checkGroupedDelivery(
      [join(src, "SymA.json"), join(src, "Other.json")],
      "unity",
      groups,
    );
    expect(listed.rows.map((r) => r.id)).toEqual(["G1", "G1"]);
    expect(listed.rows.map((r) => r.message).join("\n")).toMatch(
      /Other is in no group[\s\S]*no project for skeleton SymB/,
    );

    // An unexported attachment ticked again, and an image taken out of B's atlas.
    await writeFile(join(src, "SymA.json"), JSON.stringify(symbol("A")));
    await writeFile(
      join(out, "Set_B.atlas.txt"),
      atlas([["Set_B.png", ["B/Body", "B/Win", "Shared/Glow"]]]),
    );
    const bad = await checkGroupedDelivery([src], "unity", groups, { exportDir: out });
    expect(bad.pass).toBe(false);
    expect(bad.rows.map((r) => `${r.id} ${r.message.slice(0, 60)}`)).toEqual([
      "G5 SymA skin default, slot Body, attachment Old (region, A/Old)",
      "G2 SymA (group A) draws A/Old, which Set_A does not hold",
      "G2 SymB (group B) draws B/Spare, which Set_B does not hold",
    ]);
  });
});
