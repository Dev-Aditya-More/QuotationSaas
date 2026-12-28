import { Suspense } from "react";
import Sidebar from "@/components/admin/Sidebar";
import { NavProgress } from "@/components/admin/NavProgress";
import Topbar from "@/components/admin/Topbar";
import { createClient } from "@/lib/supabase/server";
import { getActiveFinancialYear } from "@/lib/actions/financial-years";
import { getBusiness } from "@/lib/actions/business";
import { BusinessProvider } from "@/components/admin/BusinessProvider";
import { getPrintTheme } from "@/lib/actions/print-settings";
import { PrintThemeProvider } from "@/components/admin/PrintThemeProvider";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  // Only the email to show: the proxy has verified this session, and the database checks it again on every query.
  const [{ data }, activeFy, printTheme, business] = await Promise.all([
    supabase.auth.getSession(),
    getActiveFinancialYear(),
    getPrintTheme(),
    getBusiness(),
  ]);

  return (
    <BusinessProvider business={business}>
    <div className="flex min-h-screen">
      {/* Before paint: restore the hidden sidebar so the page does not jump (see SidebarToggle). */}
      <script
        dangerouslySetInnerHTML={{
          __html: `try{if(localStorage.getItem("admin-sidebar")==="collapsed")document.documentElement.dataset.sidebar="collapsed"}catch(e){}`,
        }}
      />
      <PrintThemeProvider theme={printTheme} />
      <Suspense fallback={null}>
        <NavProgress />
      </Suspense>
      <Sidebar />
      <div className="flex-1 min-w-0 flex flex-col">
        <Topbar
          fyLabel={activeFy?.label ?? "No financial year set"}
          businessName={business.name}
          userEmail={data.session?.user.email ?? "Admin"}
        />
        <main className="admin-main flex-1 p-4 md:p-6 max-w-[1400px] w-full mx-auto">{children}</main>
      </div>
    </div>
    </BusinessProvider>
  );
}
