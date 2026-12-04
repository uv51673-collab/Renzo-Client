#!/usr/bin/env bash
# Frost mod builder. Works with whatever Java you already have: it finds a JDK that is new enough for your Minecraft
# version, or downloads one for you (no sudo). Gradle is downloaded too.
#
#   bash build-and-install.sh              build for the version in gradle.properties
#   bash build-and-install.sh 1.21.8       look up the Fabric versions for 1.21.8 and build for it
#
# Note: the mod's source is written for the 1.21.x API. A different Minecraft version may need source changes;
# if the compile fails, paste the first error lines and they can be fixed.
set -e
cd "$(dirname "$0")"
DATA="${XDG_DATA_HOME:-$HOME/.local/share}/FrostClient"
GRADLE_V=9.2.0
CUR="$(grep '^minecraft_version=' gradle.properties | cut -d= -f2)"
MC="${1:-$CUR}"

# ---- which Java does this Minecraft need?
need_java() {
  local minor patch
  minor="$(echo "$1" | cut -d. -f2)"; patch="$(echo "$1" | cut -d. -f3)"; patch="${patch:-0}"
  case "$minor" in ''|*[!0-9]*) echo 21; return;; esac
  case "$patch" in ''|*[!0-9]*) patch=0;; esac
  if [ "$minor" -ge 21 ] || { [ "$minor" -eq 20 ] && [ "$patch" -ge 5 ]; }; then echo 21
  elif [ "$minor" -ge 18 ]; then echo 17
  else echo 8; fi
}
NEED="$(need_java "$MC")"

java_major() {
  local v
  v="$("$1" -version 2>&1 | sed -n '1s/.*version "\([0-9]*\)\.\{0,1\}\([0-9]*\).*/\1 \2/p')"
  set -- $v
  if [ "$1" = "1" ]; then echo "${2:-8}"; else echo "${1:-0}"; fi
}

# a usable JDK has javac next to java and is at least NEED (and not newer than 25, which Gradle does not know yet)
find_jdk() {
  local j m
  for j in "$DATA"/java/*/bin/java "$DATA"/java/*/*/bin/java "$JAVA_HOME/bin/java" "$(command -v java 2>/dev/null)" /usr/lib/jvm/*/bin/java; do
    [ -n "$j" ] && [ -x "$j" ] && [ -x "$(dirname "$j")/javac" ] || continue
    m="$(java_major "$j")"
    if [ "$m" -ge "$NEED" ] && [ "$m" -le 25 ]; then echo "$j"; return; fi
  done
}

JAVA_BIN="$(find_jdk || true)"
if [ -z "$JAVA_BIN" ]; then
  case "$(uname -m)" in x86_64|amd64) ARCH=x64;; aarch64|arm64) ARCH=aarch64;; *) echo "Unsupported CPU: $(uname -m)"; exit 1;; esac
  echo "No JDK $NEED found. Downloading Temurin JDK $NEED (about 190 MB, one time) ..."
  mkdir -p "$DATA/java"
  curl -fL --retry 5 --retry-delay 2 --connect-timeout 20 -o "$DATA/java/jdk-$NEED.tar.gz" \
    "https://api.adoptium.net/v3/binary/latest/$NEED/ga/linux/$ARCH/jdk/hotspot/normal/eclipse"
  tar -xzf "$DATA/java/jdk-$NEED.tar.gz" -C "$DATA/java" && rm -f "$DATA/java/jdk-$NEED.tar.gz"
  JAVA_BIN="$(find_jdk || true)"
  [ -n "$JAVA_BIN" ] || { echo "Could not set up a JDK $NEED. Install one and run again."; exit 1; }
fi
export JAVA_HOME="$(dirname "$(dirname "$(readlink -f "$JAVA_BIN")")")"
export PATH="$JAVA_HOME/bin:$PATH"
echo "Using JDK $(java_major "$JAVA_BIN") at $JAVA_HOME   Minecraft: $MC"

# ---- another Minecraft version: ask Fabric for the matching versions
if [ "$MC" != "$CUR" ]; then
  echo "Looking up Fabric versions for $MC ..."
  command -v python3 >/dev/null || { echo "python3 is needed to read the Fabric version list."; exit 1; }
  YARN="$(curl -fsSL "https://meta.fabricmc.net/v2/versions/yarn/$MC" | python3 -c 'import sys,json; d=json.load(sys.stdin); print(d[0]["version"])')"
  LOADER="$(curl -fsSL https://meta.fabricmc.net/v2/versions/loader | python3 -c 'import sys,json; d=json.load(sys.stdin); print([x for x in d if x["stable"]][0]["version"])')"
  FAPI="$(curl -fsSL https://maven.fabricmc.net/net/fabricmc/fabric-api/fabric-api/maven-metadata.xml | grep -o "<version>[^<]*+$MC</version>" | tail -1 | sed 's/<[^>]*>//g')"
  [ -n "$YARN" ] && [ -n "$LOADER" ] && [ -n "$FAPI" ] || { echo "Fabric has no full set of versions for $MC."; exit 1; }
  echo "  yarn $YARN   loader $LOADER   fabric-api $FAPI"
  cp gradle.properties gradle.properties.bak
  sed -i "s|^minecraft_version=.*|minecraft_version=$MC|; s|^yarn_mappings=.*|yarn_mappings=$YARN|; s|^loader_version=.*|loader_version=$LOADER|; s|^fabric_version=.*|fabric_version=$FAPI|" gradle.properties
fi

# ---- Gradle (resumes a broken download instead of starting again)
if [ ! -x ".tools/gradle-$GRADLE_V/bin/gradle" ]; then
  mkdir -p .tools
  echo "Downloading Gradle $GRADLE_V ..."
  curl -fL --retry 5 --retry-delay 2 --connect-timeout 20 -C - -o .tools/gradle.zip "https://services.gradle.org/distributions/gradle-$GRADLE_V-bin.zip"
  unzip -q -o .tools/gradle.zip -d .tools && rm .tools/gradle.zip
fi

.tools/gradle-$GRADLE_V/bin/gradle build --no-daemon

JAR="$(ls -t build/libs/frost-nametag-*.jar | grep -v -e sources -e dev | head -1)"
MODS="$DATA/instances/fabric-$MC/mods"
mkdir -p "$MODS"
rm -f "$MODS"/frost-nametag-*.jar          # remove older builds of this mod
cp "$JAR" "$MODS/"
echo "DONE. Copied $(basename "$JAR") to $MODS"
