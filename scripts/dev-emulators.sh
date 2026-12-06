#!/bin/sh
# Yerel geliştirme: Auth + Firestore emulator (demo-intern) ve yerel API (8787). Canlıya dokunmaz.
# Firestore emulator Java 21 ister; ~/Developer/tools altında taşınabilir JDK varsa onu kullanır.
set -e
cd "$(dirname "$0")/.."
JDK=$(ls -d "$HOME"/Developer/tools/jdk-21*/Contents/Home 2>/dev/null | head -1 || true)
if [ -n "$JDK" ]; then export JAVA_HOME="$JDK"; export PATH="$JAVA_HOME/bin:$PATH"; fi
npm --prefix worker run build
exec firebase emulators:exec --project demo-intern --only auth,firestore --ui \
  "node worker/scripts/seed-emulator.mjs && node worker/scripts/dev-server.mjs"
