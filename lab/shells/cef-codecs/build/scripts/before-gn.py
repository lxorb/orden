"""before-gn.py <chromium/src> <patch.py>: has CEF's gclient_hook.py run the patch after CEF's
own patches and before gn, so that the patch may change BUILD.gn files too."""
import pathlib
import sys

hook = pathlib.Path(sys.argv[1]) / "cef/tools/gclient_hook.py"
line = "configs = GetAllPlatformConfigs(gn_args)\n"
text = hook.read_text()
if text.count(line) != 1:
    sys.exit("gclient_hook.py is not as expected.")
patch = str(pathlib.Path(sys.argv[2]).resolve())
hook.write_text(text.replace(line, f"RunAction(src_dir, [sys.executable, {patch!r}, src_dir])\n" + line), newline="\n")
