import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, PageTitle } from "@/components/bits";
import { apiRequest } from "@/lib/queryClient";
import { useSession } from "@/lib/session-context";
import { useToast } from "@/hooks/use-toast";
import { errorText, refreshInventory, type Item } from "@/lib/inventory";

export default function SizeCheckPage() {
  const { isDoctor } = useSession();
  const { toast } = useToast();
  const { data: all = [], isLoading } = useQuery<Item[]>({ queryKey: ["/api/implants"] });
  const [busy, setBusy] = useState(false);
  const wrong = all.filter(i => i.truth?.sizeWrong), refs = all.filter(i => i.truth && !i.truth.sizeWrong).length;
  const groups = new Map<string, Item[]>();
  wrong.forEach(i => { const k = `${i.productName}|${i.size}>${i.sizeKey}`; groups.set(k, [...(groups.get(k) || []), i]); });
  const fix = async () => {
    setBusy(true);
    try { const r = await (await apiRequest("POST", "/api/barcode-check/fix", {})).json(); refreshInventory(); toast({ title: `Corrected ${r.fixed} boxes` }); } catch (e) { toast({ title: "Not corrected", description: errorText(e), variant: "destructive" }); }
    setBusy(false);
  };
  return (
    <div className="px-4 pt-5 pb-8 space-y-4">
      <PageTitle title="Size check" sub="Compares each entry with the barcode on its own box" />
      {isLoading ? null : !wrong.length && !refs ? <Card className="p-8 text-center"><p className="text-[17px] font-semibold">All sizes match their barcodes</p><Link href="/stock" className="inline-block mt-3 text-[15px] font-medium text-primary">See stock levels</Link></Card> : (
        <>
          {wrong.length > 0 && <Card className="p-4 text-[15px] leading-relaxed">The app's old size chart mixed up several Neodent numbers, so <b>{wrong.length} boxes were saved under the wrong product or size</b>. The boxes themselves are fine. Pull one and compare the label if you want to be sure.</Card>}
          {refs > 0 && <p className="text-[14px] text-muted-foreground">{refs} more have the right size but the wrong REF number. They are corrected at the same time.</p>}
          {isDoctor ? <Button className="w-full h-14 rounded-xl text-[17px] font-bold" disabled={busy} onClick={fix} data-testid="button-fix-all">{busy ? "Correcting…" : `Correct all ${wrong.length + refs}`}</Button> : <p className="text-[15px] font-medium">Dr. Destine approves the correction. Until then the app shows the barcode size.</p>}
          <Card className="divide-y divide-border/50">{Array.from(groups.values()).sort((a, b) => b.length - a.length).map(g => (
            <div key={g[0].id} className="px-4 py-3">
              <div className="flex items-center gap-2 text-[16px]"><span className="text-muted-foreground line-through">{g[0].size}</span><ArrowRight className="w-4 h-4 shrink-0 text-muted-foreground" /><b>{g[0].truth!.size}</b><span className="ml-auto text-[14px] font-semibold tabular-nums shrink-0">{g.length} box{g.length > 1 ? "es" : ""}</span></div>
              <p className="text-[13px] text-muted-foreground mt-0.5">{g[0].productName !== g[0].truth!.name ? `${g[0].productName} → ` : ""}{g[0].truth!.name} · REF {g[0].truth!.ref} · {g.length > 1 ? `${g.length} boxes, e.g. ` : ""}lot <Link href={`/implant/${g[0].id}`} className="text-primary font-medium">{g[0].lotNumber}</Link></p>
            </div>))}</Card>
        </>
      )}
    </div>
  );
}
