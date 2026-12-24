import os, sys, tty, time
place, key = sys.argv[1], sys.argv[2]
at = os.path.join(place, f"{key}.{os.getpid()}")
heard = open(at + ".in", "wb", 0)
said = open(at + ".out", "wb", 0)
tty.setraw(0)
def say(data):
    said.write(data)
    while data:
        data = data[os.write(1, data):]
say(b"ready\n")
held = b""
count = 0
while True:
    data = os.read(0, 65536)
    if not data:
        break
    heard.write(data)
    held += data
    *lines, held = held.split(b"\n")
    for line in lines:
        kind, rest = line[:1], line[1:]
        if kind == b"f":
            left = int(rest)
            while left > 0:
                part = b"".join(b"%09d\n" % one for one in range(count, count + 6000))[:left // 10 * 10 + 10]
                count += len(part) // 10
                left -= len(part)
                say(part)
        elif kind == b"x":
            say(b"bye\n")
            os._exit(int(rest))
        elif kind == b"z":
            time.sleep(int(rest) / 1000)
        elif kind == b"h":
            time.sleep(3600)
        elif kind == b"p":
            say(b"pasted %d\n" % len(rest))
        else:
            say(line + b"\n")
