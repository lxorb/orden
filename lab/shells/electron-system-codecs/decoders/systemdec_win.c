// Decoders of H.264 and AAC for Chromium's FFmpeg on Windows that hand the data to the two
// decoders Windows has in software (Media Foundation transforms). Nothing here decodes, and
// where Windows lacks them, as its N editions do, opening fails.
//
// A transform is used in one order only: everything it has is taken out before it is given the
// next packet. So it never refuses a packet and nothing waits here.
#define COBJMACROS
#include "config.h"

#include <windows.h>
#include <initguid.h>
#include <mfapi.h>
#include <mferror.h>
#include <mftransform.h>

#include "libavcodec/avcodec.h"
#include "libavcodec/codec_internal.h"
#include "libavcodec/decode.h"
#include "libavcodec/internal.h"
#include "libavutil/imgutils.h"
#include "libavutil/intreadwrite.h"
#include "libavutil/mem.h"
#include "libavutil/thread.h"

#pragma comment(lib, "mfuuid.lib")

DEFINE_GUID(h264_class, 0x62ce7e72, 0x4c71, 0x4d20, 0xb1, 0x5d, 0x45, 0x28, 0x31, 0xa8, 0x7d, 0x9d);
DEFINE_GUID(aac_class, 0x32d186a7, 0x218f, 0x4c75, 0x88, 0x76, 0xdd, 0x77, 0x27, 0x3a, 0x89, 0x99);
DEFINE_GUID(worker_threads, 0x9561c3e8, 0xea9e, 0x4435, 0x9b, 0x1e, 0xa9, 0x3e, 0x69, 0x18, 0x94, 0xd8);

static struct {
  HRESULT(WINAPI *MFStartup)(ULONG, DWORD);
  HRESULT(WINAPI *MFCreateMediaType)(IMFMediaType **);
  HRESULT(WINAPI *MFCreateSample)(IMFSample **);
  HRESULT(WINAPI *MFCreateMemoryBuffer)(DWORD, IMFMediaBuffer **);
  IClassFactory *h264, *aac;
} mf;

typedef struct {
  IMFTransform *transform;
  MFT_OUTPUT_STREAM_INFO output;
  int empty;   // it has nothing to give until it is given something
  int drained; // the stream has ended
  // H.264
  uint8_t *parameters; // the SPS and PPS of the extradata, each after a start code
  int parameters_size;
  int parameters_due;
  int length_size; // of the lengths before the units, 0 where there are start codes
  int stride, coded_height;
  MFVideoArea shown;
} Decoder;

static HMODULE from_windows(const wchar_t *name) {
  return LoadLibraryExW(name, NULL, LOAD_LIBRARY_SEARCH_SYSTEM32);
}

// Without CoCreateInstance, which asks the registry, and that is closed in a sandbox.
static IClassFactory *factory_of(const wchar_t *name, const GUID *class) {
  HMODULE module = from_windows(name);
  LPFNGETCLASSOBJECT get = module ? (LPFNGETCLASSOBJECT)GetProcAddress(module, "DllGetClassObject") : NULL;
  IClassFactory *factory = NULL;
  return get && SUCCEEDED(get(class, &IID_IClassFactory, (void **)&factory)) ? factory : NULL;
}

static void load(void) {
  HMODULE platform = from_windows(L"mfplat.dll");
  if (!platform)
    return;
#define FIND(name) (mf.name = (void *)GetProcAddress(platform, #name))
  if (FIND(MFStartup) && FIND(MFCreateMediaType) && FIND(MFCreateSample) &&
      FIND(MFCreateMemoryBuffer) && SUCCEEDED(mf.MFStartup(MF_VERSION, MFSTARTUP_LITE))) {
    mf.h264 = factory_of(L"msmpeg2vdec.dll", &h264_class);
    mf.aac = factory_of(L"msauddecmft.dll", &aac_class);
  }
}

// Renderers call this before their sandbox closes, as no library can be loaded after that.
void ff_system_load(void);
void ff_system_load(void) {
  static AVOnce once = AV_ONCE_INIT;
  ff_thread_once(&once, load);
}

// Chromium calls this with the numbers.
_Static_assert(AV_CODEC_ID_H264 == 27 && AV_CODEC_ID_AAC == 0x15002, "other numbers");
int ff_system_decodes(enum AVCodecID id);
int ff_system_decodes(enum AVCodecID id) {
  ff_system_load();
  return id == AV_CODEC_ID_H264 ? !!mf.h264 : id == AV_CODEC_ID_AAC && mf.aac;
}

