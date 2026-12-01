# Builds the "Vande Bharat Express" project in DaVinci Resolve from the recorded film:
# a 1920x1080, 24 fps project; the ten takes in a "Takes" bin and the stills in a "Stills" bin; and the
# timeline "Vande Bharat 60s" with every take in order, its sound with it, and a named marker at each cut.
#
# Run it from inside Resolve (the free version works):
#   Workspace > Scripts > Utility > Vande Bharat Express
#     (sh tools/make-davinci-project.sh installs it there)
# or Workspace > Console > Py3, then:
#   exec(open("/path/to/golden-line/tools/resolve_vande_bharat.py").read())
import os
import json
import glob

FILM_DIR = "__FILM_DIR__"          # filled in by tools/make-davinci-project.sh
PLAN = "__PLAN__"
PROJECT = "Vande Bharat Express"
TIMELINE = "Vande Bharat 60s"

if FILM_DIR.startswith("__"):
    here = os.path.dirname(os.path.abspath(globals().get("__file__", os.getcwd())))
    FILM_DIR = os.path.join(here, "..", "film")
    PLAN = os.path.join(here, "film-vande-bharat.json")


def get_resolve():
    r = globals().get("resolve")
    if r:
        return r
    try:
        return bmd.scriptapp("Resolve")  # noqa: F821  (defined inside Resolve)
    except NameError:
        import DaVinciResolveScript as dvr  # external scripting (Resolve Studio)
        return dvr.scriptapp("Resolve")


def title(name):
    words = name.split("-")[1:]
    text = " ".join(words).replace("drivers", "driver's")
    return text[:1].upper() + text[1:]


def main():
    plan = json.load(open(PLAN))
    fps = plan["fps"]
    takes = [os.path.join(FILM_DIR, "segments", s["name"] + ".mp4") for s in plan["segments"]]
    missing = [t for t in takes if not os.path.exists(t)]
    if missing:
        print("Record the film first (sh tools/record-vande-bharat.sh). Missing: " + ", ".join(missing))
        return

    resolve = get_resolve()
    pm = resolve.GetProjectManager()
    project = pm.LoadProject(PROJECT) or pm.CreateProject(PROJECT)
    if not project:
        print("Could not create or open the project " + PROJECT)
        return
    for key, value in (("timelineResolutionWidth", str(plan["width"])), ("timelineResolutionHeight", str(plan["height"])),
                       ("timelineFrameRate", str(fps)), ("timelinePlaybackFrameRate", str(fps)),
                       ("videoMonitorFormat", "HD 1080p %d" % fps)):
        project.SetSetting(key, value)

    pool = project.GetMediaPool()
    root = pool.GetRootFolder()
    takes_bin = pool.AddSubFolder(root, "Takes")
    pool.SetCurrentFolder(takes_bin)
    items = pool.ImportMedia(takes) or []
    by_name = {}
    for item in items:
        by_name[os.path.splitext(item.GetName())[0]] = item
    ordered = [by_name[s["name"]] for s in plan["segments"] if s["name"] in by_name]

    stills = sorted(glob.glob(os.path.join(FILM_DIR, "stills", "*.png")))
    if stills:
        pool.SetCurrentFolder(pool.AddSubFolder(root, "Stills"))
        pool.ImportMedia(stills)
        pool.SetCurrentFolder(takes_bin)

    timeline = pool.CreateEmptyTimeline(TIMELINE)
    project.SetCurrentTimeline(timeline)
    pool.AppendToTimeline(ordered)

    # a marker at the head of every take, named for the shot
    at = 0
    for i, (seg, item) in enumerate(zip(plan["segments"], ordered)):
        frames = int(round(seg["seconds"] * fps))
        try:
            frames = int(item.GetClipProperty("Frames") or frames)
        except Exception:
            pass
        timeline.AddMarker(at, "Blue", "%02d  %s" % (i + 1, title(seg["name"])), seg["name"], 1)
        at += frames

    pm.SaveProject()
    print("Built '%s': %d takes on the timeline '%s' (%d frames at %d fps)." % (PROJECT, len(ordered), TIMELINE, at, fps))


main()
