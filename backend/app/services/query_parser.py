from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime, timezone

_MONTH_MAP: dict[str, int] = {
    "january": 1,
    "jan": 1,
    "february": 2,
    "feb": 2,
    "march": 3,
    "mar": 3,
    "april": 4,
    "apr": 4,
    "may": 5,
    "june": 6,
    "jun": 6,
    "july": 7,
    "jul": 7,
    "august": 8,
    "aug": 8,
    "september": 9,
    "sep": 9,
    "sept": 9,
    "october": 10,
    "oct": 10,
    "november": 11,
    "nov": 11,
    "december": 12,
    "dec": 12,
}

_CAMERA_KEYWORDS: tuple[str, ...] = (
    "iphone",
    "canon",
    "sony",
    "nikon",
    "fujifilm",
    "fuji",
    "pixel",
    "samsung",
    "gopro",
    "dji",
    "leica",
    "panasonic",
)

_COLOR_COMPETITORS: dict[str, tuple[str, ...]] = {
    "black": ("white", "silver", "red", "blue", "green", "yellow"),
    "white": ("black", "red", "blue", "green", "yellow", "orange"),
    "red": ("white", "black", "blue", "green", "yellow"),
    "blue": ("red", "white", "black", "green", "yellow", "orange"),
    "green": ("red", "white", "black", "blue", "yellow"),
    "yellow": ("blue", "white", "black", "red", "green"),
    "orange": ("blue", "white", "black", "green", "purple"),
    "pink": ("black", "blue", "green", "yellow", "white"),
    "purple": ("yellow", "orange", "green", "white", "black"),
    "gold": ("silver", "black", "white", "blue"),
    "golden": ("silver", "black", "white", "blue"),
    "silver": ("black", "red", "blue", "gold"),
    "brown": ("white", "blue", "green", "pink"),
    "grey": ("red", "yellow", "green", "blue", "orange"),
    "gray": ("red", "yellow", "green", "blue", "orange"),
}

_FILLER_WORDS: set[str] = {
    "a",
    "an",
    "the",
    "with",
    "in",
    "on",
    "at",
    "of",
    "and",
    "or",
    "for",
    "to",
    "by",
    "from",
    "is",
    "are",
    "photo",
    "photos",
    "picture",
    "pictures",
    "image",
    "images",
    "shot",
    "taken",
    "during",
    "color",
    "colour",
}

_MONTH_NAMES_PATTERN = "|".join(
    sorted(_MONTH_MAP.keys(), key=len, reverse=True)
)


@dataclass
class ParsedSearchQuery:
    """Structured constraints and residual visual query extracted from natural language."""

    raw_query: str
    person_ids: list[int] = field(default_factory=list)
    person_names: list[str] = field(default_factory=list)
    date_from: datetime | None = None
    date_to: datetime | None = None
    date_label: str | None = None
    camera_query: str | None = None
    visual_query: str = ""
    color_pairs: list[tuple[str, str]] = field(default_factory=list)

    @property
    def mode(self) -> str:
        has_filters = bool(
            self.person_ids or self.date_from or self.date_to or self.camera_query
        )
        if has_filters and self.visual_query:
            return "hybrid"
        if has_filters and not self.visual_query:
            return "metadata"
        return "semantic"


def _add_months(year: int, month: int, delta: int) -> tuple[int, int]:
    idx = (year * 12 + (month - 1)) + delta
    return idx // 12, (idx % 12) + 1


def _month_bounds(year: int, month: int) -> tuple[datetime, datetime]:
    start = datetime(year, month, 1, tzinfo=timezone.utc)
    ny, nm = _add_months(year, month, 1)
    end = datetime(ny, nm, 1, tzinfo=timezone.utc)
    return start, end


def _extract_color_pairs(visual_query: str) -> list[tuple[str, str]]:
    tokens = re.findall(r"[a-zA-Z0-9]+", visual_query.lower())
    filtered = [t for t in tokens if t not in {"with", "in", "of", "color", "colour", "a", "an", "the"}]
    pairs: list[tuple[str, str]] = []
    for idx, tok in enumerate(filtered):
        if tok not in _COLOR_COMPETITORS:
            continue
        # Check adjacent noun: "<color> <obj>" or "<obj> <color>" (e.g. "black car" or "car black")
        if idx + 1 < len(filtered) and filtered[idx + 1] not in _COLOR_COMPETITORS:
            pairs.append((tok, filtered[idx + 1]))
        elif idx - 1 >= 0 and filtered[idx - 1] not in _COLOR_COMPETITORS:
            pairs.append((tok, filtered[idx - 1]))
    # Deduplicate preserving order
    seen: set[tuple[str, str]] = set()
    unique: list[tuple[str, str]] = []
    for p in pairs:
        if p not in seen:
            seen.add(p)
            unique.append(p)
    return unique


def competing_colors_for(color: str) -> tuple[str, ...]:
    return _COLOR_COMPETITORS.get(color.lower(), ())


