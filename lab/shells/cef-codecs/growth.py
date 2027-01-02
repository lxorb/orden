"""What the processes of a program hold, once a minute, and whether it grows."""
import statistics
import threading

import psutil

LIMIT = {"MB": 16, "handles": 50, "threads": 8}


def kind(process):
    named = [part[7:] for part in process.cmdline() if part.startswith("--type=")]
    service = [part.rsplit(".", 1)[-1] for part in process.cmdline() if part.startswith("--utility-sub-type=")]
    return " ".join(named + service) or "program"


def look(root):
    seen = {}
    for process in [root, *root.children(recursive=True)]:
        try:
            memory = process.memory_info()
            seen[f"{kind(process)} {process.pid}"] = {
                "MB": round(getattr(memory, "private", memory.rss) / 2**20, 1),
                "handles": process.num_handles() if psutil.WINDOWS else process.num_fds(),
                "threads": process.num_threads(),
            }
        except psutil.NoSuchProcess:
            pass
    return seen


class Growth:
    def __init__(self, pid):
        self.root, self.rows, self.ending = psutil.Process(pid), [], threading.Event()
        self.thread = threading.Thread(target=self.run, daemon=True)
        self.thread.start()

    def run(self):
        while not self.ending.wait(60):
            self.rows.append(look(self.root))

    def end(self):
        """The rows, and what is wrong: the last sixth of the time against the second one, when all has settled."""
        self.ending.set()
        self.thread.join()
        sixth = max(1, len(self.rows) // 6)
        early, late = self.rows[sixth : 2 * sixth], self.rows[-sixth:]
        wrong = [] if early else ["too short to tell"]
        for name in sorted(set().union(*early, *late)):
            if not all(name in row for row in early + late):
                wrong.append(f"{name} was not there all the time")
                continue
            words = []
            for what, limit in LIMIT.items():
                before, after = (statistics.median(row[name][what] for row in rows) for rows in (early, late))
                words.append(f"{what} {before:g} to {after:g}")
                if after - before > limit:
                    wrong.append(f"{name}: {what} grew from {before:g} to {after:g}")
            print(f"  {name}:", ", ".join(words))
        return self.rows, wrong
