import { readFileSync, writeFileSync } from "node:fs";

function decodeXml(s) {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function parseSharedStrings(xml) {
  const strings = [];
  const siMatches = xml.matchAll(/<si>([\s\S]*?)<\/si>/g);
  for (const m of siMatches) {
    const tParts = [...m[1].matchAll(/<t(?:\s+[^>]*)?>([\s\S]*?)<\/t>/g)].map((t) => decodeXml(t[1]));
    strings.push(tParts.join(""));
  }
  return strings;
}

function colLettersToIndex(col) {
  let idx = 0;
  for (let i = 0; i < col.length; i++) {
    idx = idx * 26 + (col.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function parseSheetRows(xml, sharedStrings) {
  const rows = [];
  const rowMatches = xml.matchAll(/<row\b[^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g);
  for (const rm of rowMatches) {
    const rowNum = Number(rm[1]);
    const cells = [];
    const cellMatches = rm[2].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g);
    for (const cm of cellMatches) {
      const attrs = cm[1];
      const body = cm[2];
      const refMatch = attrs.match(/\br="([A-Z]+)\d+"/);
      if (!refMatch) continue;
      const colIdx = colLettersToIndex(refMatch[1]);
      const typeMatch = attrs.match(/\bt="([^"]+)"/);
      const cellType = typeMatch ? typeMatch[1] : "n";
      const vMatch = body.match(/<v>([\s\S]*?)<\/v>/);
      let val = vMatch ? vMatch[1] : "";
      if (cellType === "s") {
        val = sharedStrings[Number(val)] ?? "";
      } else if (cellType === "inlineStr") {
        const tMatch = body.match(/<t[^>]*>([\s\S]*?)<\/t>/);
        val = tMatch ? decodeXml(tMatch[1]) : "";
      } else if (val !== "" && !Number.isNaN(Number(val)) && cellType === "n") {
        // Keep string if leading zeros might matter? Store raw string & numeric when helpful
        val = val;
      }
      cells[colIdx] = val;
    }
    rows.push({ rowNum, cells });
  }
  return rows;
}

const coreXml = readFileSync(".tmp/census_xlsx/docProps/core.xml", "utf8");
const sharedXml = readFileSync(".tmp/census_xlsx/xl/sharedStrings.xml", "utf8");
const sheetXml = readFileSync(".tmp/census_xlsx/xl/worksheets/sheet1.xml", "utf8");

const sharedStrings = parseSharedStrings(sharedXml);
const rows = parseSheetRows(sheetXml, sharedStrings);

const headers = rows[0]?.cells ?? [];
const dataRows = rows.slice(1).map((r) => {
  const obj = {};
  headers.forEach((h, i) => {
    if (h) obj[h] = r.cells[i] ?? "";
  });
  return obj;
});

const levels = {};
const subdistts = {};
for (const r of dataRows) {
  levels[r.Level] = (levels[r.Level] || 0) + 1;
  if (r.Level === "SUB-DISTRICT") {
    subdistts[r.Subdistt] = r.Name;
  }
}

// Find Zanskar sub-district code
const zanskarSubdisttCode = Object.entries(subdistts).find(([, name]) =>
  /zanskar/i.test(name)
)?.[0];

const zanskarRows = dataRows.filter(
  (r) => String(r.Subdistt).trim() === String(zanskarSubdisttCode).trim()
);
const zanskarTruValues = [...new Set(zanskarRows.map((r) => `${r.Level}:${r.TRU}`))];
const zanskarVillageRows = zanskarRows.filter((r) => r.Level === "VILLAGE");

const candidateNames = ["Padam", "Padum", "Karsha", "Stongde", "Zangla", "Sani", "Tungri", "Abran", "Kargyak", "Raru", "Cha", "Pibiting", "Pishu", "Kumik", "Upti"];
const candidateMatches = zanskarVillageRows.filter((r) =>
  candidateNames.some((n) => (r.Name || "").toLowerCase().includes(n.toLowerCase()))
);

const summary = {
  core_xml: coreXml.replace(/\s+/g, " ").trim(),
  total_rows_excluding_header: dataRows.length,
  headers,
  level_counts: levels,
  subdistricts: subdistts,
  zanskar_subdistrict_code: zanskarSubdisttCode,
  zanskar_total_rows: zanskarRows.length,
  zanskar_level_tru_combinations: zanskarTruValues,
  zanskar_village_count: zanskarVillageRows.length,
  candidate_zanskar_villages: candidateMatches.map((r) => ({
    State: r.State,
    District: r.District,
    Subdistt: r.Subdistt,
    Town_Village: r["Town/Village"],
    Level: r.Level,
    Name: r.Name,
    TRU: r.TRU,
    No_HH: Number(r.No_HH),
    TOT_P: Number(r.TOT_P),
    TOT_M: Number(r.TOT_M),
    TOT_F: Number(r.TOT_F),
  })),
  all_zanskar_villages: zanskarVillageRows.map((r) => ({
    Town_Village: r["Town/Village"],
    Name: r.Name,
    TRU: r.TRU,
    No_HH: Number(r.No_HH),
    TOT_P: Number(r.TOT_P),
  })),
};

writeFileSync(".tmp/census_zanskar_summary.json", JSON.stringify(summary, null, 2) + "\n", "utf8");
console.log(JSON.stringify(summary, null, 2));
