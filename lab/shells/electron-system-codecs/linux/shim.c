// A libffmpeg.so for Electron on Linux. It stands before Electron's own build of FFmpeg that
// has no decoder of H.264 or AAC (libffmpeg_real.so) and gives Chromium two that hand the
// data to the FFmpeg of the system. Nothing here decodes, and without a system FFmpeg all
// stays as Electron's library alone has it.
//
// Compiled with the headers of Electron's FFmpeg. Of the system's, which may be of another
// version, it touches only what is the same from version 4 to 8: the beginnings of AVFrame,
// AVPacket and AVCodecParameters, and options by their names.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <string.h>

#include "libavcodec/avcodec.h"
#include "libavcodec/codec_internal.h"
#include "libavutil/pixdesc.h"

#define EXPORT __attribute__((visibility("default")))

#define SYSTEM(F)                                                                                  \
  F(const AVCodec *, avcodec_find_decoder, (enum AVCodecID))                                       \
  F(AVCodecContext *, avcodec_alloc_context3, (const AVCodec *))                                   \
  F(void, avcodec_free_context, (AVCodecContext **))                                               \
  F(AVCodecParameters *, avcodec_parameters_alloc, (void))                                         \
  F(void, avcodec_parameters_free, (AVCodecParameters **))                                         \
  F(int, avcodec_parameters_to_context, (AVCodecContext *, const AVCodecParameters *))             \
  F(int, avcodec_open2, (AVCodecContext *, const AVCodec *, AVDictionary **))                      \
  F(int, avcodec_send_packet, (AVCodecContext *, const AVPacket *))                                \
  F(int, avcodec_receive_frame, (AVCodecContext *, AVFrame *))                                     \
  F(void, avcodec_flush_buffers, (AVCodecContext *))                                               \
  F(AVPacket *, av_packet_alloc, (void))                                                           \
  F(void, av_packet_free, (AVPacket **))                                                           \
  F(AVFrame *, av_frame_alloc, (void))                                                             \
  F(void, av_frame_free, (AVFrame **))                                                             \
  F(void, av_frame_unref, (AVFrame *))                                                             \
  F(void *, av_mallocz, (size_t))                                                                  \
  F(int, av_opt_get_int, (void *, const char *, int, int64_t *))                                   \
  F(int, av_opt_set_int, (void *, const char *, int64_t, int))

static struct {
#define FIELD(type, name, arguments) type(*name) arguments;
  SYSTEM(FIELD)
} sys;
static int have_system;

typedef struct {
  AVCodecContext *context;
  AVPacket *packet;
  AVFrame *frame;
  int ended;
} Decoder;

// In the zygote and in renderers, before the sandbox closes. RTLD_DEEPBIND: the system's
// libraries must find their own functions, not those of the same names in Electron's.
__attribute__((constructor)) static void load(int count, char **arguments) {
  static const char *const names[] = {"libavcodec.so.62", "libavcodec.so.61", "libavcodec.so.60",
                                      "libavcodec.so.59", "libavcodec.so.58"};
  int wanted = 0;
  for (int i = 1; i < count; i++)
    wanted |= !strcmp(arguments[i], "--type=zygote") || !strcmp(arguments[i], "--type=renderer");
  void *library = NULL;
  for (size_t i = 0; wanted && !library && i < sizeof names / sizeof *names; i++)
    library = dlopen(names[i], RTLD_NOW | RTLD_LOCAL | RTLD_DEEPBIND);
  if (!library)
    return;
  have_system = 1;
#define FIND(type, name, arguments) have_system &= !!(sys.name = (void *)dlsym(library, #name));
  SYSTEM(FIND)
}

static int close_decoder(AVCodecContext *avctx) {
  Decoder *d = avctx->priv_data;
  sys.avcodec_free_context(&d->context);
  sys.av_packet_free(&d->packet);
  sys.av_frame_free(&d->frame);
  return 0;
}

static int open_decoder(AVCodecContext *avctx) {
  Decoder *d = avctx->priv_data;
  const AVCodec *codec = sys.avcodec_find_decoder(avctx->codec_id);
  AVCodecParameters *parameters = sys.avcodec_parameters_alloc();
  int result = AVERROR(ENOMEM);
  d->packet = sys.av_packet_alloc();
  d->frame = sys.av_frame_alloc();
  d->context = codec ? sys.avcodec_alloc_context3(codec) : NULL;
  if (d->packet && d->frame && d->context && parameters) {
    parameters->codec_type = avctx->codec_type;
    parameters->codec_id = avctx->codec_id;
    if (avctx->extradata_size > 0 &&
        (parameters->extradata = sys.av_mallocz(avctx->extradata_size + 64))) {
      memcpy(parameters->extradata, avctx->extradata, avctx->extradata_size);
      parameters->extradata_size = avctx->extradata_size;
    }
    result = sys.avcodec_parameters_to_context(d->context, parameters);
    if (avctx->codec_type == AVMEDIA_TYPE_VIDEO) {
      sys.av_opt_set_int(d->context, "threads", avctx->thread_count, 0);
      sys.av_opt_set_int(d->context, "thread_type", FF_THREAD_SLICE, 0);
    } else {
      avctx->sample_fmt = AV_SAMPLE_FMT_FLTP;
    }
    if (result >= 0)
      result = sys.avcodec_open2(d->context, codec, NULL);
  }
  if (parameters)
    sys.avcodec_parameters_free(&parameters);
  if (result < 0)
    close_decoder(avctx);
  return result;
}

