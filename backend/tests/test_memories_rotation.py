from datetime import date, timedelta

from app.services.memories import build_memories_collections


def _fake_photo(pid: int, ts: float) -> dict:
    return {
        "photo_id": pid,
        "folder_id": 1,
        "path": f"/tmp/{pid}.jpg",
        "filename": f"{pid}.jpg",
        "width": 1200,
        "height": 800,
        "taken_at": "2026-02-02T10:00:00+00:00",
        "taken_ts": ts,
        "is_favorite": False,
        "face_count": 0,
        "max_blur_score": 12.0,
        "avg_det_score": 0.9,
        "min_yaw_ratio": 0.8,
        "max_eye_span_ratio": 0.5,
    }


def test_daily_memories_rotation_and_next_day_expiration() -> None:
    events = [
        {
            "event_date": f"2026-01-{day:02d}",
            "folder_id": 7,
            "folder_name": "Trip",
            "total_count": 30,
            "photos": [_fake_photo(day * 100 + i, 1700000000 + i * 60) for i in range(5)],
        }
        for day in range(1, 22)
    ]
    source_data = {
        "on_this_day": {},
        "events": events,
        "people_spotlights": [],
        "years": [],
    }

    day1 = date(2026, 12, 10)
    day2 = day1 + timedelta(days=1)

    # Day 1: returns 16 daily memories
    daily_d1, saved_d1 = build_memories_collections(
        source_data, current_year=2026, today_date=day1, interactions={}
    )
    assert len(daily_d1) == 16
    assert saved_d1 == []

    viewed_id = daily_d1[0]["id"]
    saved_id = daily_d1[1]["id"]
    interactions = {
        viewed_id: {"seen_date": day1, "saved": False, "dismissed": False},
        saved_id: {"seen_date": day1, "saved": True, "dismissed": False},
    }

    # Same day: viewed memory remains visible with seen_today=True
    same_day, saved_same = build_memories_collections(
        source_data, current_year=2026, today_date=day1, interactions=interactions
    )
    same_map = {m["id"]: m for m in same_day}
    assert viewed_id in same_map
    assert same_map[viewed_id]["seen_today"] is True
    assert len(saved_same) == 1
    assert saved_same[0]["id"] == saved_id

    # Next day: viewed memories expire from daily feed, fresh unseen ones rotate in, saved stays in saved_memories
    daily_d2, saved_d2 = build_memories_collections(
        source_data, current_year=2026, today_date=day2, interactions=interactions
    )
    d2_ids = {m["id"] for m in daily_d2}
    assert viewed_id not in d2_ids
    assert saved_id not in d2_ids
    assert len(daily_d2) == 16
    assert [m["id"] for m in saved_d2] == [saved_id]
