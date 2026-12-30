import json
import pathlib
import sys

MOTIONS = ["splitter", "side bar", "all tabs", "window size"]
LAYERS = ["menu", "tip", "notice", "dialog", "palette", "peek"]
NONE = "not measured"


def motion(report, name):
    page, note = report.get(f"page: {name}"), report.get(f"note: {name}")
    if not page or NONE in page or page["no ring"] > page["frames"] / 2:
        return NONE
    said = f"{page['wrong']} of {page['frames']} frames off, up to {page['furthest px']:g} px"
    if page["wrong"]:
        said += f", {page['outside its place']} outside its place"
    if page["blank"]:
        said += f", {page['blank']} blank"
    if page.get("content at another size", 0) > page["frames"] / 10:
        said += f", content at another size in {page['content at another size']}"
    if page["longest still"] > 3:
        said += f", still for {page['longest still']}"
    if note and NONE not in note and note["wrong"]:
        said += f" (the note itself: {note['wrong']})"
    return said


def layer(report, name):
    said = report.get(f"layer: {name}")
    if not said or NONE in said:
        return NONE
    if not said["shows over the page"]:
        return "under the page"
    late, holes, still = said["frames the page lay over it"], said["frames with holes"], said.get("longest still", 0)
    words = [late and f"{late} frames late", holes and f"{holes} frames with holes", still > 3 and f"page still for {still}"]
    return ", ".join(word for word in words if word) or "right"


def flags(name):
    def read(report):
        said = report.get(name)
        if not said or NONE in said:
            return NONE
        tries = said.get("tries", 1)
        wrong = [key for key, value in said.items() if key != "tries" and value is not True]
        return ("right" if not wrong else "not: " + ", ".join(wrong)) + (f", {tries} tries" if tries > 1 else "")

    return read


def codecs(names):
    def read(report):
        said = report.get("codecs")
        if not said or NONE in said:
            return NONE
        return ", ".join(name for name in names if said.get(name) == "yes") or "none"

    return read


def rest(name):
    def read(report):
        said = report.get("rest")
        return f"{said[name]:g}" if said and name in said else NONE

    return read


def quick(report):
    said = report.get("quick")
    if not said or NONE in said:
        return NONE
    return f"{said['key to picture ms, page']:g} (the interface itself: {said['key to picture ms, interface']:g})"


def scroll(report):
    said = report.get("scroll")
    if not said or NONE in said:
        return NONE
    return f"a frame every {said['frame ms']:g} ms, longest {said['longest ms']:g}"


ROWS = [
    ("Engine", lambda report: report["about"]["engine"]),
    ("Patches", lambda report: str(len(report["about"]["patches"]))),
    ("H.264 and AAC", codecs(["H.264 and AAC", "H.264 without sound", "AAC"])),
    ("Other formats", codecs(["MP3", "VP9 and Opus", "AV1 and Opus", "HEVC and AAC"])),
    *[(f"Motion: {name}", lambda report, name=name: motion(report, name)) for name in MOTIONS],
    *[(f"Over the page: {name}", lambda report, name=name: layer(report, name)) for name in LAYERS],
    ("Round corners", flags("shape")),
    ("Keys, focus, pointer", flags("keys")),
    ("Full screen of a page", flags("full screen")),
    ("Key to picture, ms", quick),
    ("Scrolling", scroll),
    ("Drag out of the page", flags("drag")),
    ("Moving a tab", flags("moves")),
    ("Interface after s", lambda report: f"{report['start']['interface asks after s']:g}"),
    ("Processor at rest, %", rest("processor %")),
    ("Memory, MB", rest("memory MB")),
    ("Processes", rest("processes")),
    ("Download, MB", lambda report: f"{report['size MB']:g}" if report.get("size MB") else NONE),
]


def main():
    found = {path.parent.name.removeprefix("report-"): path for root in sys.argv[1:] for path in pathlib.Path(root).rglob("report.json")}
    reports = [(name, json.loads(path.read_text(encoding="utf-8"))) for name, path in sorted(found.items())]
    print("| | " + " | ".join(name for name, _ in reports) + " |")
    print("|---" * (len(reports) + 1) + "|")
    for title, read in ROWS:
        cells = []
        for _, report in reports:
            try:
                cells.append(read(report))
            except (KeyError, TypeError):
                cells.append(NONE)
        print(f"| {title} | " + " | ".join(cells) + " |")


main()
