import type { Implant } from "@shared/schema";
import { queryClient } from "@/lib/queryClient";

export interface Truth { name: string; size: string; ref: string; sizeWrong: boolean; refWrong: boolean }
export type Kind = "implant" | "mua" | "tibase" | "part";
export type Item = Implant & { truth: Truth | null; kind: Kind; sizeKey: string; realName: string; realSize: string; expired: boolean };
export interface Level { key: string; name: string; size: string; kind: Kind; refs: string[]; inStock: number; expired: number; target: number; custom: boolean; need: number; used90: number; usedYear: number; nextExpiry: string }
export interface LevelsData { levels: Level[]; chart: { key: string; name: string; diameter: string; length: string }[] }
export interface Stats {
  totalItems: number; inStock: number; checkedOut: number; expired: number; expiringSoon: number; kinds: Partial<Record<Kind, number>>;
  trashed: number; trashedCost: number; stockValue: number; wrongSize: number; lastCount: string | null; countsToReview: number;
}

export const LOCATIONS = ["Storage", "Lab Wall"] as const;
export const KIND_LABEL: Record<Kind, string> = { implant: "Implant", mua: "MUA", tibase: "Ti base", part: "Part" };
export const KIND_COLOR: Record<Kind, string> = {
  implant: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",
  mua: "bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300",
  tibase: "bg-teal-100 text-teal-800 dark:bg-teal-900/40 dark:text-teal-300",
  part: "bg-muted text-muted-foreground",
};
export const LINES = ["Helix Grand Morse", "Helix Short", "Helix GM Narrow", "Drive Grand Morse", "Titamax Grand Morse"];
export const LINE_LABEL: Record<string, string> = { "Helix Grand Morse": "Helix GM", "Helix Short": "Helix Short", "Helix GM Narrow": "Narrow", "Drive Grand Morse": "Drive GM", "Titamax Grand Morse": "Titamax" };

export const fmtDate = (iso: string) => {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? iso + "T12:00:00" : iso);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};
export const daysAgo = (iso: string) => {
  const n = Math.floor((Date.now() - new Date(iso).getTime()) / 864e5);
  return n <= 0 ? "today" : n === 1 ? "yesterday" : `${n} days ago`;
};
export const daysUntil = (day: string) => Math.ceil((new Date(day + "T12:00:00").getTime() - Date.now()) / 864e5);

/** "5x11.5", "ø5.0 × 11.5" and "Ø5.0×11.5mm" all find the same size. */
export const squash = (s: string) => s.toLowerCase().replace(/[ø\s]|mm/g, "").replace(/×/g, "x").replace(/(\d)\.0(?!\d)/g, "$1");
export const matchesSearch = (i: Item, q: string) => squash([i.brand, i.realName, i.realSize, i.lotNumber, i.refNumber, i.truth?.ref || "", i.location, i.supplier].join("|")).includes(squash(q));

export const refreshInventory = () => {
  for (const k of ["/api/implants", "/api/stats", "/api/activities", "/api/activities/implant", "/api/levels", "/api/counts", "/api/analytics/staff-summary"]) queryClient.invalidateQueries({ queryKey: [k] });
};
export const errorText = (e: any) => { const m = String(e?.message || e).replace(/^\d+: /, ""); try { return JSON.parse(m).error || m; } catch { return m; } };
