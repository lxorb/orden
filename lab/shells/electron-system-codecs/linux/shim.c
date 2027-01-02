// A libffmpeg.so for Electron on Linux. It stands before Electron's own build of FFmpeg that
// has no decoder of H.264 or AAC (libffmpeg_real.so) and gives Chromium those of systemdec_linux.c.
// Without a system FFmpeg all stays as Electron's library alone has it.
//
// Compiled with the headers of Electron's FFmpeg. See memory.c for the libraries it loads.
#define SYSTEM_LIBRARY "libsystemcodec.so."
#define SYSTEM_FLAGS RTLD_DEEPBIND
#include "../decoders/systemdec_linux.c"

#define EXPORT __attribute__((visibility("default")))

EXPORT CALLS_SYSTEM const AVCodec *avcodec_find_decoder(enum AVCodecID id) {
  static const AVCodec *(*real)(enum AVCodecID);
  if (!real)
    real = dlsym(RTLD_NEXT, "avcodec_find_decoder");
  const AVCodec *found = real(id);
  if (found || !have_system || (id != AV_CODEC_ID_AAC && id != AV_CODEC_ID_H264) ||
      !sys.avcodec_find_decoder(id))
    return found;
  return id == AV_CODEC_ID_AAC ? &ff_aac_system_decoder.p : &ff_h264_system_decoder.p;
}

// Without a decoder of AAC, FFmpeg does not say what the samples of a track will be, and
// Chromium drops the track.
EXPORT int avcodec_parameters_to_context(AVCodecContext *avctx, const AVCodecParameters *from) {
  static int (*real)(AVCodecContext *, const AVCodecParameters *);
  if (!real)
    real = dlsym(RTLD_NEXT, "avcodec_parameters_to_context");
  int result = real(avctx, from);
  if (result >= 0 && have_system && avctx->codec_id == AV_CODEC_ID_AAC &&
      avctx->sample_fmt == AV_SAMPLE_FMT_NONE)
    avctx->sample_fmt = AV_SAMPLE_FMT_FLTP;
  return result;
}
