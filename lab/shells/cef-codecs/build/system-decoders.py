#!/usr/bin/env python3
"""system-decoders.py <chromium/src>: H.264 and AAC through the decoders of the system.

Chromium can demux both without FFmpeg's decoders for them, and it has a decoder that asks
Windows (Media Foundation) or macOS (AudioToolbox) for AAC; it only keeps that one to xHE-AAC,
as it carries FFmpeg's for the rest. Run it before CEF's tools/gclient_hook.py, which runs gn.
For Linux it adds two decoders to FFmpeg that call the FFmpeg of the system (systemdec.c).
"""
import pathlib
import shutil
import sys

EDITS = {
    "media/BUILD.gn": [(
        'if (proprietary_codecs && media_use_ffmpeg) {\n  assert(\n      ffmpeg_branding != "Chromium",\n'
        '      "proprietary codecs and ffmpeg_branding set to Chromium are incompatible")\n}\n',
        "",
    )],
    # Without a decoder, FFmpeg does not say what the decoded samples are.
    "media/ffmpeg/ffmpeg_common.cc": [(
        "    default:\n      break;\n  }\n\n  base::TimeDelta seek_preroll;\n",
        "#if BUILDFLAG(USE_PROPRIETARY_CODECS)\n    case AudioCodec::kAAC:\n"
        "      sample_format = kSampleFormatF32;\n      break;\n#endif\n\n"
        "    default:\n      break;\n  }\n\n  base::TimeDelta seek_preroll;\n",
    )],
    "media/filters/win/media_foundation_audio_decoder.cc": [(
        "      if (config.profile() == AudioCodecProfile::kXHE_AAC &&\n"
        "          base::win::GetVersion() >= base::win::Version::WIN11_22H2) {\n",
        "      if (config.profile() != AudioCodecProfile::kXHE_AAC ||\n"
        "          base::win::GetVersion() >= base::win::Version::WIN11_22H2) {\n",
    )],
    "media/filters/mac/audio_toolbox_audio_decoder.cc": [
        (
            "  return config.profile() == AudioCodecProfile::kXHE_AAC;\n",
            "  return config.codec() == AudioCodec::kAAC;\n",
        ),
        (
            "      CHECK_EQ(config.profile(), AudioCodecProfile::kXHE_AAC);\n"
            "      input_format.mFormatID = kAudioFormatMPEGD_USAC;\n",
            "      input_format.mFormatID =\n"
            "          config.profile() == AudioCodecProfile::kXHE_AAC\n"
            "              ? kAudioFormatMPEGD_USAC\n"
            "              : kAudioFormatMPEG4AAC;\n",
        ),
        (
            "    // macOS doesn't provide a default target loudness.",
            "  }\n\n  if (config.profile() == AudioCodecProfile::kXHE_AAC) {\n"
            "    // macOS doesn't provide a default target loudness.",
        ),
    ],
    # Pages ask what plays and take another codec, as YouTube does, so the answer must be true:
    # what the GPU process found, or on Linux whether systemdec.c has loaded its library.
    "media/base/supported_types.cc": [
        (
            '#include "ui/gfx/hdr_metadata.h"\n',
            '#include "ui/gfx/hdr_metadata.h"\n\n#if BUILDFLAG(IS_LINUX)\n#include <dlfcn.h>\n#endif\n',
        ),
        (
            "bool IsDefaultDecoderSupportedVideoType(const VideoType& type) {\n",
            """static bool SystemDecodes(const VideoType* type) {
#if BUILDFLAG(IS_LINUX)
  static const bool loaded = [] {
    for (const char* name :
         {"libavcodec.so.63", "libavcodec.so.62", "libavcodec.so.61",
          "libavcodec.so.60", "libavcodec.so.59", "libavcodec.so.58"}) {
      if (dlopen(name, RTLD_LAZY | RTLD_NOLOAD)) {
        return true;
      }
    }
    return false;
  }();
  return loaded;
#else
  return !type || type->profile == VIDEO_CODEC_PROFILE_UNKNOWN ||
         GetSupplementalDecoderVideoProfileCache()->IsProfileSupported(
             type->profile);
#endif
}

bool IsDefaultDecoderSupportedVideoType(const VideoType& type) {
""",
        ),
        (
            "    case VideoCodec::kH264:\n      return true;\n    case VideoCodec::kVP8:\n",
            "    case VideoCodec::kH264:\n      return SystemDecodes(&type);\n    case VideoCodec::kVP8:\n",
        ),
        (
            "      return IsDecoderAACSupported(type);\n",
            "      return SystemDecodes(nullptr) && IsDecoderAACSupported(type);\n",
        ),
    ],
    # The system's own software decoder where the hardware has none, as on Intel Macs.
    # macOS always has a decoder of H.264, in software where there is no other, as in a virtual
    # machine. Chromium asks for HEVC in the same way.
    "media/gpu/mac/video_toolbox_video_decoder.cc": [(
        "  return VTIsHardwareDecodeSupported(kCMVideoCodecType_H264);\n",
        "  return true;\n",
    )],
    "media/gpu/mac/video_toolbox_h264_accelerator.cc": [(
        "      /*allow_software_decoding=*/false,\n#endif  // defined(ARCH_CPU_X86_FAMILY)\n",
        "      /*allow_software_decoding=*/true,\n#endif  // defined(ARCH_CPU_X86_FAMILY)\n",
    )],
}

SYSTEMDEC = pathlib.Path(__file__).parents[2] / "electron-system-codecs/decoders/systemdec.c"
LIST = "    &ff_libopus_decoder,\n"
for cpu in ("x64", "arm64"):
    EDITS[f"third_party/ffmpeg/chromium/config/Chromium/linux/{cpu}/libavcodec/codec_list.c"] = [
        (LIST, "    &ff_aac_system_decoder,\n    &ff_h264_system_decoder,\n" + LIST),
    ]
EDITS["third_party/ffmpeg/libavcodec/allcodecs.c"] = [(
    "extern const FFCodec ff_h264_decoder;\n",
    "extern const FFCodec ff_h264_decoder;\nextern const FFCodec ff_h264_system_decoder;\n"
    "extern const FFCodec ff_aac_system_decoder;\n",
)]
EDITS["third_party/ffmpeg/ffmpeg_generated.gni"] = [(
    '    "libavcodec/flacdec.c",\n', '    "libavcodec/flacdec.c",\n    "libavcodec/systemdec.c",\n',
)]

shutil.copy(SYSTEMDEC, pathlib.Path(sys.argv[1]) / "third_party/ffmpeg/libavcodec/systemdec.c")
for name, edits in EDITS.items():
    file = pathlib.Path(sys.argv[1]) / name
    text = file.read_text()
    for old, new in edits:
        if text.count(old) != 1:
            sys.exit(f"{name}: not the expected text:\n{old}")
        text = text.replace(old, new)
    file.write_text(text, newline="\n")
    print("patched", name)
