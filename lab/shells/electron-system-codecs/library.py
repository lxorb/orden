#!/usr/bin/env python3
"""library.py <src/third_party/ffmpeg> <out>: Chromium's FFmpeg with the decoders of the system, on Windows and macOS.

Builds the library an Electron loads (ffmpeg.dll, libffmpeg.dylib) and probe.c with the same
objects, from the file list and the configuration of Chromium's own build, so that the decoders
can be tried in minutes and not after a build of the engine. Without Opus, which is not
FFmpeg's. Run it in a shell where clang is found, on Windows with the SDK's INCLUDE and LIB.
"""
import concurrent.futures
import os
import pathlib
import platform
import re
import subprocess
import sys

here = pathlib.Path(__file__).resolve().parent
source, out = (pathlib.Path(a).resolve() for a in sys.argv[1:3])
windows = sys.platform == "win32"
cpu = "arm64" if platform.machine().lower() in ("arm64", "aarch64") else "x64"
config = source / "chromium/config/Chromium" / ("win" if windows else "mac") / cpu
out.mkdir(parents=True, exist_ok=True)


def sources():
    """The lists of ffmpeg_generated.gni whose conditions hold."""
    text = (source / "ffmpeg_generated.gni").read_text()
    names = {"is_win": windows, "is_apple": not windows, "is_mac": not windows, "current_cpu": cpu,
             "ffmpeg_branding": "Chromium", "__builtins__": {}}
    for name in set(re.findall(r"\b(?:is|use)_\w+", text)) - set(names):
        names[name] = False
    python = lambda c: re.sub(r"!(?!=)", " not ", c.replace("&&", " and ").replace("||", " or ")).replace("\n", " ")
    found = {"c": [], "gas": [], "asm": []}
    lists = r"ffmpeg_(c|gas|asm)_sources \+= \[(.*?)\]"
    blocks = re.findall(r"^if \((.*?)\) \{\n(.*?)^\}", text, re.S | re.M)
    rest = re.sub(r"^if \(.*?\) \{\n.*?^\}", "", text, flags=re.S | re.M)
    for condition, body in [("True", rest), *blocks]:
        if eval(python(condition), names):
            for kind, files in re.findall(lists, body, re.S):
                found[kind] += re.findall(r'"([^"]+)"', files)
    return found


def patch():
    """What system-decoders.py does to FFmpeg, and no Opus."""
    lists = config / "libavcodec/codec_list.c"
    text = lists.read_text()
    assert "ff_libopus_decoder" in text
    ours = "    &ff_aac_system_decoder,\n" + ("    &ff_h264_system_decoder,\n" if windows else "")
    lists.write_text(text.replace("    &ff_libopus_decoder,\n", ours))
    codecs = source / "libavcodec/allcodecs.c"
    codecs.write_text(codecs.read_text().replace(
        "extern const FFCodec ff_h264_decoder;\n",
        "extern const FFCodec ff_h264_decoder;\nextern const FFCodec ff_h264_system_decoder;\n"
        "extern const FFCodec ff_aac_system_decoder;\n"))
    # In the engine the renderer calls this itself before its sandbox closes. An Electron calls
    # av_log_set_level at that time.
    log = source / "libavutil/log.c"
    text = log.read_text()
    assert text.count("void av_log_set_level(int level)\n{\n") == 1
    log.write_text(text.replace("void av_log_set_level(int level)\n{\n",
                                "void ff_system_load(void);\nvoid av_log_set_level(int level)\n{\n    ff_system_load();\n"))


def run(*command):
    done = subprocess.run([str(c) for c in command], capture_output=True, text=True)
    if done.returncode:
        raise RuntimeError(f"{' '.join(map(str, command))}\n{done.stdout[-6000:]}{done.stderr[-6000:]}")
    return done.stdout


includes = [f"-I{config}", f"-I{source}"]
defines = ["-DHAVE_AV_CONFIG_H", "-D_POSIX_C_SOURCE=200112", "-D_XOPEN_SOURCE=600", "-DPIC",
           "-DFFMPEG_CONFIGURATION=NULL"]
