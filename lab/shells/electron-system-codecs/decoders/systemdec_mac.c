// A decoder of AAC for Chromium's FFmpeg on macOS that hands the data to AudioToolbox. Nothing
// here decodes. H.264 does not come this way: Chromium itself asks VideoToolbox for it.
#include "config.h"

#include <AudioToolbox/AudioToolbox.h>

#include "libavcodec/avcodec.h"
#include "libavcodec/codec_internal.h"
#include "libavcodec/decode.h"
#include "libavutil/intreadwrite.h"
#include "libavutil/mem.h"

enum { LONGEST = 2048, NOTHING_NOW = 'none' };

typedef struct {
  AudioConverterRef converter;
  AudioStreamPacketDescription description;
  const AVPacket *packet; // what the converter may take, once
  UInt32 length;          // of the sound of one packet
} Decoder;

void ff_system_load(void);
void ff_system_load(void) {}

// Chromium calls this with the numbers.
_Static_assert(AV_CODEC_ID_H264 == 27 && AV_CODEC_ID_AAC == 0x15002, "other numbers");
int ff_system_decodes(enum AVCodecID id);
int ff_system_decodes(enum AVCodecID id) {
  return id == AV_CODEC_ID_AAC || id == AV_CODEC_ID_H264;
}

static int close_decoder(AVCodecContext *avctx) {
  Decoder *d = avctx->priv_data;
  if (d->converter)
    AudioConverterDispose(d->converter);
  return 0;
}

static uint8_t *descriptor(uint8_t *to, int tag, int size) {
  const uint8_t head[] = {tag, 0x80, 0x80, 0x80, size};
  return (uint8_t *)memcpy(to, head, sizeof head) + sizeof head;
}

// The AudioSpecificConfig within the descriptors of an MP4's esds box, as AudioToolbox wants it.
static int cookie_of(uint8_t *cookie, const uint8_t *config, int size) {
  uint8_t *at = descriptor(cookie, 3, 3 + 5 + 13 + 5 + size);
  memset(at, 0, 3);
  at = descriptor(at + 3, 4, 13 + 5 + size);
  memset(at, 0, 13);
  at[0] = 0x40; // AAC
  at[1] = 0x15; // a stream of sound
  at = descriptor(at + 13, 5, size);
  memcpy(at, config, size);
  return at + size - cookie;
}

static int open_decoder(AVCodecContext *avctx) {
  Decoder *d = avctx->priv_data;
  AudioStreamBasicDescription from = {.mFormatID = kAudioFormatMPEG4AAC,
                                      .mSampleRate = avctx->sample_rate,
                                      .mChannelsPerFrame = avctx->ch_layout.nb_channels,
                                      .mFramesPerPacket = 1024};
  uint8_t cookie[31 + 64];
  UInt32 size = sizeof from, cookie_size = 0, channels = from.mChannelsPerFrame;
  if (avctx->extradata_size > 64)
    return AVERROR_INVALIDDATA;
  if (avctx->extradata_size > 0) {
    // The first of the list is the richest way to read the stream: with SBR, if it has that.
    AudioFormatListItem list[8];
    cookie_size = cookie_of(cookie, avctx->extradata, avctx->extradata_size);
    AudioFormatInfo info = {.mASBD = {.mFormatID = kAudioFormatMPEG4AAC}, .mMagicCookie = cookie, .mMagicCookieSize = cookie_size};
    size = sizeof list;
    if (AudioFormatGetProperty(kAudioFormatProperty_FormatList, sizeof info, &info, &size, list) || size < sizeof *list)
      return AVERROR_PATCHWELCOME;
    from = list[0].mASBD;
    channels = from.mChannelsPerFrame;
    // Whether one channel comes with the second one's recipe shows only in the stream, so
    // everyone hands over two. AudioToolbox then gives the one twice.
    if (from.mFormatID == kAudioFormatMPEG4AAC_HE && from.mChannelsPerFrame == 1)
      channels = 2;
  }
  d->length = from.mFramesPerPacket;
  AudioStreamBasicDescription to = {
      .mFormatID = kAudioFormatLinearPCM,
      .mFormatFlags = kAudioFormatFlagIsFloat | kAudioFormatFlagIsPacked,
      .mSampleRate = from.mSampleRate,
      .mChannelsPerFrame = channels,
      .mBitsPerChannel = 32,
      .mFramesPerPacket = 1,
      .mBytesPerFrame = 4 * channels,
      .mBytesPerPacket = 4 * channels,
  };
  if (!from.mChannelsPerFrame || from.mFramesPerPacket > LONGEST || AudioConverterNew(&from, &to, &d->converter))
    return AVERROR_PATCHWELCOME;
  if (cookie_size && AudioConverterSetProperty(d->converter, kAudioConverterDecompressionMagicCookie, cookie_size, cookie))
    return AVERROR_PATCHWELCOME;
  avctx->sample_fmt = AV_SAMPLE_FMT_FLT;
  avctx->sample_rate = from.mSampleRate;
  av_channel_layout_uninit(&avctx->ch_layout);
  av_channel_layout_default(&avctx->ch_layout, channels);
  // The bits of FFmpeg's masks are those of Apple's, and so is the order that they mean.
  AudioChannelLayout layout = {.mChannelLayoutTag = kAudioChannelLayoutTag_UseChannelBitmap,
                               .mChannelBitmap = (UInt32)avctx->ch_layout.u.mask};
  if (from.mChannelsPerFrame > 2 &&
      AudioConverterSetProperty(d->converter, kAudioConverterOutputChannelLayout, sizeof layout, &layout))
    return AVERROR_PATCHWELCOME;
  return 0;
}

