import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Camera } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { CameraView } from "@/components/camera-view";
import { Card, PageTitle, Stepper } from "@/components/bits";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useSession } from "@/lib/session-context";
import { useToast } from "@/hooks/use-toast";
import { errorText, refreshInventory } from "@/lib/inventory";

interface Brief { id: number; name: string; size: string; lot: string; location: string; scannable: boolean }
interface Scan { id: number; qty: number; qr_data: string; product: { name: string; size: string; ref: string } | null; box_key: string }
interface Detail {
  session: { id: number; location: string; status: string; started_by: string; result: null | { matched: number; missing: number; moved: number; checkedIn: number; added: number } };
  scans: Scan[]; counted: number; expected: number;
  review: { matched: number; missing: Brief[]; move: Brief[]; checkin: Brief[]; add: { scanId: number; qty: number; name: string; size: string; lot: string; known: boolean }[] };
}
const label = (n: string, s: string) => (n.startsWith("MUA") ? n : `${n} ${s}`);

export default function CountPage({ params }: { params: { id: string } }) {
  const url = `/api/counts/${params.id}`;
  const { data } = useQuery<Detail>({ queryKey: [url], refetchInterval: q => (q.state.data?.session.status === "open" ? 6000 : false) });
  const { isDoctor } = useSession();
  const { toast } = useToast();
  const [, go] = useLocation();
  const [camera, setCamera] = useState(false);
  const [typed, setTyped] = useState("");
  const [repeat, setRepeat] = useState<number | null>(null);
  const [flash, setFlash] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const queue = useRef(Promise.resolve());

  const refresh = () => queryClient.invalidateQueries({ queryKey: [url] });
  const run = async (fn: () => Promise<any>) => { try { return await fn(); } catch (e) { toast({ title: errorText(e), variant: "destructive" }); } finally { await refresh(); } };
  // Scans are handled one at a time so fast scanning never loses a box
  const scan = (body: { code?: string; itemId?: number }) => { queue.current = queue.current.then(() => run(async () => {
    const r = await (await apiRequest("POST", `${url}/scan`, body)).json();
    setRepeat(r.repeat ? r.scanId : null); setFlash(r.scanId);
  })); };
  const qty = (s: Scan, n: number) => run(async () => { await apiRequest("PATCH", `${url}/scans/${s.id}`, { qty: n }); if (repeat === s.id) setRepeat(null); });
  const step = async (path: string, after?: () => void) => { setBusy(true); const r = await run(() => apiRequest("POST", `${url}/${path}`)); refreshInventory(); setBusy(false); if (r) after?.(); };

  if (!data) return null;
  const { session: s, scans, review: r } = data;
  const lot = (x: Scan) => x.box_key.split("|")[1] || "no lot";
  const byHand = r.missing.filter(m => !m.scannable);
  const rep = scans.find(x => x.id === repeat);

  if (s.status === "open") return (
    <div className="px-4 pt-5 pb-8 space-y-4">
      <PageTitle title={`Counting ${s.location}`} sub="Scan each box. Everything saves as you go." />
      <div className="grid grid-cols-2 gap-2 text-center">
        <Card className="py-3"><p className="text-[28px] font-bold tabular-nums" data-testid="text-counted">{data.counted}</p><p className="text-[14px] text-muted-foreground">counted</p></Card>
        <Card className="py-3"><p className="text-[28px] font-bold tabular-nums">{data.expected}</p><p className="text-[14px] text-muted-foreground">in the app</p></Card>
      </div>
      {camera ? <CameraView continuous short onCode={code => scan({ code })} /> : <button onClick={() => setCamera(true)} className="w-full rounded-2xl bg-primary text-primary-foreground py-7 flex flex-col items-center gap-2" data-testid="button-count-camera"><Camera className="w-9 h-9" /><span className="text-[17px] font-bold">Start scanning</span></button>}
      {rep && <Card className="p-4 border-2 border-primary space-y-3" role="status" data-testid="repeat-prompt"><p className="text-[16px]"><b>{label(rep.product?.name || "Unknown product", rep.product?.size || "")}</b>, lot {lot(rep)}, is already counted ({rep.qty}). Is this another box?</p><div className="grid grid-cols-2 gap-2"><Button className="h-12 rounded-xl text-[16px]" onClick={() => qty(rep, rep.qty + 1)} data-testid="button-repeat-yes">Yes, add 1</Button><Button variant="outline" className="h-12 rounded-xl text-[16px]" onClick={() => setRepeat(null)}>No, same box</Button></div></Card>}
      <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (typed.trim()) { scan({ code: typed.trim() }); setTyped(""); } }}>
        <Input aria-label="Lot number or barcode" value={typed} onChange={e => setTyped(e.target.value)} placeholder="Or type a lot number" className="h-12 rounded-xl text-[16px] bg-card" data-testid="input-count-code" /><Button type="submit" variant="outline" className="h-12 rounded-xl px-5" data-testid="button-count-code">Add</Button>
      </form>
      {scans.length > 0 && <Card className="divide-y divide-border/50" data-testid="count-list">{scans.map(x => (
        <div key={x.id} className={`px-4 py-3 flex items-center gap-3 ${x.id === flash ? "bg-primary/5" : ""}`}>
          <span className="flex-1 min-w-0"><span className="block text-[16px] font-semibold">{x.product ? label(x.product.name, x.product.size) : "Unknown product"}</span><span className="block text-[13px] text-muted-foreground">Lot {lot(x)}</span></span>
          <Stepper value={x.qty} onChange={n => qty(x, n)} max={200} label={`Lot ${lot(x)}`} />
        </div>))}</Card>}
      {byHand.length > 0 && <div><h2 className="text-[17px] font-bold mb-2">No barcode, check by eye</h2><Card className="divide-y divide-border/50">{byHand.map(m => <div key={m.id} className="px-4 py-3 flex items-center gap-3"><span className="flex-1 text-[15px]"><b>{label(m.name, m.size)}</b><span className="block text-[13px] text-muted-foreground">Lot {m.lot || "—"}</span></span><Button variant="outline" className="h-11 rounded-xl" onClick={() => scan({ itemId: m.id })}>Found it</Button></div>)}</Card></div>}
      <Button className="w-full h-14 rounded-xl text-[17px] font-bold" disabled={!scans.length || busy} onClick={() => { setCamera(false); queue.current.then(() => step("finish")); }} data-testid="button-finish-count">Finish and review</Button>
      <Confirm title="Discard this count?" text="The scans in this count are thrown away. Your inventory does not change." action="Discard count" onYes={() => step("cancel", () => go("/counts"))}><button className="w-full text-[15px] text-muted-foreground py-2">Discard this count</button></Confirm>
    </div>
  );

  if (s.status !== "review") return (
    <div className="px-4 pt-5 pb-8 space-y-4">
      <PageTitle title={`${s.location} count`} sub={s.status === "approved" ? "Approved and applied" : "Discarded"} />
      {s.result && <Card className="divide-y divide-border/50" data-testid="count-result">{([["Matched", s.result.matched], ["Taken off the list", s.result.missing], [`Moved to ${s.location}`, s.result.moved], ["Put back in stock", s.result.checkedIn], ["Added", s.result.added]] as const).map(([t, n]) => <div key={t} className="flex justify-between px-4 py-3 text-[16px]"><span>{t}</span><b className="tabular-nums">{n}</b></div>)}</Card>}
      <Button className="w-full h-12 rounded-xl" onClick={() => go("/stock")}>See stock levels</Button>
    </div>
  );

  const Section = ({ title, note, list }: { title: string; note: string; list: { k: string; t: string; d: string }[] }) => list.length ? <div><h2 className="text-[17px] font-bold">{title} ({list.length})</h2><p className="text-[14px] text-muted-foreground mb-2">{note}</p><Card className="divide-y divide-border/50">{list.map(x => <div key={x.k} className="px-4 py-3"><p className="text-[16px] font-semibold">{x.t}</p><p className="text-[13px] text-muted-foreground">{x.d}</p></div>)}</Card></div> : null;
  const changes = r.missing.length + r.move.length + r.checkin.length + r.add.length;
  return (
    <div className="px-4 pt-5 pb-8 space-y-5">
      <PageTitle title={`Review ${s.location}`} sub={`${r.matched} boxes match. ${changes ? "These do not:" : "Everything matches."}`} />
      <Section title="Not on the shelf" note="Taken off the list and kept in the history." list={r.missing.map(m => ({ k: "m" + m.id, t: label(m.name, m.size), d: `Lot ${m.lot || "—"}` }))} />
      <Section title={`Found here, listed elsewhere`} note={`Location changes to ${s.location}.`} list={r.move.map(m => ({ k: "v" + m.id, t: label(m.name, m.size), d: `Lot ${m.lot || "—"} · was ${m.location || "no location"}` }))} />
      <Section title="Found here, marked checked out" note="Goes back in stock." list={r.checkin.map(m => ({ k: "c" + m.id, t: label(m.name, m.size), d: `Lot ${m.lot || "—"}` }))} />
      <Section title="Not in the app" note="Added to the inventory." list={r.add.map(a => ({ k: "a" + a.scanId, t: `${a.qty} × ${label(a.name, a.size)}`, d: `Lot ${a.lot || "—"}` }))} />
      {isDoctor ? <Confirm title="Apply this count?" text={changes ? `${r.missing.length} taken off, ${r.move.length} moved, ${r.checkin.length} put back, ${r.add.reduce((n, a) => n + a.qty, 0)} added.` : "Nothing changes. The count is saved as done."} action="Apply count" onYes={() => step("approve")}><Button className="w-full h-14 rounded-xl text-[17px] font-bold" disabled={busy} data-testid="button-approve-count">Apply this count</Button></Confirm>
        : <Card className="p-4 text-[15px]"><b>Saved for Dr. Destine.</b> The inventory changes once he approves it.</Card>}
      <Button variant="outline" className="w-full h-12 rounded-xl" disabled={busy} onClick={() => step("reopen")} data-testid="button-reopen">Keep counting</Button>
    </div>
  );
}

function Confirm({ title, text, action, onYes, children }: { title: string; text: string; action: string; onYes: () => void; children: React.ReactNode }) {
  return <AlertDialog><AlertDialogTrigger asChild>{children}</AlertDialogTrigger><AlertDialogContent className="w-[calc(100%-2rem)] max-w-sm rounded-2xl"><AlertDialogHeader><AlertDialogTitle>{title}</AlertDialogTitle><AlertDialogDescription className="text-[15px]">{text}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel className="h-11 rounded-xl">Go back</AlertDialogCancel><AlertDialogAction className="h-11 rounded-xl" onClick={onYes} data-testid="button-confirm">{action}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>;
}
