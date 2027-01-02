"""notice.py <CEF_VERSION> <dir>: what there is that our engine does not have yet.

Writes one file for each finding, <dir>/<n>: the title of the issue, then its text. It looks at
CEF's list of builds, at Chrome's extended stable releases, and at Chrome's own notes for holes
that are exploited already. An answer that is not as expected ends it with an error.
"""
import datetime
import html
import json
import pathlib
import re
import sys
import urllib.request

CEF = "https://cef-builds.spotifycdn.com/index.json"
CHROME = "https://chromiumdash.appspot.com/fetch_releases?num=50&platform=Windows&channel=Extended"
NOTES = "https://chromereleases.googleblog.com/feeds/posts/default?alt=json&max-results=50&q=%22in+the+wild%22"
SYSTEMS = ("linux64", "linuxarm64", "windows64", "windowsarm64", "macosarm64", "macosx64")
EXPLOITED = re.compile(r"[^.]*\bexploits? for\b[^.]*\bin the wild\b[^.]*")


def get(url):
    with urllib.request.urlopen(url, timeout=120) as answer:
        return json.load(answer)


def number(version):
    return tuple(map(int, version.split(".")))


def chromium(cef):
    return cef.split("+chromium-")[1]


ours = pathlib.Path(sys.argv[1]).read_text().strip()
out = pathlib.Path(sys.argv[2])
mine = chromium(ours)
found = []

chrome = {r["version"]: datetime.datetime.fromtimestamp(r["time"] / 1000, datetime.UTC) for r in get(CHROME)}
milestones = {number(mine)[0], max(map(number, chrome))[0]}
for milestone in sorted(milestones):
    newest = max((v for v in chrome if number(v)[0] == milestone), key=number, default=mine)
    if number(newest) > number(mine):
        found.append((
            f"Chrome {newest} is out, the engine has {mine}",
            f"Chrome's extended stable track, {chrome[newest]:%Y-%m-%d}. The engine follows when CEF has a build of it, "
            "or at once if one of the fixed holes is exploited already.",
        ))

index = get(CEF)
offered = [{v["cef_version"] for v in index[s]["versions"] if v["channel"] == "stable"} for s in SYSTEMS]
everywhere = set.intersection(*offered)
later = [v for v in everywhere if number(chromium(v))[0] in milestones and number(chromium(v)) > number(mine)]
if later:
    best = max(later, key=lambda v: number(chromium(v)))
    found.append((f"CEF {best} is out", f"The engine is {ours}. Write this version into CEF_VERSION and its whole commit into CEF_COMMIT."))

# When the Chromium of our engine came out; the oldest release in the list, if it is not in it.
# Some days earlier, because a note can come before the version: a hole that we have closed
# already may be told once, one that is open is never left out.
since = chrome.get(mine, min(chrome.values())) - datetime.timedelta(days=4)
for entry in get(NOTES)["feed"]["entry"]:
    title = entry["title"]["$t"]
    when = datetime.datetime.fromisoformat(entry["published"]["$t"]).astimezone(datetime.UTC)
    text = html.unescape(re.sub("<[^>]+>", " ", entry["content"]["$t"]))
    said = EXPLOITED.search(text)
    if "Desktop" not in title or when <= since or not said:
        continue
    holes = sorted(set(re.findall(r"CVE-\d{4}-\d+", said[0])))
    link = next(one["href"] for one in entry["link"] if one["rel"] == "alternate")
    found.append((
        f"URGENT: {', '.join(holes)} is exploited already",
        f"{' '.join(said[0].split())}.\n\n{link}\n\nIf the engine ({mine}) does not have the fix: do not wait for CEF: write the first version of Chrome's extended stable "
        "track that has the fix behind +chromium- in CEF_VERSION, and leave the rest of it and CEF_COMMIT as they are.",
    ))

out.mkdir(parents=True, exist_ok=True)
for n, (title, text) in enumerate(found):
    (out / str(n)).write_text(f"{title}\n{text}\n")
    print(title)
