import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { CapillaryApp } from "../CapillaryApp";
import { logout, useAuth } from "../auth/AuthGate";
import { api } from "../api";
import { SalonWelcome } from "../SalonWelcome";
import { CreditReturnNotice } from "../ProMode";

function Entry() {
  const auth = useAuth();
  const staff = auth.status === "ready" ? auth.staff : null;
  const [page, setPage] = useState<"welcome" | "list" | "new">(
    staff?.role === "admin" ? "list" : "welcome"
  );
  const salon = staff?.role !== "admin" && !!staff?.salonId;
  const { data } = useQuery({
    queryKey: ["welcomeSalon", staff?.uid, staff?.role, staff?.salonId],
    queryFn: () => api.getMyAccess(),
    enabled: salon && page === "welcome",
    retry: false,
    refetchOnWindowFocus: false,
  });
  if (!staff) return null;
  if (page !== "welcome") {
    return <CapillaryApp initialView={page} onHome={() => {
      setPage("welcome");
      window.scrollTo({ top: 0 });
    }} />;
  }
  const name = salon && data?.role === staff.role && data.salonId === staff.salonId
    ? data.salonName?.trim() : undefined;
  return <>
    <CreditReturnNotice />
    <SalonWelcome name={name} onStart={() => setPage("new")} onLogout={() => void logout()} />
  </>;
}

export function HomePage() {
  const [queryClient] = useState(() => new QueryClient());
  return (
    <div className="app-shell">
      <QueryClientProvider client={queryClient}>
        <Entry />
      </QueryClientProvider>
    </div>
  );
}
