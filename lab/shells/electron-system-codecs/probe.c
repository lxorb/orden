// probe <file> <out> [seek seconds] [whole|broken] [threads] [now]: decodes the first stream of sound or pictures in a
// file with the calls Chromium makes, writes what came out (floats, or I420 as shown) to <out>,
// and prints a line for each frame: when it is from, how big it is, and with which packet it came.
// With "now" each picture is wanted as soon as it can be, as in a call.
// With "broken" every seventh packet is damaged, and the only question is whether it survives.
// With $ROUNDS, on Windows, one decoder gets the file so many times without an end between, nothing
// is written, and twenty times on the way it says what the program holds.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "libavcodec/avcodec.h"
#include "libavformat/avformat.h"
#include "libavutil/channel_layout.h"
#include "libavutil/imgutils.h"
#include "libavutil/mem.h"
#include "libavutil/time.h"

#ifdef _WIN32
#include <windows.h>
#include <psapi.h>
static double held(void) {
  PROCESS_MEMORY_COUNTERS_EX now = {sizeof now};
  K32GetProcessMemoryInfo(GetCurrentProcess(), (PROCESS_MEMORY_COUNTERS *)&now, sizeof now);
  return now.PrivateUsage / 1048576.0;
}
#else
static double held(void) { return 0; }
#endif

static FILE *out;
static int rounds = 1;

// Chromium's FFmpeg opens no files itself.
static int read_file(void *file, uint8_t *to, int size) {
  int got = (int)fread(to, 1, size, file);
  return got ? got : AVERROR_EOF;
}
static int64_t seek_file(void *file, int64_t to, int how) {
  if (how == AVSEEK_SIZE)
    return -1;
  return fseek(file, (long)to, how) ? -1 : ftell(file);
}

static int frames, packets, errors;

static void write_frame(const AVCodecContext *c, const AVFrame *f) {
  frames++;
  if (rounds > 1)
    return;
  if (c->codec_type == AVMEDIA_TYPE_AUDIO) {
    printf("sound pts %lld samples %d rate %d channels %d mask %llx packet %d\n", (long long)f->pts, f->nb_samples,
           f->sample_rate, f->ch_layout.nb_channels, (unsigned long long)f->ch_layout.u.mask, packets);
    if (f->format == AV_SAMPLE_FMT_FLT)
      fwrite(f->data[0], 4 * f->ch_layout.nb_channels, f->nb_samples, out);
    return;
  }
  printf("picture pts %lld %dx%d format %d colours %d %d %d range %d aspect %d:%d packet %d\n", (long long)f->pts,
         f->width, f->height, f->format, f->color_primaries, f->color_trc, f->colorspace, f->color_range,
         f->sample_aspect_ratio.num, f->sample_aspect_ratio.den, packets);
  for (int plane = 0; plane < 3; plane++)
    for (int y = 0; y < (plane ? (f->height + 1) / 2 : f->height); y++)
      fwrite(f->data[plane] + y * (ptrdiff_t)f->linesize[plane], 1, plane ? (f->width + 1) / 2 : f->width, out);
}

static void decode(AVCodecContext *c, const AVPacket *packet, AVFrame *frame) {
  int result = avcodec_send_packet(c, packet);
  if (result < 0) {
    errors++;
    return;
  }
  while ((result = avcodec_receive_frame(c, frame)) != AVERROR(EAGAIN) && result != AVERROR_EOF) {
    if (result < 0)
      errors++;
    else
      write_frame(c, frame);
    av_frame_unref(frame);
  }
}

#ifdef __APPLE__
// As Chromium does: the program closes its sandbox itself, with the profile $PROFILE names and
// the parameters after the clip's.
int sandbox_init_with_parameters(const char *profile, uint64_t flags, const char *const parameters[], char **error);
static int close_sandbox(const char *name, char **parameters) {
  static char profile[65536];
  char *error = "";
  FILE *from = fopen(name, "rb");
  if (!from || !fread(profile, 1, sizeof profile - 1, from))
    return -1;
  fclose(from);
  int result = sandbox_init_with_parameters(profile, 0, (const char *const *)parameters, &error);
  printf("sandbox %d %s\n", result, error ? error : "");
  return result;
}
#endif

