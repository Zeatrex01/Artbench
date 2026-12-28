"""Read-only preflight for a standard, uncompressed Godot 4 Web export.
Usage: python tools/check_godot_web.py path/to/index.html

No scripts are run. Local checks cannot establish host headers or browser compatibility.
https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_web.html
https://github.com/godotengine/godot/blob/4.4/platform/web/export/export_plugin.cpp
"""
import argparse
import json
from html.parser import HTMLParser
from pathlib import Path
import re
from urllib.parse import unquote


class Shell(HTMLParser):
    def __init__(self):
        super().__init__()
        self.loaders = set()

    def handle_starttag(self, tag, attrs):
        if tag == "script":
            src = (dict(attrs).get("src") or "").split("?")[0].split("#")[0]
            self.loaders.add(unquote(src.removeprefix("./")))


def check(entry):
    entry = Path(entry)
    if entry.is_dir():
        entry /= "index.html"
    errors, warnings, sizes = [], [], {}
    result = dict(entry=entry.name, errors=errors, warnings=warnings, sizes=sizes, threads=None,
                  deployment=["Serve via HTTPS or localhost. Check .wasm as application/wasm and .pck as "
                              "application/octet-stream. Test WebGL 2 and WebAssembly in the target browser."])
    try:
        if not entry.is_file() or entry.suffix.lower() != ".html":
            errors.append("Provide the exported HTML file or a folder containing index.html.")
            return result
        with entry.open("rb") as f:
            raw = f.read((4 << 20) + 1)
        if len(raw) > 4 << 20:
            errors.append("HTML exceeds the 4 MiB standard shell check limit.")
            return result
        html = raw.decode("utf-8-sig")
        shell = Shell()
        shell.feed(html)
        config = {}
        assignment = re.search(r"\bGODOT_CONFIG\s*=\s*", html)
        if assignment:
            config, _ = json.JSONDecoder().raw_decode(html, assignment.end())
            if not isinstance(config, dict):
                errors.append("Expected a JSON object for GODOT_CONFIG.")
                return result
        else:
            warnings.append("No standard GODOT_CONFIG. Assuming the HTML stem is the executable.")
        stem = config.get("executable", entry.stem)
        expected = config.get("fileSizes", {})
        libs = config.get("gdextensionLibs", [])
        if not isinstance(stem, str) or not stem or not isinstance(expected, dict) or not isinstance(libs, list):
            errors.append("Invalid executable, fileSizes or gdextensionLibs.")
            return result
        if stem + ".js" not in shell.loaders:
            errors.append("Missing sibling loader script in HTML: " + stem + ".js")
        files = [stem + suffix for suffix in (".js", ".wasm", ".pck")] + libs + list(expected)
        if config.get("serviceWorker"):
            files.append(config["serviceWorker"])
        thread = re.search(r"\bGODOT_THREADS_ENABLED\s*=\s*(true|false)\b", html)
        if thread:
            result["threads"] = thread[1] == "true"
        else:
            warnings.append("Thread support unknown. Check the Godot export preset.")
        siblings = {p.name for p in entry.parent.iterdir()}
        side = stem + ".side.wasm"
        if side in siblings:
            files.append(side)
        elif libs:
            warnings.append(f"Check whether your extension template also requires {side}.")
        if libs or side in siblings:
            warnings.append("Verify extension binaries are built for Web and match the engine version.")
        if result["threads"] is not False or libs or side in siblings:
            result["deployment"].append(
                "For threads or extensions verify cross-origin isolation. Check Cross-Origin-Opener-Policy: "
                "same-origin and Cross-Origin-Embedder-Policy: require-corp or a working Godot PWA workaround.")
        checked = set()
        for name in files:
            if not isinstance(name, str) or not name or any(c in name for c in "/\\:\0") or name in (".", ".."):
                errors.append("Expected sibling filenames only.")
                continue
            if name in checked:
                continue
            checked.add(name)
            path = entry.parent / name
            if name not in siblings or path.is_symlink() or not path.is_file():
                errors.append(f"{name}: missing or not a regular sibling file (check case).")
                continue
            sizes[name] = size = path.stat().st_size
            if not size or (name in expected and expected[name] != size):
                errors.append(f"{name}: empty or does not match fileSizes ({size} bytes).")
            if name == stem + ".js":
                with path.open("rb") as f:
                    loader = f.read(4 << 20)
                for suffix in (".audio.worklet.js", ".audio.position.worklet.js"):
                    if suffix.encode("ascii") in loader and stem + suffix not in files:
                        files.append(stem + suffix)
            signature = {".wasm": b"\x00asm\x01\x00\x00\x00", ".pck": b"GDPC"}.get(path.suffix)
            if signature:
                with path.open("rb") as f:
                    if size <= len(signature) or f.read(len(signature)) != signature:
                        errors.append(f"{name}: truncated or unexpected file header.")
    except (OSError, ValueError, RecursionError) as exc:
        errors.append(f"Cannot inspect standard export: {exc}")
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("entry")
    report = check(parser.parse_args().entry)
    print(json.dumps(report, indent=2))
    raise SystemExit(int(bool(report["errors"])))
