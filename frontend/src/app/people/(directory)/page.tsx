import type { JSX } from "react";
import { PeopleDirectoryClient } from "@/components/PeopleDirectoryClient";
import { getPeopleList } from "@/lib/peopleService";
import { getLibraryStats } from "@/lib/statsService";

export const dynamic = "force-dynamic";

export default async function PeoplePage(): Promise<JSX.Element> {
  const [initialStats, initialPeople] = await Promise.all([
    getLibraryStats().catch(() => null),
    getPeopleList().catch(() => null),
  ]);
  return (
    <PeopleDirectoryClient
      initialStats={initialStats}
      initialPeople={initialPeople}
    />
  );
}
