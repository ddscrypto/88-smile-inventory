import { createContext, useContext, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";

export interface Me { unlocked: boolean; staff: { id: number; name: string; role: string } | null }
interface SessionContextType { loading: boolean; failed: boolean; retry: () => void; unlocked: boolean; staffName: string; staffRole: string; isLoggedIn: boolean; isDoctor: boolean; setMe: (m: Me) => void; logout: () => void }

const SessionContext = createContext<SessionContextType>({} as SessionContextType);
export const useSession = () => useContext(SessionContext);

export function SessionProvider({ children }: { children: ReactNode }) {
  const { data, isLoading, isError, refetch } = useQuery<Me>({ queryKey: ["/api/auth/me"], retry: 2 });
  const setMe = (m: Me) => {
    queryClient.removeQueries({ predicate: q => q.queryKey[0] !== "/api/auth/me" }); // never show one person's view to the next
    queryClient.setQueryData(["/api/auth/me"], m);
  };
  const staff = data?.staff;
  return (
    <SessionContext.Provider value={{
      loading: isLoading, failed: isError && !data, retry: () => refetch(), unlocked: !!data?.unlocked, staffName: staff?.name || "", staffRole: staff?.role || "", isLoggedIn: !!staff, isDoctor: staff?.role === "dentist",
      setMe, logout: () => { apiRequest("POST", "/api/auth/logout").finally(() => setMe({ unlocked: true, staff: null })); },
    }}>{children}</SessionContext.Provider>
  );
}
