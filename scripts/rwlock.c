#include <errno.h>
#include <mach/mach.h>
#include <pthread.h>
#include <signal.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#define THREADS 6
#define LOCKS 64

static pthread_rwlock_t locks[LOCKS];
static atomic_ulong done[THREADS];
static atomic_int holder[LOCKS];
static pthread_t threads[THREADS];
static int reads;

static void nothing(int s) { (void)s; }

static void *work(void *arg) {
  long me = (long)arg;
  unsigned seed = (unsigned)(me * 7919 + getpid());
  for (;;) {
    seed = seed * 1103515245u + 12345u;
    int at = (int)((seed >> 16) % 4) + (int)((atomic_load(&done[me]) >> 12) % (LOCKS / 4)) * 4;
    if (reads) {
      if (pthread_rwlock_rdlock(&locks[at])) abort();
      if (atomic_load(&holder[at])) { puts("BROKEN a reader beside a writer"); fflush(stdout); }
      if (pthread_rwlock_unlock(&locks[at])) abort();
    }
    if (pthread_rwlock_wrlock(&locks[at])) abort();
    if (atomic_exchange(&holder[at], (int)me + 1)) { puts("BROKEN two writers"); fflush(stdout); }
    for (volatile int i = 0; i < (int)(seed >> 24); i++) {}
    atomic_store(&holder[at], 0);
    if (pthread_rwlock_unlock(&locks[at])) abort();
    atomic_fetch_add(&done[me], 1);
  }
  return NULL;
}

int main(int argc, char **argv) {
  const char *mode = argv[1];
  int seconds = atoi(argv[2]);
  reads = strcmp(mode, "writers") != 0;
  struct sigaction sa;
  memset(&sa, 0, sizeof sa);
  sa.sa_handler = nothing;
  sa.sa_flags = SA_RESTART;
  sigaction(SIGPROF, &sa, NULL);
  for (int i = 0; i < LOCKS; i++) pthread_rwlock_init(&locks[i], NULL);
  for (long i = 0; i < THREADS; i++) pthread_create(&threads[i], NULL, work, (void *)i);
  time_t start = time(NULL), moved = start;
  unsigned long last[THREADS] = {0};
  time_t since[THREADS];
  for (int i = 0; i < THREADS; i++) since[i] = start;
  while (time(NULL) - start < seconds) {
    if (!strcmp(mode, "signal"))
      for (int i = 0; i < THREADS; i++) pthread_kill(threads[i], SIGPROF);
    if (!strcmp(mode, "suspend"))
      for (int i = 0; i < THREADS; i++) {
        mach_port_t p = pthread_mach_thread_np(threads[i]);
        if (thread_suspend(p) == KERN_SUCCESS) { usleep(20); thread_resume(p); }
      }
    usleep(200);
    time_t now = time(NULL);
    if (now == moved) continue;
    moved = now;
    for (int i = 0; i < THREADS; i++) {
      unsigned long n = atomic_load(&done[i]);
      if (n != last[i]) { last[i] = n; since[i] = now; continue; }
      if (now - since[i] < 15) continue;
      int at = (int)((n >> 12) % (LOCKS / 4)) * 4;
      printf("HUNG %s after %lds: thread %d at %lu; holders %d %d %d %d\n", mode, (long)(now - start), i, n,
             holder[at], holder[at + 1], holder[at + 2], holder[at + 3]);
      fflush(stdout);
      char cmd[80];
      snprintf(cmd, sizeof cmd, "/usr/bin/sample %d 1 2>/dev/null | head -80", getpid());
      system(cmd);
      return 1;
    }
  }
  unsigned long all = 0;
  for (int i = 0; i < THREADS; i++) all += atomic_load(&done[i]);
  printf("FINE %s %ds, %lu rounds\n", mode, seconds, all);
  return 0;
}
