// Compiled twice (see build.sh).
//
// As libsystemcodec.so.<n> it needs libavcodec.so.<n> and is loaded with RTLD_DEEPBIND, so that
// the system's libraries call their own av_* functions and not those that Electron exports.
// That would also give them another malloc than the rest of the process has. So this exports a
// malloc to them that calls process_malloc, which the shim (built with -DSHIM) has: a call to
// the malloc that the whole process uses.
#include <malloc.h>
#include <stdlib.h>

#ifdef SHIM
#define FORWARD(type, name, arguments, call)                                                       \
  __attribute__((visibility("default"))) type process_##name arguments { return name call; }
#else
#define FORWARD(type, name, arguments, call)                                                       \
  type process_##name arguments;                                                                   \
  __attribute__((visibility("default"))) type name arguments { return process_##name call; }
#endif

FORWARD(void *, malloc, (size_t size), (size))
FORWARD(void, free, (void *at), (at))
FORWARD(void *, calloc, (size_t count, size_t size), (count, size))
FORWARD(void *, realloc, (void *at, size_t size), (at, size))
FORWARD(void *, memalign, (size_t to, size_t size), (to, size))
FORWARD(void *, aligned_alloc, (size_t to, size_t size), (to, size))
FORWARD(int, posix_memalign, (void **at, size_t to, size_t size), (at, to, size))
FORWARD(size_t, malloc_usable_size, (void *at), (at))
