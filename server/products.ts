import productsJson from "./data/products.json";
import { parseGS1, baseLot } from "@shared/gs1";
import type { Implant } from "@shared/schema";

export type Kind = "implant" | "mua" | "tibase" | "part";
export interface Product { gtin: string; brand: string; ref: string; name: string; kind: Kind; size: string; diameter: string; length: string; surface: string; line: string; body: string; source: "neodent" | "fda" }

const byGtin = new Map<string, Product>();
const byRef = new Map<string, Product>();
for (const [gtin, p] of Object.entries(productsJson as Record<string, any>)) {
  const product: Product = { gtin, brand: p.b, ref: p.r, name: p.n, kind: p.k, size: p.s, diameter: p.d, length: p.l, surface: p.u || "", line: p.i || "", body: p.y || "", source: "neodent" };
  byGtin.set(gtin, product);
  byRef.set(p.r, product);
}

export const findByGtin = (g?: string) => (g ? byGtin.get(g) : undefined);
export const findByRef = (r: string) => byRef.get(r.trim());
export const allProducts = () => Array.from(byGtin.values());

/** Any other brand: ask the FDA device database directly. */
const fdaCache = new Map<string, Product | null>();
export async function lookupProduct(gtin?: string): Promise<Product | null> {
  if (!gtin) return null;
  const local = byGtin.get(gtin);
  if (local) return local;
  if (fdaCache.has(gtin)) return fdaCache.get(gtin)!;
  try {
    const res = await fetch(`https://accessgudid.nlm.nih.gov/api/v3/devices/lookup.json?di=${gtin}`, { signal: AbortSignal.timeout(6000) });
    if (res.status === 404) { fdaCache.set(gtin, null); return null; }
    if (!res.ok) return null;
    const d = ((await res.json()) as any)?.gudid?.device;
    if (!d) return null;
    const sizes = (d.deviceSizes?.deviceSize || [])
      .map((s: any) => s.sizeText || (s.size?.value ? `${s.sizeType} ${s.size.value}${/milli/i.test(s.size.unit) ? "mm" : ""}` : "")).filter(Boolean);
    const p: Product = { gtin, brand: d.brandName || d.companyName || "", ref: d.catalogNumber || d.versionModelNumber || "", name: d.deviceDescription || d.brandName || "", kind: "part", size: sizes.join(" · "), diameter: "", length: "", surface: "", line: "", body: "", source: "fda" };
    fdaCache.set(gtin, p);
    return p;
  } catch { return null; }
}

export interface Truth { name: string; size: string; ref: string; diameter: string; length: string; sizeWrong: boolean; refWrong: boolean }

/** What the box's own barcode says, when it disagrees with what is stored. */
export function truthFor(i: Implant): Truth | null {
  const p = findByGtin(parseGS1(i.qrData).gtin);
  if (!p || p.kind === "part") return null;
  const sizeWrong = p.name !== i.productName || p.size !== i.size;
  const refWrong = p.ref !== i.refNumber;
  if (!sizeWrong && !refWrong) return null;
  return { name: p.name, size: p.size, ref: p.ref, diameter: p.diameter, length: p.length, sizeWrong, refWrong };
}

export function kindOf(name: string): Kind {
  if (/\bMUA\b/.test(name)) return "mua";
  if (/titanium base/i.test(name)) return "tibase";
  return /^(Helix|Drive|Titamax)/i.test(name) ? "implant" : "part";
}

/** Identifies physically identical boxes: same product and same lot. */
export function boxKey(qrData: string, ref = "", lot = ""): string {
  const g = parseGS1(qrData);
  return g.gtin ? `${g.gtin}|${baseLot(g.lot || lot)}` : `ref:${ref}|${baseLot(lot)}`;
}
