import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/app-shell";
import { PageFinder } from "@/components/page-finder";

export default async function AllPages({ searchParams }: { searchParams: Promise<{ ws?: string }> }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { ws } = await searchParams;

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Find a tool</h1>
      </header>
      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-4xl w-full mx-auto">
        <PageFinder wsQuery={typeof ws === "string" ? `?ws=${encodeURIComponent(ws)}` : ""} />
      </main>
    </AppShell>
  );
}
