# A person's machine in a container, for the tests of .github/workflows/machine.yml: Ubuntu
# 24.04 with what a coding agent and its person reach for, `ordend`, and nothing of Orden's
# beyond it.
#
# What is installed is install.sh's, which the Hetzner server runs (4.15), so what is tested
# is what a person gets. Built from this folder after `pnpm --filter @orden/machine
# build` has written dist/ordend.cjs. Claude Code and Codex are not in the image: they go
# into the home on the first boot (agents.sh), where their own updaters keep them current.

FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive \
    LANG=C.UTF-8 \
    LC_ALL=C.UTF-8

COPY install.sh package.json agents.sh profile.sh orden-open /tmp/machine/
COPY dist/ordend.cjs dist/hold.cjs /tmp/machine/dist/
RUN bash /tmp/machine/install.sh && rm -rf /tmp/machine

COPY entrypoint.sh /usr/local/bin/orden-entrypoint
RUN chmod 755 /usr/local/bin/orden-entrypoint

WORKDIR /home/nib
EXPOSE 7680
STOPSIGNAL SIGTERM
ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/orden-entrypoint"]
