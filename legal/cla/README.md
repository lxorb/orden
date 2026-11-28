# Contributor license agreements

Orden uses contributor license agreements based on those of the Apache Software Foundation. You keep the copyright in what you contribute and grant a license.

| File | Who signs it |
| --- | --- |
| [ICLA.md](ICLA.md) | A person contributing in their own name |
| [CCLA.md](CCLA.md) | A company or other legal entity |

How to sign is described in [CONTRIBUTING.md](../../CONTRIBUTING.md). Individuals sign with a comment on their pull request; the workflow `.github/workflows/cla.yml` records each signature in `signatures/version1/cla.json` on the `cla-signatures` branch. The corporate agreement is signed as a document and its accounts are then added to the workflow's allowlist.

## Source

| File | Based on |
| --- | --- |
| `ICLA.md` | Apache Software Foundation, Individual Contributor License Agreement V2.2, https://www.apache.org/licenses/icla.pdf |
| `CCLA.md` | Apache Software Foundation, Software Grant and Corporate Contributor License Agreement (v r190612), https://www.apache.org/licenses/cla-corporate.pdf |

The grants (sections 2 and 3) and the representations (sections 4 to 8) are Apache's. The changes:

| Apache text | Orden text |
| --- | --- |
| The Apache Software Foundation (the "Foundation") | Emil Vinu, maintainer of Orden (the "Maintainer") |
| The sentence on the Foundation's nonprofit status and bylaws | left out, as it describes the Foundation |
| Email the signed form to secretary@apache.org | Individuals sign on the pull request as CONTRIBUTING.md describes; companies email the signed agreement to contributors@orden.so |
| The individual form's fields (name, address, Apache id, project) and privacy notice | left out: a signature is recorded with the signer's GitHub account |
| Schedule A, the list of designated employees | asks for each employee's GitHub account as well |
