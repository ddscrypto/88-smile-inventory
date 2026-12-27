import { Switch, Route, Router } from "wouter";
import { useHashLocation } from "wouter/use-hash-location";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import Dashboard from "@/pages/dashboard";
import Scanner from "@/pages/scanner";
import ItemsPage from "@/pages/items";
import ImplantDetail from "@/pages/implant-detail";
import ActivityPage from "@/pages/activity";
import StaffReportPage from "@/pages/staff-report";
import SettingsPage from "@/pages/settings";
import LibraryPage from "@/pages/library";
import CheckedOutPage from "@/pages/checked-out";
import SearchPage from "@/pages/search-page";
import NotificationsPage from "@/pages/notifications";
import MenuPage from "@/pages/menu-page";
import AppLayout from "@/components/app-layout";
import LockScreen from "@/pages/lock-screen";
import StockPage from "@/pages/stock";
import CountsPage from "@/pages/counts";
import CountPage from "@/pages/count";
import SizeCheckPage from "@/pages/size-check";
import StaffLogin from "@/pages/staff-login";
import { SessionProvider, useSession } from "@/lib/session-context";

function AppRouter() {
  return (
    <AppLayout>
      <Switch>
        <Route path="/" component={Dashboard} />
        <Route path="/scan" component={Scanner} />
        <Route path="/items" component={ItemsPage} />
        <Route path="/inventory" component={ItemsPage} />
        <Route path="/search" component={SearchPage} />
        <Route path="/notifications" component={NotificationsPage} />
        <Route path="/menu" component={MenuPage} />
        <Route path="/implant/:id" component={ImplantDetail} />
        <Route path="/activity" component={ActivityPage} />
        <Route path="/staff-report" component={StaffReportPage} />
        <Route path="/settings" component={SettingsPage} />
        <Route path="/checked-out" component={CheckedOutPage} />
        <Route path="/stock" component={StockPage} />
        <Route path="/counts" component={CountsPage} />
        <Route path="/counts/:id" component={CountPage} />
        <Route path="/size-check" component={SizeCheckPage} />
        <Route path="/library" component={LibraryPage} />
        <Route component={NotFound} />
      </Switch>
    </AppLayout>
  );
}

function AppGate() {
  const { loading, failed, retry, unlocked, isLoggedIn } = useSession();
  if (loading) return <div className="fixed inset-0 bg-background" />;
  if (failed) return (
    <div className="fixed inset-0 bg-background flex flex-col items-center justify-center gap-4 px-8 text-center">
      <p className="text-[17px] font-semibold">Can't reach the inventory</p>
      <p className="text-[15px] text-muted-foreground">Check the connection, then try again.</p>
      <button onClick={retry} className="h-11 px-6 rounded-xl bg-primary text-primary-foreground font-semibold">Try again</button>
    </div>
  );
  if (!unlocked) return <LockScreen />;
  if (!isLoggedIn) return <StaffLogin />;
  return <Router hook={useHashLocation}><AppRouter /></Router>;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <SessionProvider>
          <Toaster />
          <AppGate />
        </SessionProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
