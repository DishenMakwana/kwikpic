import type { JSX } from "react";
import { PlacesClient } from "@/components/PlacesClient";
import { getPeopleList } from "@/lib/peopleService";
import { getLibraryStats } from "@/lib/statsService";

export const dynamic = "force-dynamic";

export default async function PlacesPage(): Promise<JSX.Element> {
  const [initialStats, initialPeople] = await Promise.all([
    getLibraryStats().catch(() => null),
    getPeopleList().catch(() => null),
  ]);
  return (
    <PlacesClient initialStats={initialStats} initialPeople={initialPeople} />
  );
}
