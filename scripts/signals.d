#pragma D option quiet
#pragma D option bufsize=8m
proc:::signal-send
/args[1]->pr_fname == "orden"/
{ printf("SIGNAL %d.%09d %d to %d from %s %d\n", walltimestamp / 1000000000, walltimestamp % 1000000000, args[2], args[1]->pr_pid, execname, pid); }
proc:::signal-handle
/execname == "orden"/
{ printf("HANDLED %d.%09d %d in %d thread %d\n", walltimestamp / 1000000000, walltimestamp % 1000000000, args[0], pid, tid); }
syscall::psynch_rw_wrlock:return,
syscall::psynch_rw_rdlock:return
/execname == "orden" && errno != 0/
{ printf("LOCK %d.%09d %s errno %d in %d thread %d\n", walltimestamp / 1000000000, walltimestamp % 1000000000, probefunc, errno, pid, tid); ustack(14); }
tick-60s { printf("TICK\n"); }