static int close_decoder(AVCodecContext *avctx) {
  Decoder *d = avctx->priv_data;
  if (d->transform)
    IMFTransform_Release(d->transform);
  av_freep(&d->parameters);
  return 0;
}

static UINT32 number(IMFMediaType *type, const GUID *key, UINT32 otherwise) {
  UINT32 value;
  return SUCCEEDED(IMFMediaType_GetUINT32(type, key, &value)) ? value : otherwise;
}

static void picture_format(AVCodecContext *avctx, IMFMediaType *type) {
  static const uint8_t primaries[] = {
      [MFVideoPrimaries_BT709] = AVCOL_PRI_BT709,         [MFVideoPrimaries_BT470_2_SysM] = AVCOL_PRI_BT470M,
      [MFVideoPrimaries_BT470_2_SysBG] = AVCOL_PRI_BT470BG, [MFVideoPrimaries_SMPTE170M] = AVCOL_PRI_SMPTE170M,
      [MFVideoPrimaries_SMPTE240M] = AVCOL_PRI_SMPTE240M, [MFVideoPrimaries_BT2020] = AVCOL_PRI_BT2020};
  static const uint8_t transfers[] = {
      [MFVideoTransFunc_10] = AVCOL_TRC_LINEAR,     [MFVideoTransFunc_22] = AVCOL_TRC_GAMMA22,
      [MFVideoTransFunc_709] = AVCOL_TRC_BT709,     [MFVideoTransFunc_240M] = AVCOL_TRC_SMPTE240M,
      [MFVideoTransFunc_sRGB] = AVCOL_TRC_IEC61966_2_1, [MFVideoTransFunc_28] = AVCOL_TRC_GAMMA28};
  static const uint8_t matrices[] = {
      [MFVideoTransferMatrix_BT709] = AVCOL_SPC_BT709, [MFVideoTransferMatrix_BT601] = AVCOL_SPC_SMPTE170M,
      [MFVideoTransferMatrix_SMPTE240M] = AVCOL_SPC_SMPTE240M, [MFVideoTransferMatrix_BT2020_10] = AVCOL_SPC_BT2020_NCL};
#define NAMED(table, key, unknown)                                                                 \
  ((value = number(type, &key, 0)) < FF_ARRAY_ELEMS(table) && table[value] ? table[value] : unknown)
  Decoder *d = avctx->priv_data;
  UINT64 size = 0, pixel = 0;
  UINT32 value, got = 0;
  IMFMediaType_GetUINT64(type, &MF_MT_FRAME_SIZE, &size);
  d->coded_height = (UINT32)size;
  d->stride = FFMAX((int)number(type, &MF_MT_DEFAULT_STRIDE, 0), (int)(size >> 32));
  if (FAILED(IMFMediaType_GetBlob(type, &MF_MT_MINIMUM_DISPLAY_APERTURE, (UINT8 *)&d->shown,
                                  sizeof d->shown, &got)) || got != sizeof d->shown)
    d->shown = (MFVideoArea){.Area = {size >> 32, (UINT32)size}};
  avctx->pix_fmt = AV_PIX_FMT_YUV420P;
  avctx->color_primaries = NAMED(primaries, MF_MT_VIDEO_PRIMARIES, AVCOL_PRI_UNSPECIFIED);
  avctx->color_trc = NAMED(transfers, MF_MT_TRANSFER_FUNCTION, AVCOL_TRC_UNSPECIFIED);
  avctx->colorspace = NAMED(matrices, MF_MT_YUV_MATRIX, AVCOL_SPC_UNSPECIFIED);
  value = number(type, &MF_MT_VIDEO_NOMINAL_RANGE, 0);
  avctx->color_range = value == MFNominalRange_0_255    ? AVCOL_RANGE_JPEG
                       : value == MFNominalRange_16_235 ? AVCOL_RANGE_MPEG
                                                        : AVCOL_RANGE_UNSPECIFIED;
  if (SUCCEEDED(IMFMediaType_GetUINT64(type, &MF_MT_PIXEL_ASPECT_RATIO, &pixel)) && (UINT32)pixel)
    avctx->sample_aspect_ratio = (AVRational){pixel >> 32, (UINT32)pixel};
}

