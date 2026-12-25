#!/bin/bash
# builds.sh [electron]: both versions built in $RUNNER_TEMP/base and new; RUN: what runs them (Node, or Electron's, as in the desktop app)
set -e; T=$RUNNER_TEMP
npm ci --no-audit --no-fund
for v in base:$BASE new:$NEW; do
  git worktree add -q "$T/${v%:*}" ${v#*:}; ln -s "$PWD/node_modules" "$T/${v%:*}/node_modules"
  (cd "$T/${v%:*}" && npm run build && git log --oneline -1)
done
RUN=node
if [ "$1" = electron ]; then
  mkdir -p "$T/el" && cd "$T/el" && npm init -y >/dev/null && npm i --no-audit --no-fund electron@44.9.1 && node node_modules/electron/install.js
  RUN="env ELECTRON_RUN_AS_NODE=1 $T/el/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron"
fi
echo "RUN=$RUN" >> "$GITHUB_ENV"
$RUN -p 'process.versions.node + " electron " + process.versions.electron'; sw_vers; sysctl -n machdep.cpu.brand_string
