import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Staff } from "@shared/schema";
import { Skeleton } from "@/components/ui/skeleton";
import { LogoWide } from "@/components/logo";
import { PinPad } from "@/components/pin-pad";
import { apiRequest } from "@/lib/queryClient";
import { useSession } from "@/lib/session-context";
import { errorText } from "@/lib/inventory";

export default function StaffLogin() {
  const { setMe } = useSession();
  const { data: staff = [], isLoading } = useQuery<Staff[]>({ queryKey: ["/api/staff"] });
  const [pinFor, setPinFor] = useState<Staff | null>(null);
  const [error, setError] = useState("");

  const signIn = async (s: Staff, pin?: string): Promise<string | void> => {
    try { setMe(await (await apiRequest("POST", "/api/auth/staff", { id: s.id, pin })).json()); }
    catch (e: any) {
      if (!pin && String(e.message).includes("needPin")) { setPinFor(s); return; }
      return errorText(e);
    }
  };

  return (
    <div className="fixed inset-0 bg-background z-50 overflow-y-auto">
      <div className="flex flex-col items-center px-6 pt-10 pb-8">
        <div className="mb-3"><LogoWide height={38} /></div>
        {pinFor ? (
          <>
            <h1 className="text-[22px] font-bold tracking-tight mb-1">{pinFor.name}</h1>
            <p className="text-[15px] text-muted-foreground mb-6">Enter your personal PIN</p>
            <PinPad onSubmit={pin => signIn(pinFor, pin)} />
            <button onClick={() => setPinFor(null)} className="text-[15px] font-medium text-primary p-3">Back to names</button>
          </>
        ) : (
          <>
            <h1 className="text-[22px] font-bold tracking-tight mb-1">Who's working?</h1>
            <p className="text-[15px] text-muted-foreground mb-5">Tap your name. Everything you do is logged to you.</p>
            {error && <p role="alert" className="text-[15px] text-red-600 mb-3">{error}</p>}
            <div className="grid grid-cols-2 gap-3 w-full max-w-sm">
              {isLoading ? [1, 2, 3, 4].map(i => <Skeleton key={i} className="h-[72px] rounded-2xl" />) : staff.map(s => (
                <button key={s.id} onClick={async () => setError((await signIn(s)) || "")} data-testid={`staff-login-${s.id}`}
                  className={`rounded-2xl border p-3 flex items-center gap-3 text-left bg-card active:scale-[0.97] transition-transform ${s.role === "dentist" ? "border-primary/40 col-span-2" : "border-border"}`}>
                  <span className={`w-10 h-10 shrink-0 rounded-full flex items-center justify-center text-[16px] font-bold ${s.role === "dentist" ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"}`}>{s.name.replace(/^Dr\.?\s*/, "").charAt(0)}</span>
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold truncate">{s.name}</span>
                    <span className="block text-[13px] text-muted-foreground capitalize">{s.role === "dentist" ? "Admin" : s.role}</span>
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