static OSStatus give(AudioConverterRef converter, UInt32 *count, AudioBufferList *data,
                     AudioStreamPacketDescription **description, void *context) {
  Decoder *d = context;
  if (!d->packet) {
    *count = 0;
    return NOTHING_NOW;
  }
  int header = d->packet->size > 7 && (AV_RB16(d->packet->data) & 0xfff6) == 0xfff0 // ADTS
                   ? d->packet->data[1] & 1 ? 7 : 9
                   : 0;
  *count = data->mNumberBuffers = 1;
  data->mBuffers[0] = (AudioBuffer){.mDataByteSize = d->packet->size - header, .mData = d->packet->data + header};
  d->description = (AudioStreamPacketDescription){.mDataByteSize = d->packet->size - header};
  if (description)
    *description = &d->description;
  d->packet = NULL;
  return noErr;
}

static int decode(AVCodecContext *avctx, AVFrame *frame, int *got, AVPacket *packet) {
  Decoder *d = avctx->priv_data;
  UInt32 count = LONGEST;
  float sound[LONGEST * 8];
  AudioBufferList list = {.mNumberBuffers = 1, .mBuffers = {{.mNumberChannels = avctx->ch_layout.nb_channels, .mDataByteSize = sizeof sound, .mData = sound}}};
  d->packet = packet;
  OSStatus status = AudioConverterFillComplexBuffer(d->converter, give, d, &count, &list, NULL);
  d->packet = NULL;
  if (status && status != NOTHING_NOW)
    return AVERROR_INVALIDDATA;
  if (!count)
    return packet->size;
  // The converter leaves out the decoder's delay at the start; the times of the packets have it.
  UInt32 left_out = count < d->length ? d->length - count : 0;
  frame->nb_samples = left_out + count;
  int result = ff_get_buffer(avctx, frame, 0);
  if (result < 0)
    return result;
  size_t of_one = sizeof(float) * avctx->ch_layout.nb_channels;
  memset(frame->data[0], 0, left_out * of_one);
  memcpy(frame->data[0] + left_out * of_one, sound, count * of_one);
  *got = 1;
  return packet->size;
}

static void flush(AVCodecContext *avctx) {
  Decoder *d = avctx->priv_data;
  AudioConverterReset(d->converter);
}

const FFCodec ff_aac_system_decoder = {
    .p = {.name = "aac", .long_name = "aac by the system", .type = AVMEDIA_TYPE_AUDIO, .id = AV_CODEC_ID_AAC,
          .capabilities = AV_CODEC_CAP_DR1 | AV_CODEC_CAP_CHANNEL_CONF},
    .caps_internal = FF_CODEC_CAP_INIT_CLEANUP,
    .priv_data_size = sizeof(Decoder),
    .init = open_decoder,
    .close = close_decoder,
    .flush = flush,
    FF_CODEC_DECODE_CB(decode),
};