def parse_search_query(
    raw_query: str,
    known_people: list[dict],
    now: datetime | None = None,
) -> ParsedSearchQuery:
    """Parse natural-language photo search into SQL filters + residual visual query."""
    cleaned = " ".join(raw_query.strip().split())
    result = ParsedSearchQuery(raw_query=cleaned)
    working = cleaned
    ref_now = now or datetime.now(timezone.utc)

    # 1. Extract saved People names (longest-first to match group names like "Dishu & Nenu" first)
    sorted_people = sorted(
        (p for p in known_people if str(p.get("name", "")).strip()),
        key=lambda p: len(str(p["name"]).strip()),
        reverse=True,
    )
    for person in sorted_people:
        name = str(person["name"]).strip()
        if len(name) < 2:
            continue
        pattern = re.compile(rf"(?<!\w){re.escape(name)}(?!\w)", re.IGNORECASE)
        if pattern.search(working):
            pid = int(person["id"])
            if pid not in result.person_ids:
                result.person_ids.append(pid)
                result.person_names.append(name)
            working = pattern.sub(" ", working)

    # 2. Extract temporal constraints
    # 2a. Relative phrases
    rel_patterns = [
        ("this year", lambda: (datetime(ref_now.year, 1, 1, tzinfo=timezone.utc), datetime(ref_now.year + 1, 1, 1, tzinfo=timezone.utc), str(ref_now.year))),
        ("last year", lambda: (datetime(ref_now.year - 1, 1, 1, tzinfo=timezone.utc), datetime(ref_now.year, 1, 1, tzinfo=timezone.utc), str(ref_now.year - 1))),
        ("this month", lambda: (*_month_bounds(ref_now.year, ref_now.month), ref_now.strftime("%b %Y"))),
        ("last month", lambda: (
            lambda ym: (*_month_bounds(ym[0], ym[1]), datetime(ym[0], ym[1], 1).strftime("%b %Y"))
        )(_add_months(ref_now.year, ref_now.month, -1))),
    ]
    for phrase, builder in rel_patterns:
        pat = re.compile(rf"(?<!\w){re.escape(phrase)}(?!\w)", re.IGNORECASE)
        if pat.search(working):
            d_from, d_to, label = builder()
            result.date_from = d_from
            result.date_to = d_to
            result.date_label = label
            working = pat.sub(" ", working)
            break

    # 2b. Month + Year (e.g. "Dec 2024", "December 2024", "2024 Dec")
    if result.date_from is None:
        m_y = re.search(
            rf"(?<!\w)({_MONTH_NAMES_PATTERN})\s+(20\d{{2}})(?!\w)",
            working,
            re.IGNORECASE,
        )
        if not m_y:
            m_y = re.search(
                rf"(?<!\w)(20\d{{2}})\s+({_MONTH_NAMES_PATTERN})(?!\w)",
                working,
                re.IGNORECASE,
            )
            if m_y:
                year_val = int(m_y.group(1))
                month_val = _MONTH_MAP[m_y.group(2).lower()]
                result.date_from, result.date_to = _month_bounds(year_val, month_val)
                result.date_label = datetime(year_val, month_val, 1).strftime("%b %Y")
                working = working[: m_y.start()] + " " + working[m_y.end() :]
        else:
            month_val = _MONTH_MAP[m_y.group(1).lower()]
            year_val = int(m_y.group(2))
            result.date_from, result.date_to = _month_bounds(year_val, month_val)
            result.date_label = datetime(year_val, month_val, 1).strftime("%b %Y")
            working = working[: m_y.start()] + " " + working[m_y.end() :]

    # 2c. Standalone Year (e.g. "2024")
    if result.date_from is None:
        y_only = re.search(r"(?<!\w)(20\d{2})(?!\w)", working)
        if y_only:
            year_val = int(y_only.group(1))
            result.date_from = datetime(year_val, 1, 1, tzinfo=timezone.utc)
            result.date_to = datetime(year_val + 1, 1, 1, tzinfo=timezone.utc)
            result.date_label = str(year_val)
            working = working[: y_only.start()] + " " + working[y_only.end() :]

    # 3. Extract Camera keyword (e.g. "iPhone", "Canon", "Sony")
    for cam in _CAMERA_KEYWORDS:
        pat = re.compile(rf"(?<!\w){re.escape(cam)}(?!\w)", re.IGNORECASE)
        if pat.search(working):
            result.camera_query = cam
            working = pat.sub(" ", working)
            break

    # 4. Clean leftover connectors/punctuation to form residual visual_query
    residual_tokens = [
        tok
        for tok in re.findall(r"[a-zA-Z0-9]+", working)
        if tok.lower() not in _FILLER_WORDS
    ]
    if residual_tokens:
        # Preserve original non-filler words in order for natural CLIP phrasing
        stripped_words = [
            w
            for w in re.sub(r"[^\w\s]", " ", working).split()
            if w.lower() not in {"and", "or", "with", "in", "at", "on", "of", "for", "from", "by"}
        ]
        result.visual_query = " ".join(stripped_words).strip()
        result.color_pairs = _extract_color_pairs(result.visual_query)

    return result
