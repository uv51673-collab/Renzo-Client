#!/usr/bin/env bash
# Builds the Renzo mod once per Minecraft version and bundles every jar that compiles into the launcher (assets/mods).
#   bash tools/build-mods.sh 1.21.11 1.21.10 1.21.9
# The FIRST version is required (the build fails if it cannot be built); the others are best effort: a version whose
# Minecraft API differs too much simply is not bundled, and the launcher then leaves that version without the mod.
set -u
cd "$(dirname "$0")/.."
prop() { grep "^$1=" mod/gradle.properties | cut -d= -f2; }
MODV="$(prop mod_version)"; KNOWN_MC="$(prop minecraft_version)"
mkdir -p mod/out
first=1; reset="--reset"; built=""
for MC in "$@"; do
  echo "::group::Renzo mod for Minecraft $MC"
  ok=0
  if [ "$MC" = "$KNOWN_MC" ]; then YARN="$(prop yarn_mappings)"; LOADER="$(prop loader_version)"; FAPI="$(prop fabric_version)"
  else
    YARN="$(curl -fsSL "https://meta.fabricmc.net/v2/versions/yarn/$MC" | python -c 'import sys,json; d=json.load(sys.stdin); print(d[0]["version"])' 2>/dev/null)"
    LOADER="$(prop loader_version)"
    FAPI="$(curl -fsSL https://maven.fabricmc.net/net/fabricmc/fabric-api/fabric-api/maven-metadata.xml | grep -o "<version>[^<]*+$MC</version>" | tail -1 | sed 's/<[^>]*>//g')"
  fi
  echo "yarn=$YARN loader=$LOADER fabric-api=$FAPI"
  case "$MC" in
    26.*|2[7-9].*)
      # Minecraft 26+ has no obfuscation and no Yarn: separate source tree (mod26/, Mojang names), Java 25, newer Gradle.
      JAR_DIR=mod26
      if [ -n "$FAPI" ] && [ -x "${GRADLE26:-/nonexistent}" ] && JAVA_HOME="${JAVA_HOME_25_X64:-$JAVA_HOME}" "$GRADLE26" -p mod26 clean build --no-daemon -Pminecraft_version="$MC" -Ploader_version="$LOADER" -Pfabric_version="$FAPI" -Pmc_dep="$MC"; then ok=1; fi ;;
    *)
      JAR_DIR=mod
      if [ -n "$YARN" ] && [ -n "$FAPI" ] && gradle -p mod clean build --no-daemon -Pminecraft_version="$MC" -Pyarn_mappings="$YARN" -Ploader_version="$LOADER" -Pfabric_version="$FAPI" -Pmc_dep="$MC"; then ok=1; fi ;;
  esac
  echo "::endgroup::"
  if [ "$ok" = 1 ]; then
    JAR="$(ls $JAR_DIR/build/libs/frost-nametag-*.jar | grep -v -e '-sources' -e '-dev' | head -n1)"
    OUT="mod/out/frost-nametag-$MODV+mc$MC.jar"
    cp "$JAR" "$OUT"
    python tools/bundle-frost-mod.py "$OUT" --mc "$MC" $reset || exit 1
    reset=""; built="$built $MC"
  else
    echo "::warning::The Renzo mod could not be built for Minecraft $MC, so it is not bundled for that version."
    if [ "$first" = 1 ]; then echo "The required version $MC failed."; exit 1; fi
  fi
  first=0
done
echo "Renzo mod bundled for:$built"
