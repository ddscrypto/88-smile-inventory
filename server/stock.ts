import { sqlite, storage } from "./storage";
import { allProducts, boxKey, findByGtin, findByRef, kindOf, lookupProduct, truthFor, type Product, type Truth } from "./products";
import { parseGS1, baseLot } from "@shared/gs1";
import type { Implant } from "@shared/schema";

const now = () => new Date().toISOString();
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
export const LOCATIONS = ["Storage", "Lab Wall"];

const kept = () => new Set((sqlite.prepare("SELECT implant_id id FROM barcode_keeps").all() as any[]).map(r => r.id));

export type Item = Implant & { truth: Truth | null; kind: string; sizeKey: string; realName: string; realSize: string; expired: boolean };
export function items(): Item[] {
  const keep = kept(), day = today();
  return storage.getImplants().map(i => {
    const truth = keep.has(i.id) ? null : truthFor(i);
    const realName = truth?.name || i.productName || i.brand || "Unknown";
    const realSize = truth?.size || i.size || (i.diameter ? `Ø${i.diameter}×${i.length}mm` : "");
    return { ...i, truth, realName, realSize, kind: kindOf(realName), sizeKey: `${realName}|${realSize}`, expired: !!i.expirationDate && i.expirationDate < day };
  });
}
export const publicItem = (i: Item, admin: boolean): Item => (admin ? i : { ...i, cost: "" });

