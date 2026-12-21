import Sidebar from "@/components/dashboard/sidebar";
import AiQuotaBanner from "@/components/dashboard/ai/AiQuotaBanner";
import { isAuthorized } from "@/lib/isAuthorized";
import { redirect } from "next/navigation";
import React, { Suspense } from "react";

export default async function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Protect every dashboard route on the server, before any page renders.
  const user = await isAuthorized();
  if (!user) redirect("/api/auth");

  return (
    <div
      className="min-h-screen font-sans antialiased text-zinc-800 dark:text-zinc-100 selection:bg-zinc-200 dark:selection:bg-zinc-800 flex transition-colors duration-200"
      style={{ backgroundColor: "var(--db-bg)" }}
    >
      <Sidebar />
      <div className="flex-1 flex flex-col w-full">
        {/* The key check may call OpenRouter: don't hold the page for it. */}
        <Suspense fallback={null}>
          <AiQuotaBanner organizationId={user.organization_id} />
        </Suspense>
        <main className="flex-1">{children}</main>
      </div>
    </div>
  );
}