static void sound_format(AVCodecContext *avctx, IMFMediaType *type) {
  int channels = number(type, &MF_MT_AUDIO_NUM_CHANNELS, 0);
  uint64_t mask = number(type, &MF_MT_AUDIO_CHANNEL_MASK, 0);
  avctx->sample_fmt = AV_SAMPLE_FMT_FLT;
  avctx->sample_rate = number(type, &MF_MT_AUDIO_SAMPLES_PER_SECOND, 0);
  av_channel_layout_uninit(&avctx->ch_layout);
  if (av_popcount64(mask) != channels || av_channel_layout_from_mask(&avctx->ch_layout, mask) < 0)
    av_channel_layout_default(&avctx->ch_layout, channels);
}

// Of what the transform offers: I420 for pictures; for sound, floats in all the channels there
// are, as it offers a mix to stereo too.
static HRESULT choose_output(AVCodecContext *avctx) {
  Decoder *d = avctx->priv_data;
  IMFMediaType *type, *best = NULL;
  int video = avctx->codec_type == AVMEDIA_TYPE_VIDEO;
  for (DWORD i = 0; SUCCEEDED(IMFTransform_GetOutputAvailableType(d->transform, 0, i, &type)); i++) {
    GUID format = {0};
    IMFMediaType_GetGUID(type, &MF_MT_SUBTYPE, &format);
    if (video ? !best && (IsEqualGUID(&format, &MFVideoFormat_I420) || IsEqualGUID(&format, &MFVideoFormat_IYUV))
              : IsEqualGUID(&format, &MFAudioFormat_Float) &&
                    (!best || number(type, &MF_MT_AUDIO_NUM_CHANNELS, 0) > number(best, &MF_MT_AUDIO_NUM_CHANNELS, 0)))
      FFSWAP(IMFMediaType *, best, type);
    if (type)
      IMFMediaType_Release(type);
  }
  if (!best)
    return MF_E_INVALIDMEDIATYPE;
  HRESULT result = IMFTransform_SetOutputType(d->transform, 0, best, 0);
  if (SUCCEEDED(result))
    result = IMFTransform_GetOutputStreamInfo(d->transform, 0, &d->output);
  if (SUCCEEDED(result))
    (video ? picture_format : sound_format)(avctx, best);
  IMFMediaType_Release(best);
  return result;
}

static IMFSample *new_sample(DWORD size, IMFMediaBuffer **buffer) {
  IMFSample *sample = NULL;
  if (FAILED(mf.MFCreateMemoryBuffer(size, buffer)))
    return NULL;
  if (SUCCEEDED(mf.MFCreateSample(&sample)) && FAILED(IMFSample_AddBuffer(sample, *buffer))) {
    IMFSample_Release(sample);
    sample = NULL;
  }
  if (!sample)
    IMFMediaBuffer_Release(*buffer);
  return sample;
}

// Writes the units that have a length before them with a start code instead, and says how long
// that is; -1 if the lengths do not fill the data exactly, which is so for start codes.
static int with_start_codes(uint8_t *to, const uint8_t *from, int size, int length_size) {
  int written = 0;
  while (size > 0) {
    uint32_t length = 0;
    if (size < length_size)
      return -1;
    for (int i = 0; i < length_size; i++)
      length = length << 8 | from[i];
    from += length_size, size -= length_size;
    if (length > size)
      return -1;
    if (to) {
      AV_WB32(to + written, 1);
      memcpy(to + written + 4, from, length);
    }
    written += 4 + length, from += length, size -= length;
  }
  return written;
}

// The extradata is the avcC box of an MP4, or already has start codes.
static int read_parameters(Decoder *d, const uint8_t *data, int size) {
  if (size < 7)
    return 0;
  if (!(d->parameters = av_malloc(2 * size)))
    return AVERROR(ENOMEM);
  if (data[0] != 1) {
    memcpy(d->parameters, data, d->parameters_size = size);
    return 0;
  }
  const uint8_t *end = data + size;
  d->length_size = (data[4] & 3) + 1;
  data += 5;
  for (int kind = 0; kind < 2 && data < end; kind++) {
    for (int count = *data++ & (kind ? 255 : 31); count > 0; count--) {
      if (end - data < 2 || end - data - 2 < AV_RB16(data))
        return AVERROR_INVALIDDATA;
      int one = 2 + AV_RB16(data);
      d->parameters_size += with_start_codes(d->parameters + d->parameters_size, data, one, 2);
      data += one;
    }
  }
  return 0;
}

