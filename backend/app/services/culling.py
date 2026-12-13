from __future__ import annotations

import hashlib
from collections import defaultdict
from pathlib import Path
from typing import Literal

import numpy as np


def _file_sha256(path_str: str) -> str | None:
    p = Path(path_str)
    if not p.exists() or not p.is_file():
        return None
    h = hashlib.sha256()
    try:
        with p.open("rb") as fh:
            for chunk in iter(lambda: fh.read(1024 * 1024), b""):
                h.update(chunk)
        return h.hexdigest()
    except OSError:
        return None


def score_photo_quality(item: dict) -> float:
    """Compute a deterministic quality score for choosing the best frame in a burst/duplicate group."""
    score = 0.0
    if item.get("is_favorite"):
        score += 1000.0

    face_count = int(item.get("face_count") or 0)
    if face_count > 0:
        blur_score = float(item.get("max_blur_score") or 0.0)
        yaw_ratio = float(item.get("min_yaw_ratio") if item.get("min_yaw_ratio") is not None else 1.0)
        eye_span = float(item.get("max_eye_span_ratio") or 0.0)
        det_score = float(item.get("avg_det_score") or 0.0)

        score += min(max(blur_score, 0.0), 40.0) * 1.5
        score += max(0.0, 1.0 - min(max(yaw_ratio, 0.0), 1.0)) * 25.0
        score += min(max(eye_span, 0.0), 0.45) * 20.0
        score += min(max(det_score, 0.0), 1.0) * 15.0

    megapixels = (int(item.get("width") or 0) * int(item.get("height") or 0)) / 1_000_000.0
    score += min(max(megapixels, 0.0), 24.0) * 0.5
    size_mb = int(item.get("file_size") or 0) / (1024.0 * 1024.0)
    score += min(max(size_mb, 0.0), 50.0) * 0.05
    return round(score, 2)


class _UnionFind:
    def __init__(self, n: int, max_group_size: int = 12) -> None:
        self.parent = list(range(n))
        self.size = [1] * n
        self.max_group_size = max_group_size

    def find(self, x: int) -> int:
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a: int, b: int) -> bool:
        ra, rb = self.find(a), self.find(b)
        if ra == rb:
            return False
        if self.size[ra] + self.size[rb] > self.max_group_size:
            return False
        if self.size[ra] < self.size[rb]:
            ra, rb = rb, ra
        self.parent[rb] = ra
        self.size[ra] += self.size[rb]
        return True


