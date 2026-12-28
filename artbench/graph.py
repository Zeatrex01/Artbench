"""Reference graph of the art side, built from the Unity dump: every art asset under the engine root (models, meshes,
textures, materials, prefabs, scenes, clips, animators) is a node, every direct reference an edge
(referrer -> referenced). Scripts and shaders are left out; referrers outside the engine root are kept so that a
block prefab used by a scene in _PROJECT still shows as used."""
import os
from collections import deque

from .errors import NotFound, Unavailable

ART_KINDS = ("model", "mesh", "texture", "material", "prefab", "scene", "clip", "animator", "data", "atlas", "audio")
# What the graph shows. Unity ".asset" files (ScriptableObject data, code-made meshes, physics materials) are left
# out: not every .asset is art, and they drown the picture. Placeholder meshes have their own list in the scan state.
GRAPH_KINDS = tuple(k for k in ART_KINDS if k not in ("data", "mesh"))


def build(cfg, dump, items=None):
    if not dump:
        return {"nodes": [], "edges": []}
    aroot = dump["assets_root"]
    rel_root = os.path.relpath(cfg["engine_root"], aroot).replace("\\", "/").rstrip("/")
    eroot = "" if rel_root == "." else rel_root + "/"          # project mode: the engine root is the content root
    kind_of = {a["path"]: a["kind"] for a in dump["assets"].values()}
    path_of = {g: a["path"] for g, a in dump["assets"].items()}
    desktop = {}
    for it in items or []:
        if it.get("engine_path"):
            rel = os.path.relpath(it["engine_path"], aroot).replace("\\", "/")
            desktop[rel] = it["id"]

    nodes, edges = {}, []

    def node(path):
        if path in nodes:
            return nodes[path]
        kind = kind_of.get(path, "other")
        inside = path.startswith(eroot)
        rel = path[len(eroot):] if inside else path
        n = {"id": path, "name": os.path.basename(path), "kind": kind, "inside": inside,
             "category": rel.split("/")[0] if "/" in rel else "(root)", "in": 0, "out": 0}
        if inside:
            n["engine_id"] = "engine:" + rel          # the id engine_only / placeholder entries use
        if path in desktop:
            n["desktop_id"] = desktop[path]
        nodes[path] = n
        return n

    for path, kind in kind_of.items():
        if path.startswith(eroot) and kind in GRAPH_KINDS:
            node(path)
    for guid, referrers in dump["refs"].items():
        target = path_of.get(guid)
        if not target or kind_of.get(target) not in GRAPH_KINDS:
            continue
        if target not in nodes:
            continue                      # referenced asset outside the art root (shared core asset)
        for r in referrers:
            if kind_of.get(r) not in GRAPH_KINDS:
                continue
            node(r)
            edges.append({"from": r, "to": target})
            nodes[r]["out"] += 1
            nodes[target]["in"] += 1
    return {"nodes": list(nodes.values()), "edges": edges, "root": eroot}


def trace(dump, path, direction="impact", depth=4, limit=64, *, usage=None):
    """Follow incoming or outgoing links. Edges always point from user to dependency.

    Paths are exact, relative to assets_root. Settings and enabled scenes are evidence
    of use, not synthetic asset links. A missing edge never proves a file can be deleted.
    """
    if direction not in ("impact", "dependencies"):
        raise ValueError("direction must be impact or dependencies")
    if type(depth) is not int or not 1 <= depth <= 12:
        raise ValueError("depth must be an integer from 1 to 12")
    if type(limit) is not int or not 1 <= limit <= 256:
        raise ValueError("limit must be an integer from 1 to 256")
    if not dump:
        raise Unavailable("scan the project before tracing references")

    assets = dump["assets"]
    outside = dump.get("outside", {})
    ids = {a["path"]: g for g, a in assets.items()}
    if path not in ids:
        raise NotFound(f"no asset at {path!r}")
    ids.update((rel, g) for g, rel in outside.items())
    refs = dump.get("refs", {})
    uses = dump.get("uses")
    # Older snapshots may only store the incoming side.
    if direction == "dependencies" and uses is None:
        uses = {}
        for guid, sources in refs.items():
            for source in sources:
                uses.setdefault(source, []).append(guid)

    warnings = set()
    if "refs" not in dump or dump.get("partial"):
        warnings.add("incomplete_dump")
    if dump.get("force_text") is False or usage == "unknown":
        warnings.add("unknown")
    elif dump.get("force_text") is None:
        warnings.add("serialization_unknown")
    if usage == "by_name":
        warnings.add("by_name")

    def neighbors(rel):
        if direction == "impact":
            return sorted(set(refs.get(ids.get(rel), ())))
        targets = set()
        for guid in uses.get(rel, ()):
            target = assets[guid]["path"] if guid in assets else outside.get(guid)
            if target is None:
                warnings.add("unresolved")
            else:
                targets.add(target)
        return sorted(targets)

    queue = deque([(path, 0)])
    seen, edges = {path}, []
    while queue:
        current, distance = queue.popleft()
        adjacent = neighbors(current)
        if distance == depth:
            if adjacent:
                warnings.add("depth_limit")
            continue
        for other in adjacent:
            if len(edges) == limit:
                warnings.add("edge_limit")
                queue.clear()
                break
            source, target = (other, current) if direction == "impact" else (current, other)
            edges.append({"source": source, "target": target, "depth": distance + 1})
            if other not in seen:
                seen.add(other)
                queue.append((other, distance + 1))
                if other not in ids:
                    warnings.add("unresolved")

    enabled = set(dump.get("build_scenes", ()))
    settings = dump.get("settings_refs", {})
    paths = sorted(seen)
    return {
        "root": path, "direction": direction, "edges": edges,
        "partial": bool(warnings), "warnings": sorted(warnings),
        "build_scenes": [rel for rel in paths if ids.get(rel) in enabled],
        "settings": [{"path": rel, "files": sorted(set(settings[ids[rel]]))}
                     for rel in paths if ids.get(rel) in settings],
    }
