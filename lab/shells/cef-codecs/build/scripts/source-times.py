#!/usr/bin/env python3
"""Lets ninja rebuild only what changed between two checkouts of Chromium.

Ninja rebuilds a step when one of its inputs is newer than its outputs. In a
fresh checkout every source is newer than the objects of the previous build, so
it would rebuild everything. This script records the sources of a build, and in
the next checkout gives back their recorded modification time to the files that
did not change: only those that did stay newer than the objects.

    source-times.py record <src> <list.gz>   writes the size, hash and mtime of every file
    source-times.py apply <src> <list.gz>    gives back its recorded mtime to every file
                                             whose content is the same, and the current
                                             time to the others

Leaves out <src>/out, the .git directories and the symbolic links. Used by
scripts/cef-build.sh (save-objects, fetch). A file it cannot read or touch keeps
its time, and is rebuilt: a failure here costs build time, never a stale object.
"""

import concurrent.futures
import gzip
import hashlib
import os
import stat
import sys

CHUNK = 1 << 20


def files(src):
    """Yields (relative path with "/", absolute path, os.stat_result)."""
    for root, dirs, names in os.walk(src):
        if root == src:
            dirs[:] = [d for d in dirs if d != "out"]
        dirs[:] = [d for d in dirs if d != ".git"]
        for name in names:
            if name == ".git":
                continue
            path = os.path.join(root, name)
            try:
                st = os.lstat(path)
            except OSError:
                continue
            if not stat.S_ISREG(st.st_mode):  # not the links, which lstat does not follow
                continue
            yield os.path.relpath(path, src).replace(os.sep, "/"), path, st


def digest(path):
    h = hashlib.blake2b(digest_size=16)
    try:
        with open(path, "rb") as f:
            while True:
                chunk = f.read(CHUNK)
                if not chunk:
                    break
                h.update(chunk)
    except OSError:
        return None
    return h.hexdigest()


def pool():
    return concurrent.futures.ThreadPoolExecutor(max_workers=2 * (os.cpu_count() or 2))


def record(src, listing):
    entries = list(files(src))
    with pool() as p:
        hashes = p.map(lambda e: digest(e[1]), entries, chunksize=64)
        count = 0
        with gzip.open(listing, "wt", encoding="utf-8", newline="\n") as out:
            for (rel, _, st), h in zip(entries, hashes):
                if h is None or "\t" in rel or "\n" in rel:
                    continue
                # Whole seconds: tar keeps no more of the objects' times, and a
                # source must not come out newer than an object built from it.
                out.write("%d\t%d\t%s\t%s\n" % (int(st.st_mtime), st.st_size, h, rel))
                count += 1
    print("Recorded %d files of %s" % (count, src))


def apply(src, listing):
    recorded = {}
    with gzip.open(listing, "rt", encoding="utf-8", newline="\n") as f:
        for line in f:
            mtime, size, h, rel = line.rstrip("\n").split("\t", 3)
            recorded[rel] = (int(mtime), int(size), h)

    entries = [(path, st, recorded.get(rel)) for rel, path, st in files(src)]

    def restore(entry):
        path, st, old = entry
        if old is None:
            kind = "new"
        elif old[1] != st.st_size or digest(path) != old[2]:
            kind = "changed"
        else:
            kind = "kept"
        try:
            if kind == "kept":
                if int(st.st_mtime) != old[0]:
                    os.utime(path, (st.st_atime, old[0]))
            else:
                # Now, whatever time the checkout gave it: a file that a hook
                # unpacked from an archive may keep an older time than the
                # objects, which would then not be rebuilt.
                os.utime(path, None)
        except OSError:
            return kind + (" and failed" if kind == "kept" else " and stale")
        return kind

    counts = {}
    with pool() as p:
        for result in p.map(restore, entries, chunksize=64):
            counts[result] = counts.get(result, 0) + 1
    print("Of the %d files of %s: %d unchanged and given back their time, %d changed and %d new, now"
          % (len(entries), src, counts.get("kept", 0), counts.get("changed", 0), counts.get("new", 0)))
    failed = counts.get("kept and failed", 0)
    stale = counts.get("changed and stale", 0) + counts.get("new and stale", 0)
    if failed:
        print("%d unchanged files whose time could not be set: rebuilt" % failed)
    if stale:
        sys.exit("%d changed or new files whose time could not be set: what they go into could be "
                 "left out of date. Build with clean." % stale)


def main(argv):
    if len(argv) != 4 or argv[1] not in ("record", "apply"):
        sys.exit("usage: source-times.py record|apply <src> <list.gz>")
    src = os.path.abspath(argv[2])
    if argv[1] == "record":
        record(src, argv[3])
    else:
        apply(src, argv[3])


if __name__ == "__main__":
    main(sys.argv)
