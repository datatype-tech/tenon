"""Connect the editor's paused scene inspector to a local browser preview."""
def attach(sdk, out):
    player = out / "player.js"
    text = player.read_text()
    hooks = {
        "const host = {": """const liveWorld = worldInspector(canvas,monitor,gpu,studio,memory,()=>ticks);
const host = {
    ...liveWorld.imports,""",
        "sample(memory(), ptr, skip);": """if (liveWorld.rendering()) return 0;
            sample(memory(), ptr, skip);""",
        "const action = advance(now,ticks,restoring,resize);":
            "const action = liveWorld.request(restoring,limit) || advance(now,ticks,restoring,resize);",
        "monitor.sample(frames, ticks, frameStart, deferred);":
            "monitor.sample(frames, ticks, frameStart, deferred);\n        liveWorld.presented();",
    }
    for needle, change in hooks.items():
        if text.count(needle) != 1:
            raise ValueError("Editor scene inspector and Web event loop versions differ")
        text = text.replace(needle, change)
    player.write_text(text + "\n" + (sdk / "editor/ide/preview_world.js").read_text())
