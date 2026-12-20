import { expect, test } from 'vitest'
import { explain, held } from '../../../scripts/ratchet'
import { pinned, unpinned } from '../../../scripts/ratchets/unpinned-fetches'

test('no workflow, action or script fetches from a moving ref, or installs a package by no version, more often than its baseline (lxorb/orden-issues#2310)', async () => {
  expect(explain('unpinned-fetches', await held('unpinned-fetches'))).toBe('')
})

test('a fetch is counted unless a commit, a version or the checksum table pins it', () => {
  const sums = pinned()
  const counted = (text: string) => unpinned(text, sums)
  expect(counted('curl -o q.sh https://raw.githubusercontent.com/o/r/refs/heads/main/q.sh')).toBe(1)
  expect(counted('curl -o t https://github.com/o/r/releases/latest/download/t')).toBe(1)
  expect(
    counted('curl -o q.sh https://raw.githubusercontent.com/o/r/3e280d1b2270fecfcb2c2c823b490c782ecf1277/q.sh'),
  ).toBe(0)
  expect(counted([...sums].join('\n'))).toBe(0)
  expect(counted('      - uses: actions/checkout@v4')).toBe(1)
  expect(counted('      - uses: actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09')).toBe(0)
  expect(counted('      - uses: ./.github/actions/desktop-setup')).toBe(0)
  expect(counted('python -m pip install --quiet pillow mss')).toBe(2)
  expect(counted('python -m pip install pillow==12.0.0')).toBe(0)
  expect(counted('pip install foo==1.0 bar')).toBe(1)
  expect(counted('pip install -r requirements.txt --quiet')).toBe(0)
  expect(counted('choco install ffmpeg -y')).toBe(1)
  expect(counted('choco install ffmpeg --version 7.1.1 -y')).toBe(0)
  expect(counted('git clone https://github.com/o/r.git src')).toBe(1)
  expect(
    counted('git clone https://github.com/o/r.git src && git -C src checkout 3e280d1b2270fecfcb2c2c823b490c782ecf1277'),
  ).toBe(0)
  expect(counted('curl -L https://github.com/o/r/archive/HEAD.tar.gz | tar xz')).toBe(1)
  expect(counted('npx --yes some-tool run')).toBe(1)
  expect(counted('exec npx --yes "@tauri-apps/cli@$pin" "$@"')).toBe(0)
  expect(counted('npm i -g some-tool')).toBe(1)
  expect(counted('npm install --global some-tool@1.2.3')).toBe(0)
  expect(counted('cargo install some-tool')).toBe(1)
  expect(counted('cargo install some-tool --version 1.2.3 --locked')).toBe(0)
})
