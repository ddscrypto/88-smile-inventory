import { LogoWide } from "@/components/logo";
import { PinPad } from "@/components/pin-pad";
import { apiRequest } from "@/lib/queryClient";
import { useSession } from "@/lib/session-context";
import { errorText } from "@/lib/inventory";

export default function LockScreen() {
  const { setMe } = useSession();
  return (
    <div className="fixed inset-0 bg-background flex flex-col items-center justify-center px-6 z-50">
      <div className="mb-4"><LogoWide height={52} /></div>
      <h1 className="text-xl font-bold tracking-tight mb-1">Implant Inventory</h1>
      <p className="text-[15px] text-muted-foreground mb-8">Enter PIN to continue</p>
      <PinPad onSubmit={async pin => {
        try { setMe(await (await apiRequest("POST", "/api/auth/unlock", { pin })).json()); } catch (e) { return errorText(e); }
      }} />
    </div>
  );
}
