import argparse
import json
import os
import pathlib
import queue
import subprocess
import sys

import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import mss
import numpy
import psutil
from PIL import Image

import hands

RING = 6
BITS = 10
CELL = 8
OFF = 1.5
BLANK = 0.02
FROZEN = 8
MOST = 400
WIDTH, HEIGHT = 1000, 700


class Line:
    def __init__(self):
        self.asked, self.answers, self.told, self.seen = {}, {}, [], {}
        self.count, self.lock, self.news = 0, threading.Condition(), threading.Condition()
        line = self

        class Door(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *_):
                pass

            def reply(self, body=b"null", code=200):
                self.send_response(code)
                for name, value in {
                    "content-type": "application/json",
                    "content-length": str(len(body)),
                    "access-control-allow-origin": "*",
                    "access-control-allow-private-network": "true",
                    "cache-control": "no-store",
                }.items():
                    self.send_header(name, value)
                self.end_headers()
                self.wfile.write(body)

            def do_OPTIONS(self):
                self.send_response(204)
                for name, value in {"origin": "*", "methods": "*", "headers": "*", "private-network": "true"}.items():
                    self.send_header(f"access-control-allow-{name}", value)
                self.send_header("content-length", "0")
                self.end_headers()

            def do_GET(self):
                where = urlparse(self.path)
                window = parse_qs(where.query).get("window", [""])[0]
                line.seen.setdefault(window, time.perf_counter())
                try:
                    asked = line.asked.setdefault(window, queue.Queue()).get(timeout=20)
                except queue.Empty:
                    asked = None
                self.reply(json.dumps(asked).encode())

            def do_POST(self):
                where = urlparse(self.path)
                said = json.loads(self.rfile.read(int(self.headers["content-length"])) or b"null")
                query = parse_qs(where.query)
                with line.news:
                    if where.path.endswith("/done"):
                        line.answers[int(query["ask"][0])] = said
                    else:
                        line.told.append({**said, "page": query.get("page", [""])[0], "at": time.perf_counter()})
                    line.news.notify_all()
                self.reply()

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Door)
        self.server.daemon_threads = True
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.base = f"http://127.0.0.1:{self.server.server_address[1]}/"

    def until(self, test, seconds):
        end = time.perf_counter() + seconds
        with self.news:
            while not (found := test()):
                left = end - time.perf_counter()
                if left <= 0:
                    return None
                self.news.wait(min(left, 0.2))
            return found

    def ask(self, window, what, seconds=15, **more):
        self.count += 1
        number = self.count
        self.asked.setdefault(window, queue.Queue()).put({"ask": number, "do": what, **more})
        said = self.until(lambda: self.answers.get(number), seconds)
        if said is None:
            raise Fault(f"{what} was not answered in {seconds} s")
        if "fault" in said:
            raise Fault(f"{what}: {said['fault']}")
        return said["value"]

    def page(self, name, seconds=10, since=0.0, **want):
        def test():
            for one in self.told:
                if one["page"] == name and one["at"] >= since and all(one.get(key) == value for key, value in want.items()):
                    return one
            return None

        return self.until(test, seconds)


class Fault(Exception):
    pass


def pixels(shot):
    return numpy.frombuffer(shot.bgra, numpy.uint8).reshape(shot.height, shot.width, 4)[..., :3]


def magenta(image):
    blue, green, red = (image[..., at].astype(numpy.int16) for at in range(3))
    low = numpy.minimum(red, blue)
    return (low > 80) & (green < low * 0.4) & (numpy.abs(red - blue) < 60)


def cyan(image):
    return (image[..., 0] > 190) & (image[..., 1] > 190) & (image[..., 2] < 90)


def spread(mask, least):
    across, down = numpy.flatnonzero(mask.sum(0) >= least), numpy.flatnonzero(mask.sum(1) >= least)
    if not len(across) or not len(down):
        return None
    return int(across[0]), int(down[0]), int(across[-1]) + 1, int(down[-1]) + 1


