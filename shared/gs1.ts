// GS1 barcode parsing, shared by the scanner and the server.
export interface Gs1 { gtin?: string; lot?: string; expiration?: string; mfgDate?: string; serial?: string }

function gs1Date(v: string): string {
  const [yy, mm, dd] = [v.slice(0, 2), v.slice(2, 4), v.slice(4, 6)];
  if (!/^\d{6}$/.test(v) || +mm < 1 || +mm > 12) return "";
  const year = (+yy > 50 ? 1900 : 2000) + +yy;
  // Day 00 means "end of month" in GS1
  const day = dd === "00" ? String(new Date(Date.UTC(year, +mm, 0)).getUTCDate()).padStart(2, "0") : dd;
  return `${year}-${mm}-${day}`;
}

const FIXED: Record<string, number> = { "00": 18, "01": 14, "02": 14, "11": 6, "12": 6, "13": 6, "15": 6, "16": 6, "17": 6, "20": 2 };

export function parseGS1(raw: string): Gs1 {
  const out: Gs1 = {};
  let data = raw.trim().replace(/^\][A-Za-z]\d/, "").replace(/<GS>|\\u001d/gi, "\x1d");
  const set = (ai: string, v: string) => {
    if (ai === "01") out.gtin = v;
    else if (ai === "17") out.expiration = gs1Date(v);
    else if (ai === "11") out.mfgDate = gs1Date(v);
    else if (ai === "10") out.lot = v.trim();
    else if (ai === "21") out.serial = v.trim();
  };
  if (/\((01|10|17)\)/.test(data)) {
    for (const m of Array.from(data.matchAll(/\((\d{2,4})\)([^(\x1d]+)/g))) set(m[1], m[2].trim());
    return out;
  }
  if (!/^\x1d?01\d{14}/.test(data)) return out;
  let i = 0;
  while (i < data.length) {
    if (data[i] === "\x1d") { i++; continue; }
    const ai = data.slice(i, i + 2);
    if (FIXED[ai] !== undefined) {
      set(ai, data.slice(i + 2, i + 2 + FIXED[ai]));
      i += 2 + FIXED[ai];
    } else {
      const end = data.indexOf("\x1d", i);
      set(ai, data.slice(i + 2, end === -1 ? undefined : end));
      i = end === -1 ? data.length : end;
    }
  }
  return out;
}

/** Units of a multi-pack share one barcode; the app stores them as LOT, LOT-2, LOT-3… */
export const baseLot = (lot: string) => lot.trim().toUpperCase().replace(/-\d{1,3}$/, "");