if windows:
    compiler = ["clang-cl", "/nologo", f"--target={'aarch64' if cpu == 'arm64' else 'x86_64'}-pc-windows-msvc", "/O2",
                "/MT", "/w", "-D_ISOC99_SOURCE", "-D_LARGEFILE_SOURCE", "-D_CRT_SECURE_NO_WARNINGS",
                "/FIcompat/msvcrt/snprintf.h", "/FIcompat/msvcrt/strtod.h"]
else:
    compiler = ["clang", "-O2", "-fPIC", "-w", "-D_DARWIN_C_SOURCE", "-mmacosx-version-min=12.0"]
own = here / "decoders" / ("systemdec_win.c" if windows else "systemdec_mac.c")


def compile_one(file):
    file = pathlib.Path(file)
    object_ = out / (re.sub(r"[^\w]", "_", str(file.relative_to(source) if file.is_absolute() and file.is_relative_to(source) else file.name if file.is_absolute() else file)) + ".obj")
    path = file if file.is_absolute() else source / file
    if file.suffix == ".asm":
        flags = ["-f", "win64"] if windows else ["-f", "macho64", "-DPREFIX"]
        run("nasm", *flags, "-DPIC", "-DARCH_X86_64", f"-I{config}/", f"-I{source}/libavcodec/x86/", f"-I{source}/libavutil/x86/",
            f"-I{source}/", f"-P{config}/config.asm", "-o", object_, path)
    elif windows and file.suffix == ".S":
        run("clang", f"--target={'aarch64' if cpu == 'arm64' else 'x86_64'}-pc-windows-msvc", *defines, *includes, "-c", "-o", object_, path)
    else:
        mine = ["/W3" if windows else "-Wall", "-Wno-deprecated-declarations"] if path == own or path.parent == here else []
        output = run(*compiler, *mine, *defines, *includes, *(["/c", f"/Fo{object_}"] if windows else ["-c", "-o", object_]), path)
        if mine and output.strip():
            print(output)
    return object_


os.chdir(source)
patch()
found = sources()
files = [f for kind in ("c", "gas", "asm") for f in found[kind] if "libopus" not in f] + [own]
print(f"{len(files)} files for {sys.platform} {cpu}")
with concurrent.futures.ThreadPoolExecutor(os.cpu_count()) as pool:
    jobs = [pool.submit(compile_one, f) for f in files]
failed = [str(j.exception()) for j in jobs if j.exception()]
if failed:
    sys.exit("\n".join(failed[:12]) + f"\n{len(failed)} files failed")
objects = [j.result() for j in jobs]
probe = compile_one(here / "probe.c")
if windows:
    (out / "objects.rsp").write_text("\n".join(f'"{o}"' for o in objects))
    (out / "probe.rsp").write_text(f'"{probe}"\n')
    libraries = ["bcrypt.lib", "user32.lib", "ole32.lib", "advapi32.lib"]
    machine = f"/machine:{cpu}"
    exports = pathlib.Path(sys.argv[3]).read_text().split() if len(sys.argv) > 3 else []
    if exports:
        (out / "ffmpeg.def").write_text("LIBRARY ffmpeg.dll\nEXPORTS\n" + "\n".join(f"  {e}" for e in exports) + "\n")
        run("lld-link", "/nologo", "/dll", machine, f"/out:{out}/ffmpeg.dll", f"/def:{out}/ffmpeg.def", f"@{out}/objects.rsp", *libraries)
    run("lld-link", "/nologo", machine, f"/out:{out}/probe.exe", f"@{out}/probe.rsp", f"@{out}/objects.rsp", *libraries)
else:
    frameworks = ["-framework", "AudioToolbox", "-framework", "CoreFoundation", "-lz"]
    minimum = ["-mmacosx-version-min=12.0"]
    run("clang", "-dynamiclib", *minimum, "-install_name", "@rpath/libffmpeg.dylib", "-o", out / "libffmpeg.dylib", *objects, *frameworks)
    run("clang", *minimum, "-o", out / "probe", probe, *objects, *frameworks)
print("built", sorted(p.name for p in out.iterdir() if p.suffix != ".obj"))