def find_culling_groups(
    candidates: list[dict],
    clip_photo_ids: np.ndarray,
    clip_matrix: np.ndarray,
    mode: Literal["all", "bursts", "duplicates"] = "all",
    min_similarity: float = 0.90,
    dup_similarity: float = 0.96,
    max_gap_seconds: int = 5,
    order: Literal["desc", "asc"] = "desc",
    sort_by: Literal["date", "size"] = "date",
) -> list[dict]:
    """Group burst shots and near-duplicates, then score each frame to auto-pick the Best Shot."""
    n = len(candidates)
    if n < 2:
        return []

    # Map photo_id -> row index in clip_matrix
    clip_idx_map: dict[int, int] = {
        int(pid): idx for idx, pid in enumerate(clip_photo_ids)
    }
    cand_clip_rows: list[int | None] = [
        clip_idx_map.get(int(c["photo_id"])) for c in candidates
    ]

    uf = _UnionFind(n)
    edge_kind: dict[tuple[int, int], tuple[str, float]] = {}

    def _add_edge(i: int, j: int, kind: str, sim: float) -> None:
        if uf.union(i, j):
            key = (min(i, j), max(i, j))
            prev = edge_kind.get(key)
            if prev is None or sim > prev[1]:
                edge_kind[key] = (kind, sim)

    # 1. Burst shot detection (same folder, consecutive timestamps within max_gap_seconds)
    if mode in ("all", "bursts"):
        by_folder: dict[int, list[int]] = defaultdict(list)
        for idx, c in enumerate(candidates):
            by_folder[int(c.get("folder_id") or 0)].append(idx)

        for indices in by_folder.values():
            m = len(indices)
            for pos in range(m):
                i = indices[pos]
                ts_i = float(candidates[i]["taken_ts"])
                ci = cand_clip_rows[i]
                for nxt in range(pos + 1, min(m, pos + 10)):
                    j = indices[nxt]
                    gap = abs(float(candidates[j]["taken_ts"]) - ts_i)
                    if gap > max_gap_seconds:
                        break
                    cj = cand_clip_rows[j]
                    if ci is not None and cj is not None:
                        sim = float(np.dot(clip_matrix[ci], clip_matrix[cj]))
                        if sim >= min_similarity:
                            _add_edge(i, j, "burst", sim)
                    elif gap <= min(2.0, float(max_gap_seconds)):
                        _add_edge(i, j, "burst", 0.95)

    # 2. Exact cross-folder file duplicate pass (by file_size + dimensions + SHA-256 / metadata)
    if mode in ("all", "duplicates"):
        size_buckets: dict[tuple[int, int, int], list[int]] = defaultdict(list)
        for idx, c in enumerate(candidates):
            fsize = int(c.get("file_size") or 0)
            w = int(c.get("width") or 0)
            h = int(c.get("height") or 0)
            if fsize > 0 and w > 0 and h > 0:
                size_buckets[(fsize, w, h)].append(idx)

        hash_cache: dict[int, str | None] = {}
        for bucket in size_buckets.values():
            if len(bucket) < 2:
                continue
            by_sig: dict[str, list[int]] = defaultdict(list)
            for idx in bucket:
                if idx not in hash_cache:
                    hash_cache[idx] = _file_sha256(str(candidates[idx].get("path") or ""))
                digest = hash_cache[idx]
                if digest is not None:
                    by_sig[f"sha256:{digest}"].append(idx)
                else:
                    fname = str(candidates[idx].get("filename") or "").lower()
                    ts_key = int(round(float(candidates[idx].get("taken_ts") or 0.0)))
                    if fname:
                        by_sig[f"meta:{fname}:{ts_key}"].append(idx)
            for matched in by_sig.values():
                if len(matched) < 2:
                    continue
                anchor = matched[0]
                for other in matched[1:]:
                    _add_edge(anchor, other, "duplicate", 1.0)

    # 3. Near-duplicate detection across all folders (chunked matrix multiply)
    if mode in ("all", "duplicates"):
        emb_positions = [idx for idx, r in enumerate(cand_clip_rows) if r is not None]
        if len(emb_positions) >= 2:
            sub_mat = np.vstack(
                [clip_matrix[cand_clip_rows[idx]] for idx in emb_positions]  # type: ignore[index]
            ).astype(np.float32, copy=False)
            num_emb = len(emb_positions)
            block_size = 512
            for start in range(0, num_emb, block_size):
                end = min(num_emb, start + block_size)
                sims = np.dot(sub_mat[start:end], sub_mat.T)
                for local_r in range(end - start):
                    row_idx = start + local_r
                    # Only inspect upper triangle (col > row_idx)
                    row_sims = sims[local_r, row_idx + 1 :]
                    matches = np.where(row_sims >= dup_similarity)[0]
                    for rel_c in matches[:8]:
                        col_idx = row_idx + 1 + int(rel_c)
                        sim_val = float(row_sims[int(rel_c)])
                        _add_edge(
                            emb_positions[row_idx],
                            emb_positions[col_idx],
                            "duplicate",
                            sim_val,
                        )

    # Collect connected components with >= 2 photos
    comp_members: dict[int, list[int]] = defaultdict(list)
    for idx in range(n):
        comp_members[uf.find(idx)].append(idx)

    groups: list[dict] = []
    for root, members in comp_members.items():
        if len(members) < 2:
            continue

        # Determine group kind ("duplicate" if any duplicate edge or cross-folder, else "burst")
        folder_ids = {int(candidates[m].get("folder_id") or 0) for m in members}
        kinds_in_group = {
            edge_kind[(min(a, b), max(a, b))][0]
            for a in members
            for b in members
            if a < b and (min(a, b), max(a, b)) in edge_kind
        }
        group_kind = (
            "duplicate"
            if ("duplicate" in kinds_in_group or len(folder_ids) > 1)
            else "burst"
        )
        if mode == "bursts" and group_kind != "burst":
            continue
        if mode == "duplicates" and group_kind != "duplicate":
            continue

        scored: list[tuple[float, dict]] = []
        for m in members:
            raw = candidates[m]
            q_score = score_photo_quality(raw)
            scored.append((q_score, raw))

        # Sort highest quality first (tie-break by taken_ts ASC, photo_id ASC)
        scored.sort(
            key=lambda pair: (
                -pair[0],
                float(pair[1]["taken_ts"]),
                int(pair[1]["photo_id"]),
            )
        )
        best_photo_id = int(scored[0][1]["photo_id"])
        reclaimable = 0
        photos_out: list[dict] = []
        for idx_in_grp, (q_score, raw) in enumerate(scored):
            is_best = idx_in_grp == 0
            rec_del = not is_best
            if rec_del:
                reclaimable += int(raw.get("file_size") or 0)
            item_out = {k: v for k, v in raw.items() if k != "taken_ts"}
            item_out["quality_score"] = q_score
            item_out["is_best"] = is_best
            item_out["recommended_delete"] = rec_del
            photos_out.append(item_out)

        groups.append(
            {
                "group_id": f"g-{root}",
                "kind": group_kind,
                "best_photo_id": best_photo_id,
                "reclaimable_bytes": reclaimable,
                "latest_ts": max(float(candidates[m]["taken_ts"]) for m in members),
                "photos": photos_out,
            }
        )

    if sort_by == "size":
        if order == "asc":
            groups.sort(key=lambda g: (int(g["reclaimable_bytes"]), g["group_id"]))
        else:
            groups.sort(key=lambda g: (-int(g["reclaimable_bytes"]), g["group_id"]))
    elif order == "asc":
        groups.sort(key=lambda g: (float(g["latest_ts"]), g["group_id"]))
    else:
        groups.sort(key=lambda g: (-float(g["latest_ts"]), g["group_id"]))
    for g in groups:
        g.pop("latest_ts", None)
    return groups
