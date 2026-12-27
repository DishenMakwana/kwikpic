import type { JSX } from "react";
import { PlacesClient } from "@/components/PlacesClient";
import { getPeopleList } from "@/lib/peopleService";
import { getPlacesPoints } from "@/lib/placesService";
import { getLibraryStats } from "@/lib/statsService";

export const dynamic = "force-dynamic";

export default async function PlacesPage(): Promise<JSX.Element> {
  const [initialStats, initialPeople, initialPointsData] = await Promise.all([
    getLibraryStats().catch(() => null),
    getPeopleList().catch(() => null),
    getPlacesPoints().catch(() => null),
  ]);
  return (
    <PlacesClient
      initialStats={initialStats}
      initialPeople={initialPeople}
      initialPoints={initialPointsData?.points ?? null}
    />
  );
}