static int sound(AVCodecContext *avctx, const AVFrame *from, AVFrame *to) {
  static const uint64_t masks[] = {0,
                                   AV_CH_LAYOUT_MONO,
                                   AV_CH_LAYOUT_STEREO,
                                   AV_CH_LAYOUT_SURROUND,
                                   AV_CH_LAYOUT_4POINT0,
                                   AV_CH_LAYOUT_5POINT0_BACK,
                                   AV_CH_LAYOUT_5POINT1_BACK,
                                   AV_CH_LAYOUT_6POINT1,
                                   AV_CH_LAYOUT_7POINT1};
  int64_t rate = 0;
  int channels = 0;
  if (from->format != AV_SAMPLE_FMT_FLTP)
    return AVERROR_PATCHWELCOME;
  while (channels < AV_NUM_DATA_POINTERS && from->data[channels])
    channels++;
  Decoder *d = avctx->priv_data;
  if (sys.av_opt_get_int(d->context, "ar", 0, &rate) >= 0 && rate > 0)
    avctx->sample_rate = rate;
  if (channels != avctx->ch_layout.nb_channels)
    avctx->ch_layout = (AVChannelLayout){
        .order = AV_CHANNEL_ORDER_NATIVE, .nb_channels = channels, .u.mask = masks[channels]};
  to->format = AV_SAMPLE_FMT_FLTP;
  to->nb_samples = from->nb_samples;
  to->sample_rate = avctx->sample_rate;
  to->ch_layout = avctx->ch_layout;
  int result = avctx->get_buffer2(avctx, to, 0);
  if (result < 0)
    return result;
  for (int i = 0; i < channels; i++)
    memcpy(to->extended_data[i], from->data[i], from->nb_samples * sizeof(float));
  return 0;
}

static int picture(AVCodecContext *avctx, const AVFrame *from, AVFrame *to) {
  int half_width, half_height;
  switch (from->format) {
    case AV_PIX_FMT_YUV420P:
    case AV_PIX_FMT_YUVJ420P: half_width = half_height = 1; break;
    case AV_PIX_FMT_YUV422P: half_width = 1, half_height = 0; break;
    case AV_PIX_FMT_YUV444P: half_width = half_height = 0; break;
    default: return AVERROR_PATCHWELCOME;
  }
  avctx->pix_fmt = to->format = from->format;
  avctx->width = avctx->coded_width = to->width = from->width;
  avctx->height = avctx->coded_height = to->height = from->height;
  int result = avctx->get_buffer2(avctx, to, 0);
  if (result < 0)
    return result;
  for (int plane = 0; plane < 3; plane++) {
    int width = plane ? (from->width + half_width) >> half_width : from->width;
    int height = plane ? (from->height + half_height) >> half_height : from->height;
    for (int row = 0; row < height; row++)
      memcpy(to->data[plane] + (ptrdiff_t)row * to->linesize[plane],
             from->data[plane] + (ptrdiff_t)row * from->linesize[plane], width);
  }
  return 0;
}

static int decode(AVCodecContext *avctx, AVFrame *frame, int *got, AVPacket *packet) {
  Decoder *d = avctx->priv_data;
  int result = 0;
  if (packet->size > 0) {
    d->packet->data = packet->data;
    d->packet->size = packet->size;
    d->packet->pts = packet->pts;
    d->packet->dts = packet->dts;
    d->packet->flags = packet->flags;
    result = sys.avcodec_send_packet(d->context, d->packet);
    d->packet->data = NULL;
    d->packet->size = 0;
  } else if (!d->ended) {
    d->ended = 1;
    result = sys.avcodec_send_packet(d->context, NULL);
  }
  if (result < 0 && result != AVERROR(EAGAIN))
    return result;
  result = sys.avcodec_receive_frame(d->context, d->frame);
  if (result == AVERROR(EAGAIN) || result == AVERROR_EOF)
    return packet->size;
  if (result < 0)
    return result;
  frame->pts = d->frame->pts;
  result = avctx->codec_type == AVMEDIA_TYPE_VIDEO ? picture(avctx, d->frame, frame)
                                                   : sound(avctx, d->frame, frame);
  sys.av_frame_unref(d->frame);
  if (result < 0)
    return result;
  *got = 1;
  return packet->size;
}

static void flush(AVCodecContext *avctx) {
  Decoder *d = avctx->priv_data;
  d->ended = 0;
  sys.avcodec_flush_buffers(d->context);
}

#define DECODER(codec, media, more)                                                                \
  {                                                                                                \
    .p = {.name = codec, .long_name = codec " by the system", .type = media, .capabilities = more}, \
    .priv_data_size = sizeof(Decoder), .init = open_decoder, .close = close_decoder,               \
    .flush = flush, .cb_type = FF_CODEC_CB_TYPE_DECODE, .cb.decode = decode,                       \
  }

EXPORT const AVCodec *avcodec_find_decoder(enum AVCodecID id) {
  static FFCodec aac = DECODER("aac", AVMEDIA_TYPE_AUDIO, AV_CODEC_CAP_DR1);
  static FFCodec h264 =
      DECODER("h264", AVMEDIA_TYPE_VIDEO, AV_CODEC_CAP_DR1 | AV_CODEC_CAP_DELAY);
  static const AVCodec *(*real)(enum AVCodecID);
  if (!real)
    real = dlsym(RTLD_NEXT, "avcodec_find_decoder");
  const AVCodec *found = real(id);
  if (found || !have_system || (id != AV_CODEC_ID_AAC && id != AV_CODEC_ID_H264) ||
      !sys.avcodec_find_decoder(id))
    return found;
  FFCodec *ours = id == AV_CODEC_ID_AAC ? &aac : &h264;
  ours->p.id = id;
  return &ours->p;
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