// What an AudioSpecificConfig says where the container says nothing.
static int channels_of(const uint8_t *config, int size) {
  uint64_t bits = 0;
  for (int i = 0; i < 8; i++)
    bits = bits << 8 | (i < size ? config[i] : 0);
  int rate = bits >> 55 & 15;
  int channels = bits >> (rate == 15 ? 27 : 51) & 15;
  return channels == 7 ? 8 : channels;
}

static int open_decoder(AVCodecContext *avctx) {
  Decoder *d = avctx->priv_data;
  int video = avctx->codec_type == AVMEDIA_TYPE_VIDEO;
  IMFAttributes *attributes;
  IMFMediaType *type = NULL;
  if (!ff_system_decodes(avctx->codec_id))
    return AVERROR_DECODER_NOT_FOUND;
  if (FAILED(IClassFactory_CreateInstance(video ? mf.h264 : mf.aac, NULL, &IID_IMFTransform, (void **)&d->transform)) ||
      FAILED(mf.MFCreateMediaType(&type)))
    return AVERROR_EXTERNAL;
  IMFMediaType_SetGUID(type, &MF_MT_MAJOR_TYPE, video ? &MFMediaType_Video : &MFMediaType_Audio);
  IMFMediaType_SetGUID(type, &MF_MT_SUBTYPE, video ? &MFVideoFormat_H264 : &MFAudioFormat_AAC);
  int result = 0;
  if (video) {
    result = read_parameters(d, avctx->extradata, avctx->extradata_size);
    d->parameters_due = 1;
    if (avctx->width > 0 && avctx->height > 0)
      IMFMediaType_SetUINT64(type, &MF_MT_FRAME_SIZE, (UINT64)avctx->width << 32 | avctx->height);
    if (SUCCEEDED(IMFTransform_GetAttributes(d->transform, &attributes))) {
      IMFAttributes_SetUINT32(attributes, &worker_threads, FFMAX(avctx->thread_count, 1));
      // Without threads for whole frames the caller waits for each picture, as in a call.
      if (!(avctx->thread_type & FF_THREAD_FRAME))
        IMFAttributes_SetUINT32(attributes, &MF_LOW_LATENCY, 1);
      IMFAttributes_Release(attributes);
    }
  } else {
    // What follows the WAVEFORMATEX in a HEAACWAVEINFO, all zero for packets without a header,
    // and the AudioSpecificConfig: that of the stream, or one for AAC-LC.
    static const int rates[] = {96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350};
    uint8_t data[12 + 64] = {0};
    int size = avctx->extradata_size, channels = avctx->ch_layout.nb_channels, rate = 0;
    if (!channels)
      channels = channels_of(avctx->extradata, size);
    if (size > 64)
      result = AVERROR_INVALIDDATA;
    else if (size > 0)
      memcpy(data + 12, avctx->extradata, size);
    else {
      while (rate < FF_ARRAY_ELEMS(rates) - 1 && rates[rate] > avctx->sample_rate)
        rate++;
      AV_WB16(data + 12, 2 << 11 | rate << 7 | (channels == 8 ? 7 : channels) << 3);
      size = 2;
    }
    if (result >= 0) {
      IMFMediaType_SetBlob(type, &MF_MT_USER_DATA, data, 12 + size);
      IMFMediaType_SetUINT32(type, &MF_MT_AUDIO_SAMPLES_PER_SECOND, avctx->sample_rate);
      IMFMediaType_SetUINT32(type, &MF_MT_AUDIO_NUM_CHANNELS, channels);
    }
  }
  if (result >= 0 && (FAILED(IMFTransform_SetInputType(d->transform, 0, type, 0)) || FAILED(choose_output(avctx)) ||
                      FAILED(IMFTransform_ProcessMessage(d->transform, MFT_MESSAGE_NOTIFY_BEGIN_STREAMING, 0)) ||
                      FAILED(IMFTransform_ProcessMessage(d->transform, MFT_MESSAGE_NOTIFY_START_OF_STREAM, 0))))
    result = AVERROR_PATCHWELCOME;
  IMFMediaType_Release(type);
  return result;
}