// ── History: nothing leaves the inventory without a record ──────────────
export function archive(i: Implant, outcome: "used" | "deleted" | "missing", staff: string, at = now()) {
  const t = kept().has(i.id) ? null : truthFor(i);
  sqlite.prepare(`INSERT INTO usage_history (implant_id, outcome, staff_name, at, qr_data, product_name, size, ref_number, lot_number, expiration_date, location, cost, added_by, added_at, original)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(i.id, outcome, staff, at, i.qrData, t?.name || i.productName, t?.size || i.size, t?.ref || i.refNumber, i.lotNumber, i.expirationDate, i.location, i.cost, i.addedBy, i.addedAt, JSON.stringify(i));
}

/** Checked-out boxes leave the list after 48 hours, and are logged as used. */
export function purgeUsed() {
  const cutoff = new Date(Date.now() - 48 * 3600e3).toISOString();
  const old = storage.getImplants().filter(i => i.status === "out" && i.lastActionAt && i.lastActionAt < cutoff);
  sqlite.transaction(() => {
    for (const i of old) {
      const who = storage.getActivitiesByImplant(i.id).find(a => a.action === "checked_out")?.staffName || "";
      archive(i, "used", who, i.lastActionAt);
      storage.deleteImplant(i.id);
    }
  })();
  return old.length;
}

// ── Stock levels and reorder ────────────────────────────────────────────
export interface Level { key: string; name: string; size: string; kind: string; refs: string[]; inStock: number; expired: number; target: number; custom: boolean; need: number; used90: number; usedYear: number; nextExpiry: string }
export function levels(): Level[] {
  const map = new Map<string, Level>();
  const get = (name: string, size: string) => {
    const key = `${name}|${size}`;
    if (!map.has(key)) map.set(key, { key, name, size, kind: kindOf(name), refs: [], inStock: 0, expired: 0, target: 0, custom: false, need: 0, used90: 0, usedYear: 0, nextExpiry: "" });
    return map.get(key)!;
  };
  const fallback = Number(storage.getSetting("low_stock_threshold") || 2) + 1;
  const use = (l: Level, at: string) => {
    const age = Date.now() - new Date(at).getTime();
    if (age < 365 * 864e5) l.usedYear++;
    if (age < 90 * 864e5) l.used90++;
  };
  for (const i of items()) {
    const l = get(i.realName, i.realSize);
    const ref = i.truth?.ref || i.refNumber;
    if (ref && !l.refs.includes(ref)) l.refs.push(ref);
    if (i.status === "in") {
      if (i.expired) l.expired++;
      else { l.inStock++; if (i.expirationDate && (!l.nextExpiry || i.expirationDate < l.nextExpiry)) l.nextExpiry = i.expirationDate; }
    } else use(l, i.lastActionAt || i.addedAt);
  }
  for (const h of sqlite.prepare("SELECT * FROM usage_history WHERE outcome != 'deleted'").all() as any[]) {
    const l = get(h.product_name, h.size);
    if (h.ref_number && !l.refs.includes(h.ref_number)) l.refs.push(h.ref_number);
    if (h.outcome === "used") use(l, h.at);
  }
  map.forEach(l => { if (l.kind !== "part") l.target = fallback; });
  for (const t of sqlite.prepare("SELECT * FROM stock_targets").all() as any[]) {
    const [name, size] = t.size_key.split("|");
    const l = get(name, size); l.target = t.target; l.custom = true;
    if (!l.refs.length) l.refs = allProducts().filter(p => p.name === name && p.size === size).map(p => p.ref).slice(0, 2);
  }
  const out = Array.from(map.values());
  for (const l of out) l.need = Math.max(0, l.target - l.inStock);
  return out.sort((a, b) => a.name.localeCompare(b.name) || parseFloat(a.size.replace(/^\D+/, "")) - parseFloat(b.size.replace(/^\D+/, "")) || a.size.localeCompare(b.size, undefined, { numeric: true }));
}

export function setTarget(key: string, target: number | null) {
  if (target === null) sqlite.prepare("DELETE FROM stock_targets WHERE size_key = ?").run(key);
  else sqlite.prepare("INSERT INTO stock_targets (size_key, target) VALUES (?, ?) ON CONFLICT(size_key) DO UPDATE SET target = excluded.target").run(key, target);
}

/** Every size each implant line is made in, for the size chart. */
export function sizeChart() {
  const seen = new Map<string, { key: string; name: string; diameter: string; length: string }>();
  for (const p of allProducts()) if (p.kind === "implant") seen.set(`${p.name}|${p.size}`, { key: `${p.name}|${p.size}`, name: p.name, diameter: p.diameter, length: p.length });
  return Array.from(seen.values());
}

// ── Scanning ────────────────────────────────────────────────────────────
export async function resolve(code: string) {
  const gs1 = parseGS1(code);
  const all = items();
  let product: Product | null = gs1.gtin ? await lookupProduct(gs1.gtin) : findByRef(code) || null;
  let matches: Item[] = [];
  if (gs1.gtin) {
    const key = boxKey(code);
    matches = all.filter(i => i.status !== "trashed" && boxKey(i.qrData) === key);
  } else {
    const lot = baseLot(code);
    matches = all.filter(i => i.status !== "trashed" && (i.qrData === code || (lot && baseLot(i.lotNumber) === lot)));
    if (matches.length && !product) product = findByGtin(parseGS1(matches[0].qrData).gtin) || null;
  }
  const sizeKey = matches[0]?.sizeKey || (product && product.kind !== "part" ? `${product.name}|${product.size}` : "");
  const same = sizeKey ? all.filter(i => i.status === "in" && i.sizeKey === sizeKey) : [];
  const mine = matches.find(i => i.status === "in");
  // Another box of this size that expires sooner should go first
  const useFirst = mine ? same.filter(i => !i.expired && i.expirationDate && mine.expirationDate && i.expirationDate < mine.expirationDate && boxKey(i.qrData) !== boxKey(mine.qrData)).sort((a, b) => a.expirationDate.localeCompare(b.expirationDate))[0] || null : null;
  return { code, gs1, product, matches, sizeInStock: same.filter(i => !i.expired).length, useFirst };
}

export function addBoxes(o: { code: string; qty: number; product: Partial<Product>; lot: string; expiration: string; supplier?: string; cost?: string; location: string; notes?: string; staff: string }): Implant[] {
  const gs1 = parseGS1(o.code);
  const lot = baseLot(gs1.lot || o.lot || "");
  const code = o.code || `manual-${Date.now()}`;
  const used = new Set(storage.getImplants().filter(i => (gs1.gtin ? boxKey(i.qrData) === boxKey(code) : baseLot(i.lotNumber) === lot && !!lot)).map(i => i.lotNumber.trim().toUpperCase()));
  const made: Implant[] = [];
  sqlite.transaction(() => {
    let n = 1;
    for (let k = 0; k < o.qty; k++) {
      while (lot && used.has(n === 1 ? lot : `${lot}-${n}`)) n++;
      const suffix = n === 1 ? "" : `-${n}`;
      const unit = storage.createImplant({
        qrData: code + (gs1.lot || !gs1.gtin ? suffix : ""), catalogId: null, brand: o.product.brand || "", productName: o.product.name || "", refNumber: o.product.ref || "",
        size: o.product.size || (o.product.diameter ? `Ø${o.product.diameter}×${o.product.length}mm` : ""), diameter: o.product.diameter || "", length: o.product.length || "",
        lotNumber: lot ? lot + suffix : "", expirationDate: o.expiration || gs1.expiration || "", supplier: o.supplier || "", cost: o.cost || "50", location: o.location, quantity: 1,
        status: "in", addedBy: o.staff, addedAt: now(), lastActionAt: "", notes: o.notes || "",
      });
      if (lot) used.add(lot + suffix); else n++;
      log(unit.id, "added", o.staff, o.qty > 1 ? `Added ${k + 1} of ${o.qty}` : "Item added to inventory");
      made.push(unit);
    }
  })();
  return made;
}

export const log = (implantId: number, action: string, staffName: string, notes = "") => storage.createActivity({ implantId, action, staffName, timestamp: now(), notes });

// ── Barcode check ───────────────────────────────────────────────────────
export function fixFromBarcode(ids: number[] | null, staff: string) {
  const list = items().filter(i => i.truth && (!ids || ids.includes(i.id)));
  sqlite.transaction(() => {
    for (const i of list) {
      const t = i.truth!;
      storage.updateImplant(i.id, { productName: t.name, size: t.size, refNumber: t.ref, diameter: t.diameter, length: t.length });
      log(i.id, "corrected", staff, `From box barcode: ${i.productName} ${i.size} (${i.refNumber}) → ${t.name} ${t.size} (${t.ref})`);
    }
  })();
  return list.length;
}
export function keepStored(id: number, staff: string) {
  sqlite.prepare("INSERT OR IGNORE INTO barcode_keeps (implant_id) VALUES (?)").run(id);
  log(id, "updated", staff, "Kept the size entered in the app over the barcode");
}

// ── Physical counts ─────────────────────────────────────────────────────
interface Plan { matched: number; missing: number[]; checkin: number[]; move: number[]; add: { scanId: number; qty: number }[] }
const getCount = (id: number) => sqlite.prepare("SELECT * FROM count_sessions WHERE id = ?").get(id) as any;
const getScans = (id: number) => sqlite.prepare("SELECT * FROM count_scans WHERE session_id = ? ORDER BY updated_at DESC, id DESC").all(id) as any[];

export function listCounts() {
  const all = items().filter(i => i.status === "in");
  return {
    counts: sqlite.prepare("SELECT id, location, status, started_by, started_at, finished_at, approved_at, result FROM count_sessions WHERE status != 'cancelled' ORDER BY id DESC LIMIT 12").all().map((c: any) => ({ ...c, boxes: getScans(c.id).reduce((s, x) => s + x.qty, 0) })),
    locations: LOCATIONS.map(l => ({ name: l, inApp: all.filter(i => i.location === l).length })),
    noLocation: all.filter(i => !LOCATIONS.includes(i.location)).length,
  };
}
export function startCount(location: string, staff: string) {
  const open = sqlite.prepare("SELECT id FROM count_sessions WHERE location = ? AND status IN ('open','review')").get(location) as any;
  if (open) return open.id as number;
  return Number(sqlite.prepare("INSERT INTO count_sessions (location, status, started_by, started_at) VALUES (?, 'open', ?, ?)").run(location, staff, now()).lastInsertRowid);
}

function buildPlan(c: any): Plan {
  const all = items().filter(i => i.status !== "trashed");
  const groups = new Map<string, Item[]>();
  for (const i of all) { const k = boxKey(i.qrData, i.refNumber, i.lotNumber); groups.set(k, [...(groups.get(k) || []), i]); }
  const plan: Plan = { matched: 0, missing: [], checkin: [], move: [], add: [] };
  const scans = new Map(getScans(c.id).map(s => [s.box_key, s]));
  groups.forEach((g, key) => {
    const here = g.filter(i => i.status === "in" && i.location === c.location);
    const counted = scans.get(key)?.qty || 0;
    plan.matched += Math.min(here.length, counted);
    plan.missing.push(...here.slice(counted).map(i => i.id));
    let extra = counted - here.length;
    // Prefer boxes with no location, then the other location, then ones marked out
    const elsewhere = g.filter(i => i.status === "in" && i.location !== c.location).sort((a, b) => Number(LOCATIONS.includes(a.location)) - Number(LOCATIONS.includes(b.location)));
    for (const i of elsewhere) if (extra > 0) { plan.move.push(i.id); extra--; }
    for (const i of g.filter(i => i.status === "out")) if (extra > 0) { plan.checkin.push(i.id); extra--; }
    if (extra > 0) plan.add.push({ scanId: scans.get(key)!.id, qty: extra });
  });
  scans.forEach((s, key) => { if (!groups.has(key) && s.qty > 0) plan.add.push({ scanId: s.id, qty: s.qty }); });
  return plan;
}

export function countDetail(id: number) {
  const c = getCount(id);
  if (!c) return null;
  const scans = getScans(id).map(s => ({ ...s, product: JSON.parse(s.product || "null") }));
  const all = items();
  const by = new Map(all.map(i => [i.id, i]));
  const plan: Plan = c.plan ? JSON.parse(c.plan) : buildPlan(c);
  const brief = (ids: number[]) => ids.map(i => by.get(i)).filter(Boolean).map(i => ({ id: i!.id, name: i!.realName, size: i!.realSize, lot: i!.lotNumber, location: i!.location, scannable: !!parseGS1(i!.qrData).gtin }));
  const { plan: _p, ...session } = c;
  return {
    session: { ...session, result: c.result ? JSON.parse(c.result) : null }, scans, counted: scans.reduce((s, x) => s + x.qty, 0),
    expected: all.filter(i => i.status === "in" && i.location === c.location).length,
    review: { matched: plan.matched, missing: brief(plan.missing), move: brief(plan.move), checkin: brief(plan.checkin), add: plan.add.map(a => { const s = scans.find(x => x.id === a.scanId); return { ...a, name: s?.product?.name || "Unknown product", size: s?.product?.size || "", lot: parseGS1(s?.qr_data || "").lot || "", known: !!s?.product }; }) },
  };
}

export async function countScan(id: number, input: { code?: string; itemId?: number }, staff: string) {
  const c = getCount(id);
  if (!c || c.status !== "open") throw new Error("This count is closed");
  let code = (input.code || "").trim(), key: string, product: any;
  if (input.itemId) {
    const i = items().find(x => x.id === input.itemId);
    if (!i) throw new Error("Item not found");
    code = i.qrData; key = boxKey(i.qrData, i.refNumber, i.lotNumber); product = { name: i.realName, size: i.realSize, ref: i.refNumber, brand: i.brand };
  } else {
    const r = await resolve(code);
    if (!r.gs1.gtin && !r.matches.length) throw new Error("Barcode not recognized. Scan the square code on the box.");
    const m = r.matches[0];
    key = m ? boxKey(m.qrData, m.refNumber, m.lotNumber) : boxKey(code);
    if (m && !r.gs1.gtin) code = m.qrData;
    product = m ? { name: m.realName, size: m.realSize, ref: m.truth?.ref || m.refNumber, brand: m.brand, diameter: r.product?.diameter || m.diameter, length: r.product?.length || m.length } : r.product;
  }
  const had = sqlite.prepare("SELECT * FROM count_scans WHERE session_id = ? AND box_key = ?").get(id, key) as any;
  if (had) {
    // The same code can be a second box or the same box twice, so the person decides
    sqlite.prepare("UPDATE count_scans SET updated_at = ? WHERE id = ?").run(now(), had.id);
    return { repeat: !input.itemId, scanId: had.id };
  }
  const r = sqlite.prepare("INSERT INTO count_scans (session_id, box_key, qr_data, product, qty, staff_name, updated_at) VALUES (?,?,?,?,1,?,?)").run(id, key, code, JSON.stringify(product || null), staff, now());
  return { repeat: false, scanId: Number(r.lastInsertRowid) };
}
export function setScanQty(id: number, scanId: number, qty: number) {
  const c = getCount(id);
  if (!c || c.status !== "open") throw new Error("This count is closed");
  if (qty <= 0) sqlite.prepare("DELETE FROM count_scans WHERE id = ? AND session_id = ?").run(scanId, id);
  else sqlite.prepare("UPDATE count_scans SET qty = ? WHERE id = ? AND session_id = ?").run(qty, scanId, id);
}
export function setCountStatus(id: number, status: "open" | "review" | "cancelled") {
  const c = getCount(id);
  if (!c || !["open", "review"].includes(c.status)) throw new Error("This count is closed");
  // The plan is frozen at finish time so later checkouts are not mistaken for count differences
  sqlite.prepare("UPDATE count_sessions SET status = ?, finished_at = ?, plan = ? WHERE id = ?").run(status, status === "review" ? now() : null, status === "review" ? JSON.stringify(buildPlan(c)) : null, id);
}
export function approveCount(id: number, staff: string) {
  const c = getCount(id);
  if (!c || c.status !== "review") throw new Error("Finish the count first");
  const plan: Plan = JSON.parse(c.plan);
  const untouched = (i?: Implant): i is Implant => !!i && (!i.lastActionAt || i.lastActionAt < c.finished_at);
  const result = { matched: plan.matched, missing: 0, moved: 0, checkedIn: 0, added: 0 };
  sqlite.transaction(() => {
    for (const x of plan.missing) {
      const i = storage.getImplantById(x);
      if (untouched(i) && i.status === "in" && i.location === c.location) { archive(i, "missing", staff); log(x, "count_missing", staff, `Not found in ${c.location} count: ${i.productName} ${i.size}`); storage.deleteImplant(x); result.missing++; }
    }
    for (const x of plan.move) {
      const i = storage.getImplantById(x);
      if (untouched(i) && i.status === "in") { storage.updateImplant(x, { location: c.location }); log(x, "updated", staff, `Location: ${i.location || "none"} → ${c.location} (count)`); result.moved++; }
    }
    for (const x of plan.checkin) {
      const i = storage.getImplantById(x);
      if (untouched(i) && i.status === "out") { storage.updateImplant(x, { status: "in", location: c.location, lastActionAt: now() }); log(x, "checked_in", staff, `Found in ${c.location} count`); result.checkedIn++; }
    }
    for (const a of plan.add) {
      const s = sqlite.prepare("SELECT * FROM count_scans WHERE id = ?").get(a.scanId) as any;
      if (s) result.added += addBoxes({ code: s.qr_data, qty: a.qty, product: findByGtin(parseGS1(s.qr_data).gtin) || JSON.parse(s.product) || { name: "Unknown product" }, lot: "", expiration: "", location: c.location, staff, notes: "Added from physical count" }).length;
    }
    sqlite.prepare("UPDATE count_sessions SET status = 'approved', approved_at = ?, approved_by = ?, result = ? WHERE id = ?").run(now(), staff, JSON.stringify(result), id);
  })();
  return result;
}

// ── Dashboard + export ──────────────────────────────────────────────────
export function stats() {
  const all = items(), inn = all.filter(i => i.status === "in"), good = inn.filter(i => !i.expired);
  const soon = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
  const trashed = all.filter(i => i.status === "trashed");
  const kinds: Record<string, number> = {};
  for (const i of good) kinds[i.kind] = (kinds[i.kind] || 0) + 1;
  const last = sqlite.prepare("SELECT MAX(approved_at) t FROM count_sessions WHERE status = 'approved'").get() as any;
  return {
    totalItems: all.length, inStock: good.length, checkedOut: all.filter(i => i.status === "out").length,
    expired: inn.filter(i => i.expired).length, expiringSoon: good.filter(i => i.expirationDate && i.expirationDate <= soon).length, kinds,
    trashed: trashed.length, trashedCost: trashed.reduce((s, i) => s + (parseFloat(i.cost.replace(/[^\d.]/g, "")) || 0), 0),
    stockValue: good.reduce((s, i) => s + (parseFloat((i.cost || "50").replace(/[^\d.]/g, "")) || 0), 0),
    wrongSize: all.filter(i => i.truth?.sizeWrong).length, lastCount: last?.t || null,
    countsToReview: (sqlite.prepare("SELECT COUNT(*) n FROM count_sessions WHERE status = 'review'").get() as any).n,
  };
}
export function csv() {
  const q = (v: any) => { const s = String(v ?? ""); return `"${(/^[=+\-@]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
  const rows: any[][] = [["Status", "Product", "Size", "REF", "Lot", "Expiration", "Location", "Cost", "Added by", "Added", "Last action"]];
  for (const i of items()) rows.push([i.status === "in" ? (i.expired ? "Expired" : "In stock") : i.status === "out" ? "Checked out" : "Discarded", i.realName, i.realSize, i.truth?.ref || i.refNumber, i.lotNumber, i.expirationDate, i.location, i.cost, i.addedBy, i.addedAt, i.lastActionAt]);
  for (const h of sqlite.prepare("SELECT * FROM usage_history ORDER BY at DESC").all() as any[]) rows.push([{ used: "Used", deleted: "Deleted", missing: "Not found in count" }[h.outcome as string], h.product_name, h.size, h.ref_number, h.lot_number, h.expiration_date, h.location, h.cost, h.added_by, h.added_at, h.at]);
  return "\ufeff" + rows.map(r => r.map(q).join(",")).join("\r\n");
}
