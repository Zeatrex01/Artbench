@tool
extends EditorPlugin

const MENU := "Artbench: Send active scene"
const HOST := "http://127.0.0.1:"
var busy := false

func _enter_tree() -> void:
    add_tool_menu_item(MENU, send_active)

func _exit_tree() -> void:
    remove_tool_menu_item(MENU)

func _request(url: String, payload: Dictionary = {}) -> Variant:
    var http := HTTPRequest.new()
    http.timeout = 6.0
    http.max_redirects = 0
    add_child(http)
    var error := http.request(url) if payload.is_empty() else http.request(
        url, ["Content-Type: application/json"], HTTPClient.METHOD_POST, JSON.stringify(payload))
    if error == OK:
        var result: Array = await http.request_completed
        http.queue_free()
        if result[0] == HTTPRequest.RESULT_SUCCESS and result[1] == 200:
            return JSON.parse_string(result[3].get_string_from_utf8())
        push_warning("Artbench: local request failed (HTTP %s)." % result[1])
    else:
        http.queue_free()
        push_warning("Artbench: could not start local request.")
    return null

func _key(path: String) -> String:
    var key := path.replace("\\", "/").simplify_path().trim_suffix("/")
    return key.to_lower() if OS.get_name() == "Windows" else key

func send_active() -> void:
    if busy:
        return
    busy = true
    await _send()
    busy = false

func _send() -> void:
    var port := OS.get_environment("ARTBENCH_PORT").to_int()
    var base := HOST + str(port if port > 0 and port <= 65535 else 8765)
    var projects: Variant = await _request(base + "/api/projects")
    if not projects is Array:
        push_warning("Artbench: start the local app and connect this project.")
        return
    var folder := ProjectSettings.globalize_path("res://")
    var ids := []
    for project in projects:
        if project is Dictionary and project.has("godot_root") and _key(project.godot_root) == _key(folder):
            ids.append(project.id)
    if ids.size() != 1:
        push_warning("Artbench: connect this folder exactly once in the local app.")
        return
    var root := EditorInterface.get_edited_scene_root()
    if not root or root.scene_file_path.is_empty():
        push_warning("Artbench: open a saved scene first.")
        return
    var rows := []
    var pending := [root]
    while not pending.is_empty():
        var node: Node = pending.pop_back()
        pending.append_array(node.get_children())
        var uses := {}
        if node != root:
            _record(node.scene_file_path, uses)
        _properties(node, uses, {}, 0)
        rows.append({"uses": uses.values()})
    var scene := {"path": root.scene_file_path, "loaded": true, "nodes": rows}
    var report := {"schema": 1, "engine": "godot", "bridge": "artbench-godot/1",
        "project_path": folder, "engine_version": Engine.get_version_info().string, "scenes": [scene]}
    var reply: Variant = await _request(base + "/api/v1/engine_report", {"project": ids[0], "report": report})
    if reply is Dictionary and reply.get("ok", false):
        print("Artbench: sent ", scene.path, " (", rows.size(), " nodes).")

func _record(path: String, uses: Dictionary) -> void:
    if path.begins_with("res://") and not path.contains("::"):
        uses[path] = {"path": path}

func _properties(obj: Object, uses: Dictionary, seen: Dictionary, depth: int) -> void:
    if depth > 8 or seen.has(obj):
        return
    seen[obj] = true
    for prop in obj.get_property_list():
        if prop.usage & PROPERTY_USAGE_STORAGE and prop.type in [TYPE_OBJECT, TYPE_ARRAY, TYPE_DICTIONARY]:
            _inspect(obj.get(prop.name), uses, seen, depth + 1)

func _inspect(value: Variant, uses: Dictionary, seen: Dictionary, depth: int) -> void:
    if depth > 8:
        return
    if value is Resource and not value is Script:
        if value.resource_path.is_empty() or value.resource_path.contains("::"):
            _properties(value, uses, seen, depth)
        else:
            _record(value.resource_path, uses)
    elif value is Array or value is Dictionary:
        if value is Dictionary:
            value = value.values()
        for item in value:
            _inspect(item, uses, seen, depth + 1)