static int give(AVCodecContext *avctx, const AVPacket *packet) {
  Decoder *d = avctx->priv_data;
  const uint8_t *data = packet->data;
  int size = packet->size, before = 0, converted = -1;
  BYTE *to;
  if (avctx->codec_type == AVMEDIA_TYPE_VIDEO) {
    before = d->parameters_due ? d->parameters_size : 0;
    if (d->length_size)
      converted = with_start_codes(NULL, data, size, d->length_size);
  } else if (size > 7 && (AV_RB16(data) & 0xfff6) == 0xfff0) {
    int header = data[1] & 1 ? 7 : 9; // ADTS
    data += header, size -= header;
  }
  int length = converted < 0 ? size : converted;
  if (length <= 0)
    return AVERROR_INVALIDDATA;
  IMFMediaBuffer *buffer;
  IMFSample *sample = new_sample(before + length, &buffer);
  if (!sample)
    return AVERROR(ENOMEM);
  HRESULT result = IMFMediaBuffer_Lock(buffer, &to, NULL, NULL);
  if (SUCCEEDED(result)) {
    if (before)
      memcpy(to, d->parameters, before);
    if (converted < 0)
      memcpy(to + before, data, size);
    else
      with_start_codes(to + before, data, size, d->length_size);
    IMFMediaBuffer_Unlock(buffer);
    IMFMediaBuffer_SetCurrentLength(buffer, before + length);
    if (packet->pts != AV_NOPTS_VALUE)
      IMFSample_SetSampleTime(sample, packet->pts);
    if (packet->flags & AV_PKT_FLAG_KEY)
      IMFSample_SetUINT32(sample, &MFSampleExtension_CleanPoint, 1);
    result = IMFTransform_ProcessInput(d->transform, 0, sample, 0);
  }
  IMFMediaBuffer_Release(buffer);
  IMFSample_Release(sample);
  if (FAILED(result))
    return AVERROR_INVALIDDATA;
  d->parameters_due = 0;
  return 0;
}

static int picture(AVCodecContext *avctx, AVFrame *frame, const BYTE *data, DWORD size) {
  Decoder *d = avctx->priv_data;
  int x = d->shown.OffsetX.value, y = d->shown.OffsetY.value;
  int width = d->shown.Area.cx, height = d->shown.Area.cy, stride = d->stride, rows = d->coded_height;
  if (x < 0 || y < 0 || width <= 0 || height <= 0 || x + width > stride || y + height > rows || stride % 2 || rows % 2 ||
      size < (uint64_t)stride * rows * 3 / 2)
    return AVERROR_INVALIDDATA;
  int result = ff_set_dimensions(avctx, width, height);
  if (result < 0 || (result = ff_get_buffer(avctx, frame, 0)) < 0)
    return result;
  const uint8_t *u = data + (ptrdiff_t)stride * rows, *v = u + (ptrdiff_t)stride / 2 * (rows / 2);
  const ptrdiff_t at = y / 2 * (ptrdiff_t)(stride / 2) + x / 2;
  const uint8_t *from[4] = {data + y * (ptrdiff_t)stride + x, u + at, v + at};
  const int strides[4] = {stride, stride / 2, stride / 2};
  av_image_copy2(frame->data, frame->linesize, from, strides, AV_PIX_FMT_YUV420P, width, height);
  return 0;
}

static int sound(AVCodecContext *avctx, AVFrame *frame, const BYTE *data, DWORD size) {
  frame->nb_samples = size / (4 * avctx->ch_layout.nb_channels);
  if (!frame->nb_samples)
    return AVERROR_INVALIDDATA;
  int result = ff_get_buffer(avctx, frame, 0);
  if (result >= 0)
    memcpy(frame->data[0], data, 4 * (size_t)frame->nb_samples * avctx->ch_layout.nb_channels);
  return result;
}

