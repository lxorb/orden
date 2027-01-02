#!/usr/bin/env python3
"""system-decoders.py <chromium/src>: H.264 and AAC through the decoders of the system.

On Linux and Windows FFmpeg gets two decoders that decode nothing themselves (systemdec_*.c):
they call the FFmpeg of the system, or Media Foundation. Chromium then plays both as it does
with FFmpeg's own decoders, in the process of the page. The sandbox of a page on macOS keeps
AudioToolbox out, so there both are decoded in the GPU process, where Chromium asks VideoToolbox
for H.264 anyway and AudioToolbox for the newest kind of AAC.
Run it before CEF's tools/gclient_hook.py, which runs gn.
"""
import pathlib
import shutil
import sys

DECODERS = pathlib.Path(__file__).parents[2] / "electron-system-codecs/decoders"

EDITS = {
    "media/BUILD.gn": [(
        'if (proprietary_codecs && media_use_ffmpeg) {\n  assert(\n      ffmpeg_branding != "Chromium",\n'
        '      "proprietary codecs and ffmpeg_branding set to Chromium are incompatible")\n}\n',
        "",
    )],
    # Where the system has no decoder, FFmpeg does not say what the decoded samples are.
    "media/ffmpeg/ffmpeg_common.cc": [(
        "    default:\n      break;\n  }\n\n  base::TimeDelta seek_preroll;\n",
        "#if BUILDFLAG(USE_PROPRIETARY_CODECS)\n    case AudioCodec::kAAC:\n"
        "      sample_format = kSampleFormatF32;\n      break;\n#endif\n\n"
        "    default:\n      break;\n  }\n\n  base::TimeDelta seek_preroll;\n",
    )],
    # Windows hands the sound of a packet over with the next packet. What is cut off a frame,
    # and its time, are those of the packet it was made from.
    "media/filters/ffmpeg_audio_decoder.h": [
        (
            "#include <type_traits>\n\n",
            '#include <type_traits>\n#include <utility>\n\n#include "base/containers/circular_deque.h"\n',
        ),
        (
            '#include "media/base/audio_decoder.h"\n',
            '#include "media/base/audio_decoder.h"\n'
            '#include "media/base/audio_discard_helper.h"\n',
        ),
        (
            "  std::unique_ptr<AudioDiscardHelper> discard_helper_;\n",
            "  std::unique_ptr<AudioDiscardHelper> discard_helper_;\n\n"
            "  // The packets from the one whose frame came last, by FFmpeg's timestamps.\n"
            "  base::circular_deque<std::pair<int64_t, AudioDiscardHelper::TimeInfo>>\n"
            "      packets_;\n",
        ),
    ],
    "media/filters/ffmpeg_audio_decoder.cc": [
        (
            "  avcodec_flush_buffers(codec_context_.get());\n",
            "  avcodec_flush_buffers(codec_context_.get());\n  packets_.clear();\n",
        ),
        (
            "        ConvertToTimeBase(codec_context_->time_base, buffer.timestamp());\n",
            "        ConvertToTimeBase(codec_context_->time_base, buffer.timestamp());\n"
            "    packets_.emplace_back(packet->pts,\n"
            "                          AudioDiscardHelper::TimeInfo::FromBuffer(buffer));\n",
        ),
        (
            "  // Get the AudioBuffer that the data was decoded into. Adjust the number\n",
            "  while (packets_.size() > 1 && packets_.front().first != frame->pts) {\n"
            "    packets_.pop_front();\n"
            "  }\n"
            "  if (packets_.empty()) {\n"
            "    return true;\n"
            "  }\n\n"
            "  // Get the AudioBuffer that the data was decoded into. Adjust the number\n",
        ),
        (
            "auto time_info = AudioDiscardHelper::TimeInfo::FromBuffer(buffer);\n",
            "auto time_info = packets_.front().second;\n",
        ),
        (
            "void FFmpegAudioDecoder::ReleaseFFmpegResources() {\n",
            "void FFmpegAudioDecoder::ReleaseFFmpegResources() {\n  packets_.clear();\n",
        ),
    ],
    # Chromium carries FFmpeg's decoder for the other kinds of AAC.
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
    # the decoders themselves say whether the system has them, and on macOS the GPU process.
    "media/base/supported_types.cc": [
        (
            '#include "ui/gfx/hdr_metadata.h"\n',
            '#include "ui/gfx/hdr_metadata.h"\n\n'
            '#if BUILDFLAG(IS_MAC)\n'
            "static int ff_system_decodes(int) {\n  return 1;\n}\n"
            "#else\n"
            'extern "C" int ff_system_decodes(int codec_id);\n'
            "#endif\n",
        ),
        (
            "bool IsDefaultDecoderSupportedVideoType(const VideoType& type) {\n",
            """static bool SystemDecodesH264(const VideoType& type) {
#if BUILDFLAG(IS_MAC)
  return type.profile == VIDEO_CODEC_PROFILE_UNKNOWN ||
         GetSupplementalDecoderVideoProfileCache()->IsProfileSupported(
             type.profile);
#else
#if BUILDFLAG(IS_WIN)
  if (type.profile > H264PROFILE_HIGH) {
    return false;
  }
#endif
  return ff_system_decodes(/*AV_CODEC_ID_H264*/ 27);
#endif
}

bool IsDefaultDecoderSupportedVideoType(const VideoType& type) {
""",
        ),
        (
            "    case VideoCodec::kH264:\n      return true;\n    case VideoCodec::kVP8:\n",
            "    case VideoCodec::kH264:\n      return SystemDecodesH264(type);\n    case VideoCodec::kVP8:\n",
        ),
        (
            "      return IsDecoderAACSupported(type);\n",
            "      return ff_system_decodes(/*AV_CODEC_ID_AAC*/ 0x15002) &&\n"
            "             IsDecoderAACSupported(type);\n",
        ),
    ],
    # No library can be loaded once the sandbox is closed.
    "content/renderer/renderer_main_platform_delegate_win.cc": [
        (
            "namespace content {\n\nRendererMainPlatformDelegate::RendererMainPlatformDelegate(",
            'extern "C" void ff_system_load();\n\n'
            "namespace content {\n\nRendererMainPlatformDelegate::RendererMainPlatformDelegate(",
        ),
        (
            "    target_services->LowerToken();\n",
            "    ff_system_load();\n\n    target_services->LowerToken();\n",
        ),
    ],
    # macOS always has a decoder of H.264, in software where there is no other, as on some Intel
    # Macs and in a virtual machine. Chromium asks for HEVC in the same way.
    "media/gpu/mac/video_toolbox_video_decoder.cc": [(
        "  return VTIsHardwareDecodeSupported(kCMVideoCodecType_H264);\n",
        "  return true;\n",
    )],
    "media/gpu/mac/video_toolbox_h264_accelerator.cc": [(
        "      /*allow_software_decoding=*/false,\n#endif  // defined(ARCH_CPU_X86_FAMILY)\n",
        "      /*allow_software_decoding=*/true,\n#endif  // defined(ARCH_CPU_X86_FAMILY)\n",
    )],
    "third_party/ffmpeg/libavcodec/allcodecs.c": [(
        "extern const FFCodec ff_h264_decoder;\n",
        "extern const FFCodec ff_h264_decoder;\nextern const FFCodec ff_h264_system_decoder;\n"
        "extern const FFCodec ff_aac_system_decoder;\n",
    )],
    "third_party/ffmpeg/ffmpeg_generated.gni": [(
        "use_linux_config = is_linux || is_chromeos || is_fuchsia\n",
        "use_linux_config = is_linux || is_chromeos || is_fuchsia\n\n"
        'if (is_win) {\n  ffmpeg_c_sources += [ "libavcodec/systemdec_win.c" ]\n'
        '} else if (!is_mac) {\n  ffmpeg_c_sources += [ "libavcodec/systemdec_linux.c" ]\n}\n',
    )],
}

END = "    NULL };"
AAC, H264 = "    &ff_aac_system_decoder,\n", "    &ff_h264_system_decoder,\n"
for system in ("linux", "win"):
    for cpu in ("x64", "arm64"):
        EDITS[f"third_party/ffmpeg/chromium/config/Chromium/{system}/{cpu}/libavcodec/codec_list.c"] = [(END, AAC + H264 + END)]

source = pathlib.Path(sys.argv[1])
for name, edits in EDITS.items():
    text = (source / name).read_text()
    for old, new in edits:
        if text.count(old) != 1:
            sys.exit(f"{name}: not the expected text:\n{old}")
        text = text.replace(old, new)
    (source / name).write_text(text, newline="\n")
    print("patched", name)
for system in ("linux", "win"):
    shutil.copy(DECODERS / f"systemdec_{system}.c", source / "third_party/ffmpeg/libavcodec")
