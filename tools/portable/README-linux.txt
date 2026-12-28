Artbench {version} for GNU/Linux {arch}

Extract the archive in a writable location outside your game project.
Open a terminal in the extracted Artbench directory and run ./Artbench.sh
The included Python runtime works offline. If your desktop cannot launch a
window, run ./Artbench.sh --no-browser and visit http://127.0.0.1:8765/
in a browser on this computer. Stop the server with Ctrl+C.
Use ./Artbench.sh --no-browser --port 8799 to choose another port.

Choose Projects and connect the folder containing project.godot (Godot 4)
or the root of a Unity project. Paste its path if the picker is unavailable.
The optional Godot editor plug-in is in godot_addon/addons/artbench.
The optional Blender add-on is in blender_addon/artbench_bridge.zip.
For updates, keep projects.json and projects/ from your previous folder.
Use the correct CPU build and a GNU libc distribution, not Alpine Linux.
See LICENSE.txt and NOTICE.txt. Artbench is not for sale.

Godot 4 (optional)
See godot_addon/README.md for the active-scene plugin.
Check local Web export files from the Artbench folder with
./python/bin/python3.12 check_godot_web.py "path/to/index.html"
