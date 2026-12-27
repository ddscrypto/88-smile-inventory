import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { AlertTriangle, ArrowDownLeft, ArrowLeft, ArrowUpRight, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Card } from "@/components/bits";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useSession } from "@/lib/session-context";
import { useToast } from "@/hooks/use-toast";
import { errorText, fmtDate, LOCATIONS, refreshInventory, type Item } from "@/lib/inventory";
import { ACTION_LABEL } from "@/pages/activity";
import type { Activity, Implant } from "@shared/schema";

export default function ImplantDetail({ params }: { params: { id: string } }) {
  const id = Number(params.id);
  const { isDoctor } = useSession();
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const { data: item, isLoading } = useQuery<Item>({ queryKey: ["/api/implants", id] });
  const { data: history = [] } = useQuery<Activity[]>({ queryKey: ["/api/activities/implant", id] });
  const [form, setForm] = useState<Partial<Implant> | null>(null);
  const [ask, setAsk] = useState<"trash" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);
  const back = () => (window.history.length > 1 ? window.history.back() : navigate("/items"));

  const run = async (method: string, path: string, body: unknown, done: string, after?: () => void) => {
    setBusy(true);
    try { await apiRequest(method, path, body); refreshInventory(); toast({ title: done }); after?.(); }
    catch (e) { toast({ title: "Not saved", description: errorText(e), variant: "destructive" }); }
    setBusy(false);
  };
  const act = (a: string, done: string) => run("POST", `/api/implants/${id}/${a}`, undefined, done);

  if (isLoading) return <div className="p-4 space-y-4"><Skeleton className="h-8 w-32" /><Skeleton className="h-48 rounded-2xl" /></div>;
  if (!item) return <div className="p-6 text-center space-y-4 pt-20"><p className="text-[17px] font-semibold">This box is no longer in the list</p><p className="text-[15px] text-muted-foreground">Checked-out boxes leave the list after 48 hours.</p><Button className="h-11 rounded-xl" onClick={() => navigate("/items")}>Go to items</Button></div>;

  const t = item.truth?.sizeWrong ? item.truth : null;
  const status = { in: ["In stock", "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200"], out: ["Checked out", "bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-100"], trashed: ["Discarded", "bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200"] }[item.status] || [item.status, "bg-muted"];
  const set = (k: keyof Implant) => (e: { target: { value: string } }) => setForm(f => ({ ...f, [k]: e.target.value }));
  const fields: [keyof Implant, string, string?][] = [["productName", "Product"], ["size", "Size"], ["diameter", "Diameter"], ["length", "Length"], ["refNumber", "REF"], ["lotNumber", "Lot number"], ["expirationDate", "Expires", "date"], ["brand", "Brand"], ["supplier", "Supplier"], ...(isDoctor ? [["cost", "Cost ($)"] as [keyof Implant, string]] : [])];
  const info: [string, string][] = [["Lot", item.lotNumber], ["Expires", fmtDate(item.expirationDate)], ["Location", item.location], ["REF", item.truth?.ref || item.refNumber], ["Supplier", item.supplier], ["Added by", item.addedBy === "Unknown" ? "" : item.addedBy], ["Added", fmtDate(item.addedAt)], ...(isDoctor ? [["Cost", item.cost ? `$${item.cost.replace("$", "")}` : ""] as [string, string]] : [])];

  return (
    <div className="px-4 pt-4 pb-8 space-y-4">
      <div className="flex items-center justify-between -ml-2">
        <button onClick={back} className="h-11 px-2 flex items-center gap-1 text-[15px] font-medium text-primary" data-testid="button-back"><ArrowLeft className="w-5 h-5" />Back</button>
        <span className={`text-[14px] font-semibold px-3 py-1 rounded-full ${status[1]}`} data-testid="text-status">{status[0]}</span>
      </div>
      <div><p className="text-[15px] text-muted-foreground">{item.brand} {item.realName}</p><h1 className="text-[32px] font-bold tracking-tight leading-tight" data-testid="text-implant-size">{item.realSize || "No size"}</h1></div>

      {item.expired && item.status === "in" && <div className="rounded-xl bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-200 px-4 py-3 flex gap-2.5 text-[15px] font-medium"><AlertTriangle className="w-5 h-5 shrink-0" />Expired {fmtDate(item.expirationDate)}. Do not place it.</div>}
      {t && <Card className="p-4 space-y-3" data-testid="size-mismatch"><p className="text-[15px]">Saved as <b>{item.productName} {item.size}</b>, but the box barcode is <b>{t.name} {t.size}</b> (REF {t.ref}).</p>
        {isDoctor ? <div className="grid grid-cols-2 gap-2"><Button className="h-11 rounded-xl" disabled={busy} onClick={() => run("POST", "/api/barcode-check/fix", { ids: [id] }, "Size corrected")}>Correct it</Button><Button variant="outline" className="h-11 rounded-xl" disabled={busy} onClick={() => run("POST", `/api/barcode-check/keep/${id}`, undefined, "Kept as saved")}>Keep as saved</Button></div> : <p className="text-[14px] text-muted-foreground">Go by the label on the box. Dr. Destine can correct the record.</p>}</Card>}

      {!form && <div className="space-y-2">
        {item.status === "in" && <Button onClick={() => act("checkout", "Checked out")} disabled={busy} className="w-full h-14 rounded-xl text-[17px] font-bold" data-testid="button-checkout-detail"><ArrowUpRight className="w-5 h-5 mr-2" />Check out</Button>}
        {item.status === "out" && <><Button onClick={() => act("checkin", "Back in stock")} disabled={busy} className="w-full h-14 rounded-xl text-[17px] font-bold" data-testid="button-checkin-detail"><ArrowDownLeft className="w-5 h-5 mr-2" />Put back in stock</Button>
          <Button onClick={() => setAsk("trash")} disabled={busy} variant="outline" className="w-full h-12 rounded-xl text-[16px] font-semibold text-red-700 dark:text-red-300 border-red-300" data-testid="button-trash"><AlertTriangle className="w-5 h-5 mr-2" />Surgical discard</Button></>}
        {item.status === "trashed" && <Button onClick={() => act("checkin", "Back in stock")} disabled={busy} variant="outline" className="w-full h-12 rounded-xl text-[16px]">Undo discard, put back in stock</Button>}
      </div>}

      {form ? (
        <Card className="p-4"><form className="space-y-4" onSubmit={e => { e.preventDefault(); const { id: _i, truth, kind, sizeKey, realName, realSize, expired, status: _s, ...body } = form as any; run("PATCH", `/api/implants/${id}`, body, "Saved", () => setForm(null)); }}>
          <div className="grid grid-cols-2 gap-3">{fields.map(([k, l, type]) => <label key={k} className={`text-[14px] font-medium space-y-1.5 ${k === "productName" ? "col-span-2" : ""}`}>{l}<Input type={type || "text"} value={String(form[k] ?? "")} onChange={set(k)} className="h-12 rounded-xl text-[16px]" data-testid={`edit-${k}`} /></label>)}
            <label className="text-[14px] font-medium space-y-1.5">Location<select value={form.location || ""} onChange={set("location")} className="w-full h-12 rounded-xl border border-input bg-background px-3 text-[16px]" data-testid="edit-location"><option value="">None</option>{LOCATIONS.map(l => <option key={l}>{l}</option>)}{form.location && !LOCATIONS.includes(form.location as any) && <option>{form.location}</option>}</select></label></div>
          <label className="block text-[14px] font-medium space-y-1.5">Notes<Input value={form.notes || ""} onChange={set("notes")} className="h-12 rounded-xl text-[16px]" /></label>
          <div className="grid grid-cols-2 gap-2"><Button type="button" variant="outline" className="h-12 rounded-xl" onClick={() => setForm(null)}>Cancel</Button><Button type="submit" disabled={busy} className="h-12 rounded-xl" data-testid="button-save-edit">Save</Button></div>
        </form></Card>
      ) : (
        <Card className="p-4"><dl className="grid grid-cols-2 gap-x-4 gap-y-4">{info.map(([l, v]) => <div key={l} className="min-w-0"><dt className="text-[14px] text-muted-foreground">{l}</dt><dd className="text-[16px] font-semibold break-words">{v || "—"}</dd></div>)}</dl>
          {item.notes && <p className="text-[15px] mt-4 pt-3 border-t border-border/50">{item.notes}</p>}
          <div className="flex gap-2 mt-4 pt-3 border-t border-border/50"><Button variant="ghost" className="h-11 rounded-xl flex-1" onClick={() => setForm({ ...item })} data-testid="button-edit"><Pencil className="w-4 h-4 mr-2" />Edit</Button>{isDoctor && <Button variant="ghost" className="h-11 rounded-xl flex-1 text-red-700 dark:text-red-300" onClick={() => setAsk("delete")} data-testid="button-delete"><Trash2 className="w-4 h-4 mr-2" />Delete</Button>}</div></Card>
      )}

      {history.length > 0 && <section><h2 className="text-[17px] font-bold mb-2">History</h2><Card className="divide-y divide-border/50">{history.map(a => <div key={a.id} className="px-4 py-3 flex justify-between gap-3"><span className="min-w-0"><span className="block text-[15px] font-semibold">{ACTION_LABEL[a.action] || a.action}</span><span className="block text-[13px] text-muted-foreground break-words">{a.staffName === "Unknown" ? "No name recorded" : a.staffName}{a.notes ? ` · ${a.notes}` : ""}</span></span><span className="text-[13px] text-muted-foreground shrink-0">{fmtDate(a.timestamp)}</span></div>)}</Card></section>}

      <AlertDialog open={!!ask} onOpenChange={o => !o && setAsk(null)}><AlertDialogContent className="w-[calc(100%-2rem)] max-w-sm rounded-2xl">
        <AlertDialogHeader><AlertDialogTitle>{ask === "trash" ? "Mark as surgical discard?" : "Delete this box?"}</AlertDialogTitle><AlertDialogDescription className="text-[15px]">{ask === "trash" ? "Use this when the implant was opened in surgery but not placed. It counts toward the discard total." : "It leaves the inventory. A record stays in the export."}</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel className="h-11 rounded-xl">Go back</AlertDialogCancel><AlertDialogAction className="h-11 rounded-xl bg-red-700 text-white hover:bg-red-800" data-testid="button-confirm" onClick={() => (ask === "trash" ? act("trash", "Logged as surgical discard") : run("DELETE", `/api/implants/${id}`, undefined, "Deleted", () => { queryClient.removeQueries({ queryKey: ["/api/implants", id] }); navigate("/items"); }))}>{ask === "trash" ? "Mark as discard" : "Delete"}</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent></AlertDialog>
    </div>
  );
}
