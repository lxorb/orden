# The browser engine of Orden

The [Chromium Embedded Framework](https://github.com/chromiumembedded/cef), built from its source for six systems, with two changes: a page can be an element of another page (`surface/`), and H.264 and AAC are played by the decoders of the system (`decoders/`).

`build/CEF_VERSION` names the version. A change on `main` builds the systems it touches, checks them, and makes one release for each. A release counts only with its signature:

    gh attestation verify <file> --repo lxorb/orden-engine --signer-workflow lxorb/orden-engine/.github/workflows/build.yml --source-ref refs/heads/main
