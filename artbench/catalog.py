"""Analysis: the catalog of a game project on its own (project mode). Every asset of the engine dump whose kind the
project lists (config `catalog_kinds`), with how sure Artbench is that it is used (the engine adapter decides: used,
unreferenced, by_name, unknown), what uses it and what it uses. Pure: reads the config, the dump, file sizes and,
for textures, the first bytes of the file (size and format)."""
import os
import re
import unicodedata
from functools import lru_cache

from . import engines, image_info

MAX_PAGE = 500

# Also sent to the catalog page. Keys use _fold spelling so the two clients share a vocabulary.
SEARCH_KINDS = {
    alias: kind for kind, words in {
        "model": "model models modeller",
        "texture": "texture textures doku dokular",
        "material": "material materials malzeme malzemeler materyal materyaller",
        "prefab": "prefab prefabs",
        "scene": "scene scenes sahne sahneler",
        "animator": "animator animators",
        "clip": "clip clips animation animations animasyon animasyonlar klip",
        "shader": "shader shaders golgelendirici",
        "audio": "audio sound sounds ses sesi sesler sfx",
        "font": "font fonts",
        "atlas": "atlas",
        "mesh": "mesh meshes",
    }.items() for alias in words.split()
}
# Match common English export tokens only at word boundaries. Quoting opts out.
SEARCH_WORDS = {
    "kapi": "door", "acilis": "open opening", "acilma": "open opening", "kapanis": "close closing",
    "kapanma": "close closing", "adim": "step footstep footsteps",
    "patlama": "explosion", "zipla": "jump", "ziplama": "jump", "vurus": "hit impact",
    "ahsap": "wood wooden", "tas": "stone rock", "cam": "glass", "duvar": "wall", "zemin": "floor ground",
    "kilic": "sword", "kalkan": "shield", "zirh": "armor armour", "kask": "helmet", "sandik": "chest crate",
    "karakter": "character", "kosu": "run running", "yuruyus": "walk walking", "bekleme": "idle",
    "saldiri": "attack", "renk": "albedo diffuse", "puruzluluk": "roughness", "metalik": "metal metallic",
}
_MARKS = re.compile(r"[\u0300-\u036f]")


def _fold(text):
    if text.isascii():
        return text.lower().replace("\\", "/")
    text = text.lower().replace("\\", "/")
    return _MARKS.sub("", unicodedata.normalize("NFD", text)).replace("\u0131", "i")


def _terms(search):
    return re.findall(r'"[^"]*"|\S+', _fold(search))


def matcher(search):
    """Compile once per query. Every term must match, in any order. Quotes bypass kind aliases."""
    words, tests = [], []
    for raw in _terms(search):
        term = raw.replace('"', '')
        if not term:
            continue
        kind = SEARCH_KINDS.get(raw)
        if raw in SEARCH_WORDS:
            tokens = "|".join(map(re.escape, [term, *SEARCH_WORDS[raw].split()]))
            tests.append((None, re.compile(r"(?<![^\W_])(?:" + tokens + r")(?![^\W_])").search))
        elif kind:
            # Non-alphanumeric boundaries include underscores in exported asset names.
            tests.append((kind, re.compile(r"(?<![^\W_])" + re.escape(term) + r"(?![^\W_])").search))
        elif term[0] in "0123456789" or term[-1] in "0123456789":
            left = r"(?<![0-9])" if term[0] in "0123456789" else ""
            right = r"(?![0-9])" if term[-1] in "0123456789" else ""
            tests.append((None, re.compile(left + re.escape(term) + right).search))
        else:
            words.append(term)

    if len(words) == 1 and not tests:
        term = words[0]
        return lambda a: term in _fold(a["path"]) or (not a["path"].endswith(a.get("name", "")) and term in _fold(a["name"]))

    def matches(asset):
        path = asset.get("path", "")
        name = asset.get("name", "")
        text = _fold(path if path.endswith(name) else path + "\n" + name)
        for word in words:
            if word not in text:
                return False
        for kind, test in tests:
            if not (kind and asset.get("kind") == kind) and not test(text):
                return False
        return True
    return matches


def build(cfg, dump):
    """{"assets": [entry], "counts": {"kinds", "usage", "hidden"}, "force_text"} (see ARCHITECTURE.md, Schemas)."""
    if not dump:
        return {"assets": [], "counts": {"kinds": {}, "usage": {}, "hidden": 0}, "force_text": None}
    adapter = engines.of(cfg)
    prefix = adapter.prefix
    shown = set(cfg.get("catalog_kinds") or [])
    assets = dump["assets"]
    outside = dump.get("outside") or {}             # assets of ignored folders: used, not listed
    settings = dump.get("settings_refs") or {}
    build_scenes = set(dump.get("build_scenes") or ())

    path_kind = {a["path"]: a["kind"] for a in assets.values()}

    def link(rel):
        kind = path_kind.get(rel) or adapter.kind_of(rel)
        return {"path": prefix + rel, "kind": kind, "name": os.path.basename(rel)}

    out, hidden = [], 0
    kinds, usage_counts = {}, {}
    for guid, a in assets.items():
        if a["kind"] not in shown:
            hidden += 1
            continue
        rel = a["path"]
        try:
            st = os.stat(os.path.normpath(os.path.join(dump["assets_root"], rel)))
            size, mtime = st.st_size, st.st_mtime
        except OSError:
            size = mtime = None
        used = adapter.usage(dump, guid)
        entry = {
            "id": "engine:" + rel, "name": os.path.basename(rel), "kind": a["kind"], "path": prefix + rel,
            "folder": (prefix + rel).rsplit("/", 1)[0], "size": size, "mtime": mtime, "usage": used,
            "used_by": [link(r) for r in dump["refs"].get(guid, [])]
                       + [{"path": f, "kind": "settings", "name": os.path.basename(f)} for f in settings.get(guid, [])],
            "uses": [link(assets[g]["path"]) for g in (dump.get("uses") or {}).get(rel, []) if g in assets]
                    + [dict(link(outside[g]), ignored=True) for g in (dump.get("uses") or {}).get(rel, []) if g in outside],
            "in_build": (guid in build_scenes) if a["kind"] == "scene" else None,
        }
        if a["kind"] == "texture":
            entry["image"] = image_info.read(os.path.normpath(os.path.join(dump["assets_root"], rel)))
        out.append(entry)
        kinds[a["kind"]] = kinds.get(a["kind"], 0) + 1
        usage_counts[used] = usage_counts.get(used, 0) + 1
    out.sort(key=lambda e: (e["kind"], e["path"].lower()))
    return {"assets": out, "counts": {"kinds": kinds, "usage": usage_counts, "hidden": hidden},
            "force_text": dump.get("force_text")}



