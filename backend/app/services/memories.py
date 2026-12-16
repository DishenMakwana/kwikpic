from __future__ import annotations

import hashlib
from datetime import date, datetime

from app.services.culling import score_photo_quality

DAILY_MEMORIES_LIMIT = 16


def pick_diverse_hero_shots(
    items: list[dict],
    limit: int = 18,
    min_gap_seconds: int = 30,
) -> list[dict]:
    """Select top-scoring hero shots while spacing out rapid bursts within the same folder."""
    if not items:
        return []
    ranked = sorted(
        items,
        key=lambda it: (
            -score_photo_quality(it),
            -float(it.get("taken_ts") or 0.0),
            int(it["photo_id"]),
        ),
    )

    picked: list[dict] = []
    picked_times: list[tuple[int, float]] = []
    overflow: list[dict] = []

    for item in ranked:
        fid = int(item.get("folder_id") or 0)
        ts = float(item.get("taken_ts") or 0.0)
        too_close = any(
            pf == fid and abs(ts - pts) < min_gap_seconds
            for pf, pts in picked_times
        )
        if too_close:
            overflow.append(item)
            continue
        picked.append(item)
        picked_times.append((fid, ts))
        if len(picked) >= limit:
            break

    # If still under limit (e.g., short single-burst event), fill from overflow
    if len(picked) < limit and overflow:
        for item in overflow:
            picked.append(item)
            if len(picked) >= limit:
                break

    # Order story chronologically (oldest -> newest) for natural playback
    picked.sort(key=lambda it: (float(it.get("taken_ts") or 0.0), int(it["photo_id"])))
    return [{k: v for k, v in it.items() if k != "taken_ts"} for it in picked]


def _daily_sort_key(today_str: str, memory: dict) -> tuple[int, str]:
    """Prioritize On This Day, then deterministically rotate remaining stories by date."""
    kind_priority = 0 if memory["kind"] == "on_this_day" else 1
    digest = hashlib.sha256(
        f"{today_str}:{memory['id']}".encode("utf-8")
    ).hexdigest()
    return (kind_priority, digest)


def _normalize_date(val: object) -> date | None:
    if isinstance(val, datetime):
        return val.date()
    if isinstance(val, date):
        return val
    if isinstance(val, str) and val:
        try:
            return date.fromisoformat(val[:10])
        except ValueError:
            return None
    return None


def build_memories_collections(
    source_data: dict,
    current_year: int,
    today_date: date | None = None,
    interactions: dict[str, dict] | None = None,
) -> tuple[list[dict], list[dict]]:
    """Build daily rotating memories (expiring viewed ones next day) + saved memories."""
    today = today_date or date.today()
    today_str = today.isoformat()
    inter_map = interactions or {}
    candidates: list[dict] = []

    # 1. On This Day / This Week Across Years
    for yr, raw_photos in sorted(
        source_data.get("on_this_day", {}).items(), key=lambda kv: -kv[0]
    ):
        hero = pick_diverse_hero_shots(raw_photos, limit=18, min_gap_seconds=20)
        if not hero:
            continue
        years_ago = current_year - yr
        title = (
            "1 Year Ago This Week"
            if years_ago == 1
            else f"{years_ago} Years Ago This Week"
        )
        candidates.append(
            {
                "id": f"otd-{yr}",
                "kind": "on_this_day",
                "title": title,
                "subtitle": f"Memories from {yr}",
                "cover_photo_id": int(hero[0]["photo_id"]),
                "photo_count": len(hero),
                "photos": hero,
            }
        )

    # 2. Major Event Highlights (stable IDs based on date + folder_id)
    for ev in source_data.get("events", []):
        hero = pick_diverse_hero_shots(ev.get("photos", []), limit=20, min_gap_seconds=30)
        if len(hero) < 3:
            continue
        ev_date_str = str(ev.get("event_date", ""))
        ev_folder_id = int(ev.get("folder_id") or 0)
        try:
            pretty_date = datetime.strptime(ev_date_str, "%Y-%m-%d").strftime("%b %d, %Y")
        except ValueError:
            pretty_date = ev_date_str
        folder_name = str(ev.get("folder_name") or "Event")
        candidates.append(
            {
                "id": f"event-{ev_date_str}-{ev_folder_id}",
                "kind": "event",
                "title": f"{folder_name} · {pretty_date}",
                "subtitle": f"Highlights from {int(ev.get('total_count', len(hero))):,} photos",
                "cover_photo_id": int(hero[0]["photo_id"]),
                "photo_count": len(hero),
                "photos": hero,
            }
        )

    # 3. People Spotlights
    for sp in source_data.get("people_spotlights", []):
        hero = pick_diverse_hero_shots(sp.get("photos", []), limit=16, min_gap_seconds=45)
        if len(hero) < 3:
            continue
        pname = str(sp.get("person_name") or "Person")
        candidates.append(
            {
                "id": f"person-{sp['person_id']}",
                "kind": "person",
                "title": f"Spotlight: {pname}",
                "subtitle": "Best portraits & candid moments",
                "cover_photo_id": int(hero[0]["photo_id"]),
                "photo_count": len(hero),
                "photos": hero,
            }
        )

    # 4. Year in Review
    for yr_item in source_data.get("years", []):
        yr_val = int(yr_item["year"])
        hero = pick_diverse_hero_shots(yr_item.get("photos", []), limit=16, min_gap_seconds=120)
        if len(hero) < 3:
            continue
        candidates.append(
            {
                "id": f"year-{yr_val}",
                "kind": "year",
                "title": f"Best of {yr_val}",
                "subtitle": f"Top moments from {int(yr_item.get('total_count', len(hero))):,} photos",
                "cover_photo_id": int(hero[0]["photo_id"]),
                "photo_count": len(hero),
                "photos": hero,
            }
        )

    daily_pool: list[dict] = []
    saved_memories: list[dict] = []

    for mem in candidates:
        meta = inter_map.get(mem["id"], {})
        if meta.get("dismissed"):
            continue
        seen_date = _normalize_date(meta.get("seen_date"))
        is_saved = bool(meta.get("saved", False))
        seen_today = seen_date == today
        expired = seen_date is not None and seen_date < today

        enriched = {
            **mem,
            "seen_today": seen_today,
            "saved": is_saved,
        }
        if is_saved:
            saved_memories.append(enriched)
        if not expired:
            daily_pool.append(enriched)

    daily_pool.sort(key=lambda m: _daily_sort_key(today_str, m))
    return daily_pool[:DAILY_MEMORIES_LIMIT], saved_memories
