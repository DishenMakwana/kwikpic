import type { JSX } from "react";
import { PersonTimelineClient } from "@/components/PersonTimelineClient";
import { getPersonTimelineData } from "@/lib/peopleService";
import { getLibraryStats } from "@/lib/statsService";

export const dynamic = "force-dynamic";

export default async function PersonTimelinePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<JSX.Element> {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const personId = Number(id);
  const order = sp.order === "asc" ? "asc" : "desc";
  const rawFolder = typeof sp.folder === "string" ? sp.folder : "";
  const folderId = /^\d+$/.test(rawFolder) ? Number(rawFolder) : null;

  const [initialStats, initialTimeline] = await Promise.all([
    getLibraryStats().catch(() => null),
    Number.isFinite(personId)
      ? getPersonTimelineData(personId, undefined, order, { folderId }).catch(
          () => null
        )
      : Promise.resolve(null),
  ]);

  return (
    <PersonTimelineClient
      personId={personId}
      initialStats={initialStats}
      initialTimeline={initialTimeline}
    />
  );
}
