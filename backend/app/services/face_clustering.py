from __future__ import annotations

from collections import defaultdict

import numpy as np


def _l2_normalize_rows(mat: np.ndarray) -> np.ndarray:
    norms = np.linalg.norm(mat, axis=1, keepdims=True)
    norms = np.where(norms > 1e-12, norms, 1.0)
    return (mat / norms).astype(np.float32, copy=False)


def cluster_unknown_faces(
    records: list[dict],
    embeddings: np.ndarray,
    saved_people_embeddings: np.ndarray,
    cluster_threshold: float = 0.58,
    merge_threshold: float = 0.65,
    saved_exclude_threshold: float = 0.50,
    min_photos: int = 5,
) -> list[dict]:
    """Two-pass vectorized greedy centroid + merge clustering for unknown faces."""
    if not records or embeddings.shape[0] == 0:
        return []

    # 1. Exclude faces that already match any saved person above saved_exclude_threshold
    if saved_people_embeddings.shape[0] > 0:
        keep_mask = np.ones(len(records), dtype=bool)
        for start in range(0, len(records), 2048):
            end = min(len(records), start + 2048)
            sims = embeddings[start:end] @ saved_people_embeddings.T
            max_sim = sims.max(axis=1)
            keep_mask[start:end] = max_sim < saved_exclude_threshold
        kept_indices = np.where(keep_mask)[0]
        if kept_indices.size == 0:
            return []
        records = [records[int(i)] for i in kept_indices]
        embeddings = embeddings[kept_indices]

    # 2. Pass 1: Vectorized Greedy Centroid Clustering (O(N * K))
    centroids_sum: list[np.ndarray] = []
    centroids_norm: np.ndarray | None = None
    cluster_counts: list[int] = []
    assignments: list[int] = []

    batch_size = 512
    for start in range(0, len(records), batch_size):
        end = min(len(records), start + batch_size)
        batch = embeddings[start:end]
        if centroids_norm is not None and centroids_norm.shape[0] > 0:
            sims_mat = batch @ centroids_norm.T
        else:
            sims_mat = None

        dirty_centroids = False
        for local_i in range(end - start):
            vec = batch[local_i]
            assigned = -1
            if sims_mat is not None and sims_mat.shape[1] > 0:
                row_sims = sims_mat[local_i]
                best_k = int(np.argmax(row_sims))
                if float(row_sims[best_k]) >= cluster_threshold:
                    assigned = best_k

            if assigned >= 0:
                centroids_sum[assigned] = centroids_sum[assigned] + vec
                cluster_counts[assigned] += 1
                assignments.append(assigned)
                dirty_centroids = True
            else:
                # Also check any newly created centroids from earlier in this same batch
                if len(centroids_sum) > (
                    centroids_norm.shape[0] if centroids_norm is not None else 0
                ):
                    new_start = (
                        centroids_norm.shape[0] if centroids_norm is not None else 0
                    )
                    new_c = _l2_normalize_rows(
                        np.vstack(centroids_sum[new_start:])
                    )
                    new_sims = new_c @ vec
                    best_new = int(np.argmax(new_sims))
                    if float(new_sims[best_new]) >= cluster_threshold:
                        assigned = new_start + best_new
                        centroids_sum[assigned] = centroids_sum[assigned] + vec
                        cluster_counts[assigned] += 1
                        assignments.append(assigned)
                        dirty_centroids = True
                        continue

                new_id = len(centroids_sum)
                centroids_sum.append(vec.copy())
                cluster_counts.append(1)
                assignments.append(new_id)
                dirty_centroids = True

        if dirty_centroids and centroids_sum:
            centroids_norm = _l2_normalize_rows(np.vstack(centroids_sum))

    num_clusters = len(centroids_sum)
    if num_clusters == 0:
        return []

    # 3. Pass 2: Merge close centroids (centroid_sim >= merge_threshold)
    assert centroids_norm is not None
    parent = list(range(num_clusters))

    def _find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    if num_clusters > 1:
        c_sims = centroids_norm @ centroids_norm.T
        rows_idx, cols_idx = np.where(np.triu(c_sims, k=1) >= merge_threshold)
        for r, c in zip(rows_idx.tolist(), cols_idx.tolist()):
            ra, rb = _find(r), _find(c)
            if ra != rb:
                if ra < rb:
                    parent[rb] = ra
                else:
                    parent[ra] = rb

    merged_members: dict[int, list[dict]] = defaultdict(list)
    for rec, cid in zip(records, assignments):
        merged_members[_find(cid)].append(rec)

    # 4. Filter by min_photos & pick sharpest frontal representative face
    clusters_out: list[dict] = []
    for root_id, members in merged_members.items():
        distinct_photos = {int(m["photo_id"]) for m in members}
        if len(distinct_photos) < min_photos:
            continue

        # Score each face for avatar quality: blur_score + frontal pose + det_score
        scored = sorted(
            members,
            key=lambda m: -(
                min(float(m.get("blur_score") or 0.0), 40.0)
                + max(0.0, 1.0 - float(m.get("yaw_ratio") or 0.5)) * 20.0
                + float(m.get("det_score") or 0.0) * 10.0
            ),
        )
        rep = scored[0]
        # Pick up to 7 sample faces from distinct photos (1 rep + 6 thumbnails)
        sample_face_ids: list[int] = []
        seen_sample_photos: set[int] = set()
        for m in scored:
            pid = int(m["photo_id"])
            if pid not in seen_sample_photos:
                seen_sample_photos.add(pid)
                sample_face_ids.append(int(m["face_id"]))
                if len(sample_face_ids) >= 7:
                    break

        clusters_out.append(
            {
                "cluster_id": f"c-{root_id}",
                "rep_face_id": int(rep["face_id"]),
                "sample_face_ids": sample_face_ids,
                "face_ids": [int(m["face_id"]) for m in members],
                "photo_count": len(distinct_photos),
                "face_count": len(members),
            }
        )

    clusters_out.sort(key=lambda c: (-c["photo_count"], -c["face_count"], c["cluster_id"]))
    return clusters_out