def textures_of(by_path, entry):
    """The textures a model brings with it: followed through materials (the ones it uses itself, import remaps, and
    those of the prefabs built on it alone; a prefab holding other models too is left out, its materials may be
    theirs), and the textures beside it named after it (Sword.fbx: Sword_BaseColor.png), the art folder's own rule.
    `by_path` maps catalog paths to entries. Paths, sorted."""
    def materials(e):
        return [by_path[u["path"]] for u in e.get("uses", []) if u["kind"] == "material" and u["path"] in by_path]
    found = materials(entry)
    for user in entry.get("used_by", []):
        prefab = by_path.get(user["path"]) if user["kind"] == "prefab" else None
        if prefab and sum(1 for u in prefab.get("uses", []) if u["kind"] == "model") == 1:
            found += materials(prefab)
    stem = os.path.splitext(entry["name"])[0].lower()
    beside = {e["path"] for e in by_path.values() if e["kind"] == "texture" and e["folder"] == entry["folder"]
              and (os.path.splitext(e["name"])[0].lower() == stem or e["name"].lower().startswith(stem + "_"))}
    return sorted({u["path"] for m in found for u in m.get("uses", []) if u["kind"] == "texture"} | beside)


def light(cat):
    """The catalog the page polls: each entry carries used_by_count and uses_count instead of the two lists (the card
    asks for one asset in full)."""
    def row(e):
        r = {k: v for k, v in e.items() if k not in ("used_by", "uses")}
        r["used_by_count"], r["uses_count"] = len(e["used_by"]), len(e["uses"])
        return r
    return {**cat, "search_kinds": SEARCH_KINDS, "search_words": SEARCH_WORDS, "assets": [row(e) for e in cat["assets"]]}


@lru_cache(maxsize=1)
def _search_library(path):
    """Opt in only through a trusted absolute path. Never search project folders."""
    if not os.path.isabs(path):
        return None
    try:
        import ctypes
        search = ctypes.CDLL(path).artbench_search_v1
    except (ImportError, OSError, AttributeError):
        return None
    search.argtypes = [ctypes.c_char_p, ctypes.c_size_t] * 2 + [ctypes.c_void_p, ctypes.c_size_t]
    search.restype = ctypes.c_int
    return search


def _batch(hits, search):
    """Send whole-token searches to Rust in one call. None requests the Python matcher."""
    if len(hits) < 512:
        return None
    path = os.environ.get("ARTBENCH_SEARCH_LIB")
    if not path:
        return None
    terms = []
    for raw in _terms(search):
        if raw in SEARCH_WORDS:
            terms.append(" " + raw + " " + SEARCH_WORDS[raw])
        elif raw in SEARCH_KINDS:
            terms.append(SEARCH_KINDS[raw] + " " + raw)
        else:
            return None
    if not terms:
        return None
    run = _search_library(path)
    if run is None:
        return None
    fields = []
    for asset in hits:
        text = asset.get("path", "")
        name = asset.get("name", "")
        if not text.endswith(name):
            text += "\n" + name
        fields.append(asset.get("kind") or "")
        fields.append(text if text.isascii() else _fold(text))
    data = "\0".join(fields).encode("utf-8", "surrogatepass")
    query = "\0".join(terms).encode("ascii")
    flags = bytearray(len(hits))
    from ctypes import c_ubyte
    output = (c_ubyte * len(hits)).from_buffer(flags)
    if not run(query, len(query), data, len(data), output, len(hits)):
        return None
    fallback = matcher(search) if 2 in flags else None
    return [a for a, f in zip(hits, flags) if f == 1 or (f == 2 and fallback(a))]


def query(cat, kind=None, usage=None, folder=None, search=None, offset=0, limit=100):
    """Filter by kind, usage, folder prefix and folded name/path/kind terms. Page up to MAX_PAGE rows."""
    hits = cat["assets"]
    if kind:
        hits = [a for a in hits if a["kind"] == kind]
    if usage:
        hits = [a for a in hits if a["usage"] == usage]
    if folder:
        top = folder.replace("\\", "/").rstrip("/")
        hits = [a for a in hits if a["folder"] == top or a["folder"].startswith(top + "/")]
    if search:
        batch = _batch(hits, search)
        if batch is None:
            match = matcher(search)
            batch = [a for a in hits if match(a)]
        hits = batch
    offset = max(0, int(offset or 0))
    limit = max(1, min(int(limit or 100), MAX_PAGE))
    return {"total": len(hits), "offset": offset, "assets": hits[offset:offset + limit]}