// Takes one picture or one stretch of sound out of the transform; EAGAIN if it has none.
static int take(AVCodecContext *avctx, AVFrame *frame) {
  Decoder *d = avctx->priv_data;
  MFT_OUTPUT_DATA_BUFFER output = {0};
  IMFMediaBuffer *buffer = NULL;
  DWORD status, size;
  LONGLONG time;
  BYTE *data;
  // A new sample each time, as the transform keeps those with pictures it still refers to.
  if (!(d->output.dwFlags & (MFT_OUTPUT_STREAM_PROVIDES_SAMPLES | MFT_OUTPUT_STREAM_CAN_PROVIDE_SAMPLES))) {
    if (!(output.pSample = new_sample(d->output.cbSize, &buffer)))
      return AVERROR(ENOMEM);
    IMFMediaBuffer_Release(buffer);
  }
  HRESULT answer = IMFTransform_ProcessOutput(d->transform, 0, 1, &output, &status);
  int result = answer == MF_E_TRANSFORM_NEED_MORE_INPUT ? AVERROR(EAGAIN) : AVERROR_INVALIDDATA;
  if (answer == MF_E_TRANSFORM_STREAM_CHANGE)
    result = SUCCEEDED(choose_output(avctx)) ? AVERROR_INPUT_CHANGED : AVERROR_PATCHWELCOME;
  if (SUCCEEDED(answer) && output.pSample && SUCCEEDED(IMFSample_ConvertToContiguousBuffer(output.pSample, &buffer))) {
    if (SUCCEEDED(IMFMediaBuffer_Lock(buffer, &data, NULL, &size))) {
      result = (avctx->codec_type == AVMEDIA_TYPE_VIDEO ? picture : sound)(avctx, frame, data, size);
      IMFMediaBuffer_Unlock(buffer);
      frame->pts = SUCCEEDED(IMFSample_GetSampleTime(output.pSample, &time)) ? time : AV_NOPTS_VALUE;
    }
    IMFMediaBuffer_Release(buffer);
  }
  if (output.pEvents)
    IMFCollection_Release(output.pEvents);
  if (output.pSample)
    IMFSample_Release(output.pSample);
  return result;
}

// Each turn of the loop gives something back, or finds the transform empty and uses up a packet.
static int receive(AVCodecContext *avctx, AVFrame *frame) {
  Decoder *d = avctx->priv_data;
  for (int changes = 0;;) {
    if (!d->empty) {
      int result = take(avctx, frame);
      if (result == AVERROR_INPUT_CHANGED && !changes++)
        continue;
      if (result >= 0)
        return result;
      d->empty = 1;
      if (result != AVERROR(EAGAIN)) {
        IMFTransform_ProcessMessage(d->transform, MFT_MESSAGE_COMMAND_FLUSH, 0);
        d->parameters_due = 1;
        return AVERROR_INVALIDDATA;
      }
    }
    if (d->drained)
      return AVERROR_EOF;
    AVPacket *packet = avctx->internal->in_pkt;
    int result = ff_decode_get_packet(avctx, packet);
    if (result == AVERROR_EOF) {
      d->drained = 1;
      IMFTransform_ProcessMessage(d->transform, MFT_MESSAGE_NOTIFY_END_OF_STREAM, 0);
      IMFTransform_ProcessMessage(d->transform, MFT_MESSAGE_COMMAND_DRAIN, 0);
    } else if (result < 0) {
      return result;
    } else {
      result = give(avctx, packet);
      av_packet_unref(packet);
      if (result < 0)
        return result;
    }
    d->empty = 0;
  }
}

static void flush(AVCodecContext *avctx) {
  Decoder *d = avctx->priv_data;
  IMFTransform_ProcessMessage(d->transform, MFT_MESSAGE_COMMAND_FLUSH, 0);
  if (d->drained)
    IMFTransform_ProcessMessage(d->transform, MFT_MESSAGE_NOTIFY_START_OF_STREAM, 0);
  d->empty = d->parameters_due = 1;
  d->drained = 0;
}

#define DECODER(codec, codec_id, media)                                                            \
  {                                                                                                \
    .p = {.name = codec, .long_name = codec " by the system", .type = media, .id = codec_id,       \
          .capabilities = AV_CODEC_CAP_DR1 | AV_CODEC_CAP_DELAY | AV_CODEC_CAP_OTHER_THREADS |     \
                          AV_CODEC_CAP_CHANNEL_CONF},                                              \
    .caps_internal = FF_CODEC_CAP_INIT_CLEANUP | FF_CODEC_CAP_AUTO_THREADS,                       \
    .priv_data_size = sizeof(Decoder),                                                             \
    .init = open_decoder, .close = close_decoder, .flush = flush,                                  \
    FF_CODEC_RECEIVE_FRAME_CB(receive),                                                            \
  }

const FFCodec ff_aac_system_decoder = DECODER("aac", AV_CODEC_ID_AAC, AVMEDIA_TYPE_AUDIO);
const FFCodec ff_h264_system_decoder = DECODER("h264", AV_CODEC_ID_H264, AVMEDIA_TYPE_VIDEO);