int main(int count, char **arguments) {
#ifdef __APPLE__
  setvbuf(stdout, NULL, _IONBF, 0);
  if (getenv("PROFILE") && close_sandbox(getenv("PROFILE"), arguments + 3))
    return 4;
  if (getenv("PROFILE"))
    count = 3;
#endif
  AVFormatContext *file = NULL;
  double from = count > 3 ? atof(arguments[3]) : 0;
  int broken = count > 4 && !strcmp(arguments[4], "broken");
  FILE *in = count < 3 ? NULL : fopen(arguments[1], "rb");
  if (!in)
    return printf("no file\n"), 2;
  file = avformat_alloc_context();
  file->pb = avio_alloc_context(av_malloc(65536), 65536, 0, in, read_file, NULL, seek_file);
  if (avformat_open_input(&file, arguments[1], NULL, NULL) < 0 || avformat_find_stream_info(file, NULL) < 0)
    return printf("cannot open\n"), 2;
  AVStream *stream = file->streams[0];
  for (unsigned i = 1; i < file->nb_streams; i++)
    file->streams[i]->discard = AVDISCARD_ALL;
  const AVCodec *codec = avcodec_find_decoder(stream->codecpar->codec_id);
  AVCodecContext *c = avcodec_alloc_context3(codec);
  avcodec_parameters_to_context(c, stream->codecpar);
  c->flags2 |= AV_CODEC_FLAG2_SKIP_MANUAL;
  c->thread_type = count > 6 ? FF_THREAD_SLICE : FF_THREAD_FRAME | FF_THREAD_SLICE;
  c->thread_count = count > 5 ? atoi(arguments[5]) : 3;
  int64_t start = av_gettime_relative();
  int opened = codec ? avcodec_open2(c, codec, NULL) : -1;
  printf("codec %s opened %d in %lld us\n", codec ? codec->long_name : "none", opened, (long long)(av_gettime_relative() - start));
  if (opened < 0)
    return 3;
  out = fopen(arguments[2], "wb");
  AVPacket *packet = av_packet_alloc();
  AVFrame *frame = av_frame_alloc();
  if (from > 0) {
    // As a player does: play a little, go elsewhere, play to the end.
    for (int i = 0; i < 20 && av_read_frame(file, packet) >= 0; av_packet_unref(packet))
      if (packet->stream_index == 0)
        i++, packets++, decode(c, packet, frame);
    printf("seek\n");
    avcodec_flush_buffers(c);
    av_seek_frame(file, 0, from / av_q2d(stream->time_base), AVSEEK_FLAG_BACKWARD);
    fclose(out);
    out = fopen(arguments[2], "wb");
    frames = 0;
  }
  start = av_gettime_relative();
  rounds = getenv("ROUNDS") ? atoi(getenv("ROUNDS")) : 1;
  int64_t moved = 0, next = 0;
  for (int round = 1;; av_packet_unref(packet)) {
    if (av_read_frame(file, packet) < 0) {
      if (rounds > 1 && (round == 1 || round % (rounds / 20) == 0))
        printf("held %.2f MB after %d frames\n", held(), frames);
      if (round++ >= rounds)
        break;
      moved = next;
      av_seek_frame(file, 0, 0, AVSEEK_FLAG_BACKWARD);
      continue;
    }
    if (packet->stream_index)
      continue;
    packets++;
    packet->pts += moved;
    packet->dts += moved;
    next = FFMAX(next, packet->pts + packet->duration);
    if (broken && packets % 7 == 3) {
      av_packet_make_writable(packet);
      for (int i = packets % 5; i < packet->size; i += 1 + (i * 31 + packets) % 23)
        packet->data[i] ^= 0x5a + i;
      if (packets % 2)
        packet->size = packet->size / 2 + 1;
    }
    decode(c, packet, frame);
  }
  decode(c, NULL, frame);
  double seconds = (av_gettime_relative() - start) / 1e6;
  printf("end frames %d packets %d errors %d seconds %.3f\n", frames, packets, errors, seconds);
  fclose(out);
  avcodec_free_context(&c);
  avformat_close_input(&file);
  return 0;
}
