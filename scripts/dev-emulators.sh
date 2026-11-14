#!/bin/sh
# Yerel geliştirme: Functions'ı derler ve bütün emulator'ları demo-intern projesiyle başlatır (canlıya dokunmaz).
# Firestore emulator Java 21 ister; ~/Developer/tools altında taşınabilir JDK varsa onu kullanır.
set -e
cd "$(dirname "$0")/.."
JDK=$(ls -d "$HOME"/Developer/tools/jdk-21*/Contents/Home 2>/dev/null | head -1 || true)
if [ -n "$JDK" ]; then export JAVA_HOME="$JDK"; export PATH="$JAVA_HOME/bin:$PATH"; fi
npm --prefix functions run build
exec firebase emulators:start --project demo-intern
