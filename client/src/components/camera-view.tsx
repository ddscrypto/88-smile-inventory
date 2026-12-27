import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

/** Live barcode camera. Mounts = camera on, unmounts = camera off. */
export function CameraView({ onCode, continuous = false, short = false }: { onCode: (code: string) => void; continuous?: boolean; short?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const handler = useRef(onCode);
  handler.current = onCode;
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let scanner: any, gone = false;
    import("@/lib/barcode-scanner").then(({ BarcodeScanner }) => {
      if (gone || !box.current) return;
      scanner = new BarcodeScanner({ continuous, onResult: (t: string) => { try { navigator.vibrate?.(60); } catch {} handler.current(t); }, onError: (e: string) => setError(e || "Could not open the camera") });
      return scanner.start(box.current);
    }).catch(e => { if (!gone) setError(e?.message || "Could not open the camera"); });
    return () => { gone = true; try { scanner?.stop(); } catch {} };
  }, [continuous, attempt]);

  if (error) return (
    <div className="rounded-2xl border border-border bg-card p-5 text-center space-y-3">
      <p className="text-[15px] font-semibold">The camera did not open</p>
      <p className="text-[14px] text-muted-foreground">Allow camera access for this site, or type the lot number below.</p>
      <Button variant="outline" className="h-11 rounded-xl" onClick={() => { setError(""); setAttempt(a => a + 1); }}>Try again</Button>
    </div>
  );
  return (
    <div className={`relative w-full overflow-hidden rounded-2xl bg-black ${short ? "aspect-[4/3]" : "aspect-square"}`}>
      <div ref={box} className="absolute inset-0" />
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <div className="h-[62%] aspect-square rounded-2xl border-[3px] border-white/90 shadow-[0_0_0_999px_rgba(0,0,0,0.25)]" />
      </div>
      <p className="absolute bottom-3 inset-x-0 text-center text-[14px] font-medium text-white">Point at the square code on the box</p>
    </div>
  );
}
