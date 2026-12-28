# Artbench editor snapshot for Godot 4

The normal project scan requires no add-on. This opt-in EditorPlugin reads the active scene when requested.

1. Start the Artbench preview and connect the folder containing `project.godot` once. Keep the local app running.
2. Copy only `addons/artbench` into the game's `addons` folder, then enable **Artbench** under Project Settings → Plugins. Installing an editor plugin changes that project. Use the file scanner alone to avoid this.
3. Open a scene that has been saved at least once. Choose **Project → Tools → Artbench: Send active scene**. Check Godot's Output for the scene path and node count.
4. In Artbench refresh **Scenes**. The snapshot takes precedence for that scene until it expires (default 600 seconds). Send again after editing. A previously sent tab can remain visible until expiry.

The destination is 127.0.0.1 on port 8765. Set ARTBENCH_PORT before starting the editor to match a different local port. The plugin matches the project folder automatically and refuses ambiguous matches. It does not run in the exported game. Disable the plugin to remove its menu item.

The report carries the project folder, scene path, nested scene paths, and resource paths associated with nodes. No resource bytes are uploaded. Collected values include stored resource properties and embedded resources to depth eight. It does not run the game or inspect dynamically constructed paths. Custom getters may be invoked by Godot. The snapshot can include unsaved changes, but the plugin does not report dirty status. File-based usage checks remain separate. A missing reference never proves an asset can be removed.

Verified with Godot 4.7.2 on Linux. Standard editor APIs are used, older Godot releases have not all been tested.
