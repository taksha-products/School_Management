"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { JSX, ReactNode } from "react";

import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { getStaffNavItems } from "@/components/layout/staffNav";
import { OrgThemeProvider } from "@/components/OrgThemeProvider";
import { bootstrapSession, subscribeUser, syncSessionUser } from "@/lib/auth";

const StaffLayout = ({ children }: { children: ReactNode }): JSX.Element => {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  // Re-render the menu when a session refresh brings changed permissions.
  const [, setUserVersion] = useState(0);

  useEffect(() => subscribeUser(() => setUserVersion((v) => v + 1)), []);

  // Pick up permission changes an admin made while this person is signed in.
  const pathname = usePathname();
  useEffect(() => {
    if (ready) {
      void syncSessionUser();
    }
  }, [pathname, ready]);

  useEffect(() => {
    void bootstrapSession().then((user) => {
      if (!user || user.role !== "staff") {
        router.replace("/login");
        return;
      }
      setReady(true);
    });
  }, [router]);

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <p className="text-sm text-gray-500">Loading...</p>
      </div>
    );
  }

  return (
    <OrgThemeProvider>
      <div className="flex h-screen overflow-hidden bg-gray-50">
        <Sidebar
          legacyItems={getStaffNavItems()}
          whiteLabel
          roleBadge="Staff"
          mobileOpen={mobileNavOpen}
          onMobileClose={() => setMobileNavOpen(false)}
        />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <Header portalLabel="Staff Portal" onMenuClick={() => setMobileNavOpen(true)} />
          <main className="min-h-0 flex-1 overflow-y-auto bg-gray-50">{children}</main>
        </div>
      </div>
    </OrgThemeProvider>
  );
};

export default StaffLayout;
