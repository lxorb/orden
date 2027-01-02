#!/bin/bash
# usage: check-b.sh : types, the whole suites near the change
cd "$(dirname "$0")" || exit 1
(cd packages/editor && pnpm exec tsc --noEmit -p . 2>&1 | tail -5; pnpm exec vitest run 2>&1 | grep -E 'FAIL|Error:|Tests ')
(cd apps/desktop && pnpm run check 2>&1 | tail -4; pnpm exec vitest run test 2>&1 | grep -E 'FAIL|Error:|Tests |^\+ '; pnpm exec vitest run src/lib/ui-kit src/lib/pane-tree src/lib/ui-controls src/lib/commands src/lib/quick-add src/lib/workspace 2>&1 | grep -E 'FAIL|Error:|Tests ')
node scripts/modules.mjs --contracts ts 2>&1 | tail -4
pnpm exec eslint packages/editor/src/table apps/desktop/src/lib/ui-kit/src apps/desktop/src/lib/ui-controls/src apps/desktop/src/lib/pane-tree/src apps/desktop/test/effects/typed-before-sheet.effect.test.ts 2>&1 | tail -12
echo checked
