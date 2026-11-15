"""Bounded refinement and sample provenance for the outdoor radio map."""
import numpy as np
from shapely import points
from shapely.geometry import shape
from shapely.strtree import STRtree

MAX_REFINEMENT_RAYS = 2_000_000


def building_index(buildings):
    return STRtree([shape(b["geometry"]) for b in buildings]), np.asarray([b["heightM"] for b in buildings])


def indoor_mask(index, centers, height):
    tree, roofs = index
    inside = np.zeros(centers.shape[:-1], dtype=bool)
    if not len(roofs):
        return inside
    xy = centers.reshape(-1, 3)
    for start in range(0, len(xy), 4096):
        block = xy[start:start+4096]
        cell_ids, building_ids = tree.query(points(block[:, 0], block[:, 1]), predicate="covered_by")
        inside.flat[start+cell_ids[height < roofs[building_ids]-1e-6]] = True
    return inside


def refinement_samples(initial, sectors, heights):
    """One extra pass per layer at most, with a job-wide ray budget."""
    return min(200_000, initial*4, MAX_REFINEMENT_RAYS//(sectors*heights))


def cell_values(rss, sinr):
    association = np.argmax(rss, axis=0)
    best = np.take_along_axis(rss, association[None,...], axis=0)[0]
    best_sinr = np.take_along_axis(sinr, association[None,...], axis=0)[0]
    valid = np.all(np.isfinite(rss) & (rss>=0), axis=0) & (best>0) & np.isfinite(best_sinr) & (best_sinr>0)
    return association, best, best_sinr, valid


def refine_missing(rss, sinr, retry_rss, retry_sinr, candidates):
    """Replace the whole co-channel vector only at recovered cells.

    The two passes are independent estimates; adding their powers would count
    energy twice. Keep already valid cells unchanged.
    """
    recovered = candidates & cell_values(retry_rss, retry_sinr)[3]
    rss[:,recovered] = retry_rss[:,recovered]
    sinr[:,recovered] = retry_sinr[:,recovered]
    return recovered