def pure(line, channel):
    others = [one for one in range(3) if one != channel]
    return (line[:, channel] > 190) & (line[:, others[0]] < 130) & (line[:, others[1]] < 130)


class Check:
    def __init__(self, options):
        self.options, self.line = options, Line()
        self.out = pathlib.Path(options.out)
        self.out.mkdir(parents=True, exist_ok=True)
        self.results = {}
        self.grab = mss.MSS()

    def ask(self, what, **more):
        return self.line.ask(self.window, what, **more)

    def tree(self):
        try:
            every = [self.root, *self.root.children(recursive=True)]
        except psutil.Error:
            every = []
        also = [name.lower() for name in self.options.also]
        if also:
            known = {one.pid for one in every}
            for one in psutil.process_iter(["name", "create_time"]):
                name = (one.info["name"] or "").lower()
                if one.pid not in known and any(part in name for part in also) and one.info["create_time"] >= self.began_wall - 1:
                    every.append(one)
        return every

    def start(self):
        env = {**os.environ, "LAB_CHECK": self.line.base}
        self.log = open(self.out / "app.log", "wb")
        self.began, self.began_wall = time.perf_counter(), time.time()
        self.root = psutil.Popen(self.options.command, env=env, stdout=self.log, stderr=subprocess.STDOUT)
        window = self.line.until(lambda: next(iter(self.line.seen), None), 60)
        if window is None:
            raise SystemExit(f"the app asked nothing in 60 s, exit code {self.root.poll()}")
        self.window = window
        started = self.line.seen[window] - self.began
        hello = self.ask("hello")
        self.info = hello
        self.results["about"] = {**{key: hello[key] for key in ("name", "engine", "patches", "agent", "ratio")}, "system": hands.SYSTEM}
        self.results["start"] = {"interface asks after s": round(started, 2)}

    def settle(self, seconds=0.6):
        time.sleep(seconds)

    def frame(self):
        self.settle(1)
        hands.clear(True)
        self.settle(1)
        found = []
        for _ in range(20):
            found = hands.windows({one.pid for one in self.tree()} | {self.root.pid})
            if found:
                break
            self.settle(0.5)
        self.handle = found[0] if found else None
        if self.handle is not None:
            hands.place(self.handle, 0, 0, WIDTH, HEIGHT)
            hands.front(self.handle)
        self.settle(1)
        self.calibrate()

    def calibrate(self):
        whole = self.grab.monitors[0]
        self.ask("find", on=False)
        self.settle()
        before = pixels(self.grab.grab(whole)).astype(numpy.int16)
        self.ask("find", on=True)
        self.settle()
        after = pixels(self.grab.grab(whole))
        self.ask("find", on=False)
        mask = cyan(after) & (numpy.abs(after.astype(numpy.int16) - before).sum(2) > 60)
        box = spread(mask, 20)
        if box is None:
            Image.fromarray(after[..., ::-1]).save(self.out / "lost.png")
            raise SystemExit("the interface's mark is not on the screen")
        scale = after.shape[1] / whole["width"]
        self.pixel = (box[2] - box[0]) / 40
        self.unit = self.pixel / scale
        self.origin = whole["left"] + box[0] / scale - 300 * self.unit, whole["top"] + box[1] / scale - 200 * self.unit
        self.size = self.ask("hello")["size"]

    def at(self, x, y):
        return self.origin[0] + x * self.unit, self.origin[1] + y * self.unit

    def region(self, width=None, height=None):
        return {
            "left": round(self.origin[0]),
            "top": round(self.origin[1]),
            "width": round((width or self.size[0]) * self.unit),
            "height": round((height or self.size[1]) * self.unit),
        }

    def shot(self, name=None):
        image = pixels(self.grab.grab(self.region())).copy()
        if name:
            Image.fromarray(image[..., ::-1]).save(self.out / f"{name}.png")
        return image

    def film(self, act, tail=0.6):
        frames, taken, going, region = [], [], threading.Event(), self.region()

        def take():
            with mss.MSS() as grab:
                last = None
                while not going.is_set() and len(frames) < MOST:
                    began = time.perf_counter()
                    image = pixels(grab.grab(region))
                    number = self.interface(image)
                    taken.append(began)
                    if number != last:
                        frames.append((began, image))
                    last = number
                    time.sleep(max(0, 0.004 - (time.perf_counter() - began)))

        self.ask("count", on=True)
        thread = threading.Thread(target=take)
        thread.start()
        time.sleep(0.1)
        try:
            said = act()
            time.sleep(tail)
        finally:
            going.set()
            thread.join()
            self.ask("count", on=False)
        self.looks = len(taken)
        return frames, said

    def number(self, image, left, top, cell, bits):
        row = round(top + cell / 2)
        if not 0 <= row < image.shape[0]:
            return None
        value = 0
        for bit in range(bits):
            column = round(left + (bit + 0.5) * cell)
            if not 0 <= column < image.shape[1]:
                return None
            cell_colour = image[row, column].astype(numpy.int16)
            if cell_colour.max() - cell_colour.min() > 60:
                return None
            value |= int(cell_colour[1] > 80) << bit
        return value

    def interface(self, image):
        top = self.mark(image)
        return None if top is None else self.number(image, (8 + CELL) * self.pixel, top[0], CELL * self.pixel, BITS)

    def mark(self, image):
        cell = CELL * self.pixel
        column = image[:, round((8 + CELL / 2) * self.pixel)]
        last = round(8 * self.pixel + (BITS + 1.5) * cell)
        found = numpy.flatnonzero(pure(column, 2))
        if last >= image.shape[1] or not len(found):
            return None
        for rows in reversed(numpy.split(found, numpy.flatnonzero(numpy.diff(found) > 1) + 1)):
            middle = int(rows[len(rows) // 2])
            if len(rows) >= cell * 0.6 and pure(image[middle : middle + 1, last], 0)[0]:
                return int(rows[0]), int(rows[-1]) + 1
        return None

    def inside(self, image):
        rows = self.mark(image)
        if rows is None:
            return None
        ends = numpy.flatnonzero(pure(image[(rows[0] + rows[1]) // 2], 1))
        if not len(ends):
            return None
        first, width = int(ends[0]), 1
        while width < len(ends) and ends[width] == first + width:
            width += 1
        whole = CELL * self.pixel * 0.9
        narrow, short = width < whole, rows[1] - rows[0] < whole
        right = first + width + (0 if narrow else round(2 * self.pixel))
        return image[: rows[1], :right], right if narrow else None, rows[1] if short else None

    def judge(self, frames, name, page=True):
        last, seen, wrong, blank, worst, frozen, still, count = None, 0, 0, 0, 0.0, 0, 0, None
        lost, cut, outside, unread, kept, stamps = 0, 0, 0, 0, None, []
        for at, image in frames:
            number = self.interface(image)
            if number == last:
                continue
            last = number
            seen += 1
            stamps.append(at)
            whole = self.inside(image)
            if whole is None:
                lost += 1
                continue
            image, right, bottom = whole
            ring = spread(cyan(image), 6)
            if ring is not None and (ring[2] == right or ring[3] == bottom):
                cut += 1
                continue
            if ring is None or ring[2] - ring[0] < 60:
                lost += 1
                continue
            inner = image[ring[1] : ring[3], ring[0] : ring[2]]
            mask = magenta(inner)
            filled = spread(mask, 8)
            share = (ring[2] - ring[0]) / (self.pixel * self.whole) if self.whole else 1
            thick = RING * self.pixel * min(1, max(0.1, share))
            room = max(1, (inner.shape[1] - 2 * thick) * (inner.shape[0] - 2 * thick))
            if filled is None or mask.sum() < room * 0.3:
                blank += 1
                kept = image
                continue
            wide, tall = inner.shape[1], inner.shape[0]
            sides = [(one - thick) / self.pixel for one in (filled[0], filled[1], wide - filled[2], tall - filled[3])]
            apart = max(abs(one) for one in sides)
            outside += min(sides) < -OFF - 0.5
            if apart > OFF + 0.5:
                wrong += 1
                if apart > worst:
                    worst, kept = apart, image
            if page:
                left, top = ring[0] + filled[0] + 20 * share * self.pixel, ring[1] + filled[3] - 18 * share * self.pixel
                shown = self.number(image, left, top, 12 * share * self.pixel, 8)
                unread += shown is None
                still = still + 1 if shown is not None and shown == count else 0
                count = shown
                frozen = max(frozen, still)
        if seen - lost - cut < max(5, seen * 0.5):
            raise Fault(f"the frame of the page could not be seen in {lost} of {seen} pictures")
        if kept is not None:
            Image.fromarray(kept[..., ::-1]).save(self.out / f"{name}.png")
        gaps = numpy.diff(stamps) * 1000 if len(stamps) > 1 else numpy.array([0])
        return {
            "frames": seen,
            "wrong": wrong,
            "furthest px": round(worst, 1),
            "outside its place": outside,
            "blank": blank,
            "no ring": lost,
            "cut by the window": cut,
            **({"longest still": frozen, "content at another size": unread} if page else {}),
            "frame ms": round(float(numpy.median(gaps)), 1),
            "looks": self.looks,
        }

    def told(self, name):
        return f"{self.line.base}told?page={name}"

    def open(self, file, name, pane=0):
        from urllib.parse import quote

        found = self.ask("open", url=f"{file}?told={quote(self.told(name), safe='')}", pane=pane)
        if not self.line.page(name, 20, loaded=True):
            raise Fault(f"{file} did not load")
        self.settle()
        return found

    def scene(self, name, run):
        hands.clear()
        if self.handle is not None and hands.SYSTEM == "windows":
            hands.front(self.handle)
        try:
            self.results[name] = run()
        except (Fault, psutil.Error, OSError, IndexError, TypeError, KeyError) as fault:
            self.results[name] = {"not measured": f"{type(fault).__name__}: {fault}"}
        print(name, json.dumps(self.results[name]), flush=True)

    def motion(self, target, page):
        kind = "page" if page else "note"
        self.ask("show", id=target)
        self.ask("mark", id=target, on=True)
        self.settle()
        self.whole = self.ask("sheet", id=target)["sheet"][2]
        self.shot(f"{kind}-still")

        def split():
            x, y, width, height = self.ask("box", name=".splitter")
            if not width:
                raise Fault("there is no splitter")
            start, end = self.at(x + width / 2, y + height / 3), self.at(x - 130, y + height / 3)
            hands.point(*start)
            time.sleep(0.1)

            def act():
                hands.press(True)
                time.sleep(0.1)
                hands.glide(start, end, 0.7)
                hands.glide(end, start, 0.7)
                hands.press(False)

            before = self.whole
            self.whole = 0
            frames, _ = self.film(act)
            self.whole = 0
            said = self.judge(frames, f"{kind}-split", page)
            self.whole = before
            return said

        def there_and_back(what, on, off, fixed=True):
            def act():
                self.ask(what, **on)
                time.sleep(0.7)
                self.ask(what, **off)

            frames, _ = self.film(act, 0.7)
            before = self.whole
            if not fixed:
                self.whole = 0
            said = self.judge(frames, f"{kind}-{what}", page)
            self.whole = before
            return said

        def resize():
            if self.handle is None:
                raise Fault("the window was not found")
            sizes = []
            for by in (40, 0):
                hands.place(self.handle, 0, 0, WIDTH - by * 5, HEIGHT - by * 3)
                self.settle()
                sizes.append(self.ask("hello")["size"])
            if sizes[1][0] - sizes[0][0] < 100:
                raise Fault("the window did not change its size")
            self.calibrate()

            def act():
                for at in list(range(0, 41)) + list(range(40, -1, -1)):
                    hands.place(self.handle, 0, 0, WIDTH - at * 5, HEIGHT - at * 3)
                    time.sleep(1 / 60)

            before, self.whole = self.whole, 0
            try:
                frames, _ = self.film(act)
                return self.judge(frames, f"{kind}-resize", page)
            finally:
                self.whole = before
                self.calibrate()

        self.scene(f"{kind}: splitter", split)
        self.scene(f"{kind}: side bar", lambda: there_and_back("side", {"on": False}, {"on": True}, False))
        self.scene(f"{kind}: all tabs", lambda: there_and_back("overview", {"on": True}, {"on": False}))
        self.scene(f"{kind}: window size", resize)
        self.ask("mark", id=target, on=False)

    def layers(self, target):
        self.ask("show", id=target)
        self.settle()
        for name in ("menu", "tip", "notice", "dialog", "palette", "peek"):
            self.scene(f"layer: {name}", lambda name=name: self.filmed(name, target))
        self.ask("side", on=True)
        self.settle()

    def filmed(self, name, target):
        for _ in range(3):
            said = self.layer(name, target)
            if said["frames"] >= 5:
                return said
        raise Fault("the screen was not filmed fast enough")

    def layer(self, name, target):
        if name == "peek":
            self.ask("side", on=False)
            self.settle(1)
        frames, said = self.film(lambda: self.ask("layer", name=name, on=True), 0.9)
        x, y, width, height = self.ask("layerBox", name=name) or said["box"]
        self.shot(f"layer-{name}")
        slot = self.ask("sheet", id=target)["slot"]
        left, top = max(x, slot[0]) + 3, max(y, slot[1]) + 3
        right, bottom = min(x + width, slot[0] + slot[2]) - 3, min(y + height, slot[1] + slot[3]) - 3
        if right - left < 6 or bottom - top < 6:
            self.ask("layer", name=name, on=False)
            raise Fault("the layer does not lie over the page")
        cut = tuple(slice(round(one * self.pixel), round(two * self.pixel)) for one, two in ((top, bottom), (left, right)))
        around = tuple(
            slice(round(one * self.pixel), round((one + two) * self.pixel)) for one, two in ((slot[1], slot[3]), (slot[0], slot[2]))
        )
        last, first, after, covered, holes, still, count, frozen = None, None, 0, 0, 0, 0, None, 0
        whole = float(magenta(frames[0][1][around]).mean())
        own = (right - left) * (bottom - top) / (slot[2] * slot[3])
        for _, image in frames:
            number = self.interface(image)
            if number == last or number is None:
                continue
            last = number
            if first is None and 0 < (number - said["at"]) % 2**BITS < 512:
                first = number
            if first is None:
                continue
            after += 1
            if after > 12 or name in ("menu", "tip"):
                covered += float(magenta(image[cut]).mean()) > 0.02
            holes += float(magenta(image[around]).mean()) < whole - own - 0.12
            shown = self.number(image, (slot[0] + 20) * self.pixel, (slot[1] + slot[3] - 18) * self.pixel, 12 * self.pixel, 8)
            still = still + 1 if shown is not None and shown == count else 0
            count, frozen = shown, max(frozen, still)
        shows = float(magenta(self.shot()[cut]).mean()) < 0.02
        self.ask("layer", name=name, on=False)
        self.settle(0.4)
        return {"shows over the page": shows, "frames the page lay over it": covered, "frames with holes": holes, **({} if name == "peek" else {"longest still": frozen}), "frames": after}

    def shape(self, target):
        self.ask("show", id=target)
        self.settle()
        slot = self.ask("sheet", id=target)["slot"]
        image = self.shot("corners")

        def is_page(x, y):
            return bool(magenta(image[round(y * self.pixel) : round(y * self.pixel) + 1, round(x * self.pixel) : round(x * self.pixel) + 1]).all())

        x, y, right, bottom = slot[0], slot[1], slot[0] + slot[2], slot[1] + slot[3]
        said = {"round below": not is_page(x + 1, bottom - 2) and not is_page(right - 2, bottom - 2) and is_page(x + 6, bottom - 6)}
        self.ask("overview", on=True)
        self.settle(1)
        self.shot("all-tabs")
        self.ask("overview", on=False)
        self.settle(1)
        return said

    def moves(self, target, name):
        def load():
            return [one["load"] for one in self.line.told if one["page"] == name and one.get("loaded")]

        self.ask("mark", id=target, on=False)
        before = len(load())
        self.ask("move", id=target, pane=1)
        self.settle(1)
        said = {"to the other side without loading": len(load()) == before}
        self.ask("move", id=target, pane=0)
        self.settle(1)
        old = set(self.line.seen)
        moved = self.ask("window", id=target, to=None)
        said["to a new window"] = moved
        if moved:
            other = self.line.until(lambda: next((one for one in self.line.seen if one not in old), None), 20)
            self.settle(2)
            said["without loading"] = len(load()) == before
            if other:
                found = self.line.ask(other, "state")["state"]["tabs"]
                said["arrived"] = [one["id"] for one in found] == [target]
                back = self.line.ask(other, "window", id=target, to=self.window)
                self.settle(2)
                said["and back"] = back and len(load()) == before
        return said

    def keys(self, target, name):
        self.ask("show", id=target)
        self.settle()
        if self.handle is not None:
            hands.front(self.handle)
        slot = self.ask("sheet", id=target)["slot"]
        said = {}
        since = time.perf_counter()
        x, y = slot[0] + slot[2] / 2, slot[1] + slot[3] / 2
        hands.click(*self.at(x, y))
        hit = self.line.page(name, 3, since, kind="click")
        said["click lands"] = bool(hit) and abs(hit["x"] - slot[2] / 2) < 2 and abs(hit["y"] - slot[3] / 2) < 2
        hands.click(*self.at(slot[0] + 60, slot[1] + slot[3] - 36))
        time.sleep(0.3)
        for one in "tea":
            hands.chord(one)
        said["typing lands"] = bool(self.line.page(name, 3, since, kind="typed", text="tea"))
        hands.chord("ctrl", "k")
        time.sleep(0.6)
        state = self.ask("state")
        said["shortcut reaches the interface"] = "palette" in state["layers"]
        said["the page does not see it"] = not self.line.page(name, 0.2, since, kind="keydown", key="k")
        for one in "tea":
            hands.chord(one)
        time.sleep(0.4)
        said["typing goes to the palette"] = len([one for one in self.line.told if one["page"] == name and one.get("kind") == "typed" and one["at"] >= since]) == 3
        hands.chord("escape")
        time.sleep(0.4)
        said["Escape closes it"] = "palette" not in self.ask("state")["layers"]
        hands.chord("t")
        said["focus is back in the page"] = bool(self.line.page(name, 2, since, kind="typed", text="teat"))
        hands.point(*self.at(x, y))
        hands.wheel(-3)
        said["wheel lands"] = bool(self.line.page(name, 2, since, kind="wheel"))
        self.ask("layer", name="menu", on=True)
        time.sleep(0.4)
        box = self.ask("layerBox", name="menu")
        since = time.perf_counter()
        hands.click(*self.at(min(box[0] + 30, slot[0] + slot[2] - 12), box[1] + 4 + 28 * 3.5))
        time.sleep(0.4)
        said["a click on a menu misses the page"] = not self.line.page(name, 0.3, since, kind="click")
        self.ask("layer", name="menu", on=False)
        return said

    def changes(self, x, y, width, height, act, seconds):
        region = self.region()
        left, top = self.at(x, y)
        region.update(left=round(left), top=round(top), width=max(2, round(width * self.unit)), height=max(2, round(height * self.unit)))
        seen, last, thread = [], None, threading.Thread(target=act)
        with mss.MSS() as grab:
            last = grab.grab(region).raw
            began = time.perf_counter()
            thread.start()
            while time.perf_counter() - began < seconds:
                now = grab.grab(region).raw
                if now != last:
                    seen.append(time.perf_counter())
                    last = now
                time.sleep(0.001)
        thread.join()
        return began, seen

    def delay(self, x, y):
        taken = []
        for _ in range(12):
            pressed = []

            def act():
                time.sleep(0.05)
                pressed.append(time.perf_counter())
                hands.key("a", True)
                time.sleep(0.03)
                hands.key("a", False)

            _, seen = self.changes(x + 6, y + 6, 12, 12, act, 0.35)
            if seen:
                taken.append((seen[0] - pressed[0]) * 1000)
            time.sleep(0.05)
        if len(taken) < 6:
            raise Fault(f"only {len(taken)} of 12 presses were seen")
        return round(float(numpy.median(taken)), 1)

    def quick(self, target):
        self.ask("show", id=target)
        self.settle()
        slot = self.ask("sheet", id=target)["slot"]
        hands.click(*self.at(slot[0] + slot[2] / 2, slot[1] + slot[3] / 2))
        time.sleep(0.3)
        page = self.delay(slot[0] + slot[2] - 44, slot[1] + slot[3] - 84)
        x, y, _, _ = self.ask("flip", on=True)
        hands.click(*self.at(x + 3, y + 3))
        time.sleep(0.3)
        own = self.delay(x, y)
        self.ask("flip", on=False)
        return {"key to picture ms, page": page, "key to picture ms, interface": own}

    def scroll(self, target):
        slot = self.ask("sheet", id=target)["slot"]
        hands.point(*self.at(slot[0] + slot[2] / 2, slot[1] + slot[3] / 2))
        time.sleep(0.3)

        def act():
            for _ in range(30):
                hands.wheel(-1)
                time.sleep(0.04)

        _, seen = self.changes(slot[0] + 40, slot[1] + slot[3] / 2, min(200, slot[2] / 2), 120, act, 1.6)
        if len(seen) < 5:
            raise Fault("the page did not scroll")
        gaps = numpy.diff(seen) * 1000
        return {"frame ms": round(float(numpy.median(gaps)), 1), "longest ms": round(float(gaps.max()), 1), "frames": len(seen)}

    def drags(self, target, note, name):
        for tries in range(1, 4):
            said = self.drag(target, note, name)
            if all(said.values()):
                break
        return {**said, "tries": tries}

    def drag(self, target, note, name):
        slot = self.ask("sheet", id=target)["slot"]
        other = self.ask("sheet", id=note)["slot"]
        start = self.at(slot[0] + slot[2] - 45, slot[1] + slot[3] - 36)
        end = self.at(other[0] + other[2] / 2, other[1] + other[3] / 3)
        hands.point(*start)
        time.sleep(0.2)
        hands.press(True)
        time.sleep(0.2)
        hands.glide(start, end, 0.8)
        time.sleep(0.3)
        hands.press(False)
        time.sleep(0.6)
        self.shot("dragged")
        told = [one["kind"] for one in self.line.told if one["page"] == name and str(one.get("kind")).startswith("drag")]
        return {"the page began and ended it": told[-2:] == ["dragstart", "dragend"], "words from the page to a note": "Carried words" in (self.ask("text", name=f'.sheet[data-id="{note}"] .note') or "")}

    def rest(self):
        self.settle(4)
        every = self.tree()

        def spent():
            total = 0.0
            for one in every:
                try:
                    used = one.cpu_times()
                    total += used.user + used.system
                except psutil.Error:
                    pass
            return total

        before, at = spent(), time.perf_counter()
        time.sleep(10)
        cpu = (spent() - before) / (time.perf_counter() - at) * 100
        memory, kind = 0, set()
        for one in every:
            try:
                full = one.memory_full_info()
                part = "pss" if hasattr(full, "pss") else "uss"
                memory += getattr(full, part)
                kind.add(part)
            except (psutil.Error, OSError):
                try:
                    memory += one.memory_info().rss
                    kind.add("rss")
                except psutil.Error:
                    pass
        return {"processor %": round(max(0, cpu), 1), "memory MB": round(memory / 2**20), "counted as": sorted(kind), "processes": len(every)}

    def run(self):
        self.start()
        self.frame()
        self.whole = 0
        page = self.open("mark.html", "mark")
        note = self.ask("note", pane=1)
        self.scene("shape", lambda: self.shape(page))
        self.motion(page, True)
        self.motion(note, False)
        self.layers(page)
        self.scene("keys", lambda: self.keys(page, "mark"))
        self.scene("quick", lambda: self.quick(page))
        self.scene("drag", lambda: self.drags(page, note, "mark"))
        self.scene("moves", lambda: self.moves(page, "mark"))
        self.ask("close", id=page)
        self.scene("codecs", self.codecs)
        full = self.open("full.html", "full")
        self.scene("full screen", lambda: self.full(full, "full"))
        self.ask("close", id=full)
        long = self.open("long.html", "long")
        self.scene("scroll", lambda: self.scroll(long))
        self.scene("rest", self.rest)
        self.results["size MB"] = self.options.size

    def full(self, target, name):
        slot = self.ask("sheet", id=target)["slot"]
        x, y = slot[0] + slot[2] / 2, slot[1] + slot[3] / 2
        said = {}
        for turn in ("", ", second time"):
            since = time.perf_counter()
            hands.click(*self.at(x, y))
            whole = self.line.page(name, 5, since, kind="size", full=True)
            time.sleep(2)
            self.shot(f"full{turn[2:3]}")
            sizes = [one for one in self.line.told if one["page"] == name and one.get("kind") == "size"]
            said[f"a click fills the screen{turn}"] = bool(whole) and sizes[-1]["seen"] and sizes[-1]["width"] > slot[2] + 20
            since = time.perf_counter()
            hands.chord("t")
            said[f"typing lands{turn}"] = bool(self.line.page(name, 2, since, kind="keydown", key="t"))
            hands.chord("escape")
            left = self.line.page(name, 4, since, kind="size", full=False)
            time.sleep(2)
            sizes = [one for one in self.line.told if one["page"] == name and one.get("kind") == "size"]
            said[f"Escape leaves it{turn}"] = bool(left) and not sizes[-1]["full"]
            slot = self.ask("sheet", id=target)["slot"]
            x, y = slot[0] + slot[2] / 2, slot[1] + slot[3] / 2
            try:
                self.calibrate()
            except SystemExit:
                said[f"the window is back{turn}"] = False
                break
            said[f"the page is back in its place{turn}"] = sizes[-1]["seen"] and abs(sizes[-1]["width"] - slot[2]) < 2 and abs(sizes[-1]["height"] - slot[3]) < 2
            since = time.perf_counter()
            hands.chord("t")
            said[f"typing lands after it{turn}"] = bool(self.line.page(name, 2, since, kind="keydown", key="t"))
        self.shot("full-left")
        return said

    def codecs(self):
        page = self.open("video.html", "video")
        said = self.line.until(lambda: next((one for one in self.line.told if one["page"] == "video" and "formats" in one), None), 30)
        self.shot("video")
        self.ask("close", id=page)
        if not said:
            raise Fault("the page did not tell")
        formats = {one["name"]: one["played"] if one["played"] == "yes" else f"{one['played']}; says {one['says']}" for one in said["formats"]}
        return {**formats, "hardware decoder for H.264": said["hardware"]}

    def end(self):
        (self.out / "report.json").write_text(json.dumps(self.results, indent=2), encoding="utf-8")
        for one in reversed(self.tree()):
            try:
                one.kill()
            except psutil.Error:
                pass


def main():
    words = argparse.ArgumentParser()
    words.add_argument("--out", required=True)
    words.add_argument("--size", type=float)
    words.add_argument("--also", action="append", default=[])
    words.add_argument("command", nargs=argparse.REMAINDER)
    options = words.parse_args()
    if options.command[:1] == ["--"]:
        options.command = options.command[1:]
    check = Check(options)
    try:
        check.run()
    finally:
        check.end()


if __name__ == "__main__":
    sys.exit(main())
