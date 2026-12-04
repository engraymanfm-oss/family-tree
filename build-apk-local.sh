#!/usr/bin/env bash
# بناء Infinity-Family.apk محليًا بأدوات SDK مباشرة (بلا Gradle) — نفس أسلوب
# work/aroma-lab/build-apk-local.sh و work/infinity-platform/android.
# يحتاج: JDK 17 + build-tools (aapt2/d8/zipalign/apksigner) + platforms;android-34.
set -euo pipefail

TOOLS="${TOOLS:-/workspace/tmp/apk}"
JDK="$TOOLS/jdk-17.0.21.1+2"
BT="$TOOLS/sdk/android-14"
PLATFORM="$TOOLS/sdk/android-34/android.jar"
SITE="${SITE:-/workspace/work/family-tree}"
APP="$SITE/android/app"
WORK="${WORK:-/workspace/work/tmp/familybuild}"
OUT="${OUT:-/workspace/downloads/Infinity-Family.apk}"
PKG="com.theengineer.infinityfamily"
VERSION_CODE="${VERSION_CODE:-1}"
VERSION_NAME="${VERSION_NAME:-1.0}"

export JAVA_HOME="$JDK"
export PATH="$JDK/bin:$PATH"

rm -rf "$WORK"
mkdir -p "$WORK/gen" "$WORK/classes" "$WORK/dex" "$WORK/res"

# 1) مانيفست البناء: aapt2 يحتاج package داخل <manifest> (AGP يضيفه تلقائيًا)،
#    ويأخذ android:versionCode/versionName من المانيفست لا من --version-code.
python3 - "$APP/src/main/AndroidManifest.xml" "$WORK/AndroidManifest.xml" "$PKG" "$VERSION_CODE" "$VERSION_NAME" <<'PY'
import sys, re
src, dst, pkg, vcode, vname = sys.argv[1:6]
xml = open(src, encoding='utf-8').read()
xml = re.sub(r'<manifest\s', '<manifest package="%s" ' % pkg, xml, count=1)
xml = re.sub(r'android:versionCode="[^"]*"', 'android:versionCode="%s"' % vcode, xml, count=1)
xml = re.sub(r'android:versionName="[^"]*"', 'android:versionName="%s"' % vname, xml, count=1)
open(dst, 'w', encoding='utf-8').write(xml)
PY

# 2) الموارد
"$BT/aapt2" compile --dir "$APP/src/main/res" -o "$WORK/res/resources.zip"

# 3) الربط + توليد R.java
"$BT/aapt2" link \
  -o "$WORK/base.apk" \
  -I "$PLATFORM" \
  --manifest "$WORK/AndroidManifest.xml" \
  -R "$WORK/res/resources.zip" \
  --java "$WORK/gen" \
  --min-sdk-version 24 \
  --target-sdk-version 34 \
  --version-code "$VERSION_CODE" \
  --version-name "$VERSION_NAME" \
  --auto-add-overlay

# 4) جافا
find "$APP/src/main/java" "$WORK/gen" -name '*.java' > "$WORK/sources.txt"
javac -nowarn -source 8 -target 8 -classpath "$PLATFORM" -d "$WORK/classes" @"$WORK/sources.txt"

# 5) dex
"$BT/d8" --lib "$PLATFORM" --min-api 24 --output "$WORK/dex" \
  $(find "$WORK/classes" -name '*.class')

# 6) ضم classes.dex داخل الـ APK
python3 - "$WORK/base.apk" "$WORK/dex/classes.dex" "$WORK/app-unsigned.apk" <<'PY'
import sys, zipfile, shutil
base, dex, out = sys.argv[1], sys.argv[2], sys.argv[3]
shutil.copyfile(base, out)
with zipfile.ZipFile(out, 'a', zipfile.ZIP_DEFLATED) as z:
    z.write(dex, 'classes.dex')
PY

# 7) محاذاة وتوقيع (نفس مفتاح التطبيقين الآخرين: كله عائلة واحدة)
"$BT/zipalign" -f -p 4 "$WORK/app-unsigned.apk" "$WORK/app-aligned.apk"
"$BT/apksigner" sign \
  --ks /workspace/tmp/apk/build/debug.keystore \
  --ks-pass pass:android --key-pass pass:android \
  --ks-key-alias androiddebugkey \
  --min-sdk-version 24 \
  --out "$OUT" "$WORK/app-aligned.apk"

echo "=== verify ==="
"$BT/apksigner" verify --verbose --print-certs "$OUT" | head -12
echo "=== badging ==="
"$BT/aapt" dump badging "$OUT" | head -8
echo "=== output: $OUT ==="
ls -l "$OUT"
sha256sum "$OUT"
