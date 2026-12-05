#!/usr/bin/env bash
# =============================================================================
# Infinity Family — بناء Infinity-Family.apk بأدوات Android SDK مباشرة (بلا Gradle)
#
# نفس طريقة مشروع android/ الخفيف: aapt2 ← javac ← d8 ← ضم classes.dex ←
# zipalign ← apksigner بمفتاح debug.
#
# المتطلبات:
#   · JDK 17 (java + javac + keytool) في PATH أو في $JAVA_HOME/bin
#   · $ANDROID_HOME (أو $ANDROID_SDK_ROOT) فيه:
#       build-tools/<ver>/  (aapt2, d8, zipalign, apksigner, aapt)
#       platforms/android-34/android.jar
#
# الاستخدام:
#   bash android/build.sh                 # يخرج Infinity-Family.apk بجوار المستودع
#   OUT=/path/app.apk bash android/build.sh
#   VERSION_CODE=2 VERSION_NAME=1.1 bash android/build.sh
# =============================================================================
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
APP="$HERE/app"
PKG="com.theengineer.infinityfamily"

OUT="${OUT:-$ROOT/Infinity-Family.apk}"
WORK="${WORK:-$(mktemp -d "${TMPDIR:-/tmp}/familybuild.XXXXXX")}"
KEEP_WORK="${KEEP_WORK:-0}"

# ---- 1) JDK ----------------------------------------------------------------
if { [ -n "${JAVA_HOME:-}" ] && [ -x "$JAVA_HOME/bin/javac" ]; } ; then
  export PATH="$JAVA_HOME/bin:$PATH"
fi
for t in java javac keytool; do
  command -v "$t" >/dev/null 2>&1 || { echo "✗ $t غير موجود — ثبّت JDK 17 أو اضبط JAVA_HOME" >&2; exit 1; }
done
echo "• JDK: $(javac -version 2>&1)"

# ---- 2) Android SDK --------------------------------------------------------
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
[ -n "$SDK" ] && [ -d "$SDK" ] || { echo "✗ اضبط ANDROID_HOME على مجلد Android SDK" >&2; exit 1; }

pick_latest() { ( ls -1d "$@" 2>/dev/null || true ) | sort -V | tail -1; }
BT="$(pick_latest "$SDK"/build-tools/*[0-9])"
[ -n "$BT" ] && [ -x "$BT/aapt2" ] || { echo "✗ لا build-tools في $SDK/build-tools (ثبّت build-tools;34.0.0)" >&2; exit 1; }

PLATFORM=""
for v in android-34 android-35 android-33; do
  [ -f "$SDK/platforms/$v/android.jar" ] && { PLATFORM="$SDK/platforms/$v/android.jar"; break; }
done
[ -n "$PLATFORM" ] || PLATFORM="$( pick_latest "$SDK"/platforms/*/android.jar )"
[ -f "$PLATFORM" ] || { echo "✗ لا android.jar في $SDK/platforms (ثبّت platforms;android-34)" >&2; exit 1; }

echo "• build-tools: $BT"
echo "• platform   : $PLATFORM"

# ---- 3) الإصدار من المانيفست (يمكن تجاوزه بالمتغيرات) ----------------------
VERSION_CODE="${VERSION_CODE:-$(grep -o 'android:versionCode="[0-9]*"' "$APP/src/main/AndroidManifest.xml" | head -1 | grep -o '[0-9]*')}"
VERSION_NAME="${VERSION_NAME:-$(grep -o 'android:versionName="[^"]*"' "$APP/src/main/AndroidManifest.xml" | head -1 | sed 's/.*="//; s/"$//')}"
VERSION_CODE="${VERSION_CODE:-1}"
VERSION_NAME="${VERSION_NAME:-1.0}"
echo "• الإصدار: $VERSION_NAME ($VERSION_CODE)"

# ---- 4) مفتاح debug -------------------------------------------------------
# مفتاح واحد ثابت داخل المستودع (android/debug.keystore) كي تُثبَّت النسخة الجديدة فوق
# القديمة بلا حذف التطبيق وفقدان شجرة الجهاز — ولتوقيع محلي وCI متطابقين.
# إن غاب يُنشأ تلقائيًا في ~/.android/debug.keystore كما يفعل Gradle.
if [ -z "${KEYSTORE:-}" ]; then
  if [ -f "$HERE/debug.keystore" ]; then KEYSTORE="$HERE/debug.keystore"; else KEYSTORE="$HOME/.android/debug.keystore"; fi
fi
KS_PASS="${KS_PASS:-android}"
KEY_ALIAS="${KEY_ALIAS:-androiddebugkey}"
if [ ! -f "$KEYSTORE" ]; then
  echo "• إنشاء مفتاح debug جديد: $KEYSTORE"
  mkdir -p "$(dirname "$KEYSTORE")"
  keytool -genkeypair -v -storetype PKCS12 -keystore "$KEYSTORE" \
    -storepass "$KS_PASS" -keypass "$KS_PASS" -alias "$KEY_ALIAS" \
    -keyalg RSA -keysize 2048 -validity 10950 \
    -dname "CN=Android Debug,O=Android,C=US" >/dev/null 2>&1
fi

# ---- 5) تنظيف مساحة العمل --------------------------------------------------
rm -rf "$WORK"
mkdir -p "$WORK/gen" "$WORK/classes" "$WORK/dex" "$WORK/res"
trap '[ "$KEEP_WORK" = "1" ] || rm -rf "$WORK"' EXIT

# aapt2 يحتاج package داخل <manifest> وأخذ الإصدار منه
python3 - "$APP/src/main/AndroidManifest.xml" "$WORK/AndroidManifest.xml" "$PKG" "$VERSION_CODE" "$VERSION_NAME" <<'PY'
import sys, re
src, dst, pkg, vcode, vname = sys.argv[1:6]
xml = open(src, encoding='utf-8').read()
xml = re.sub(r'<manifest\s', '<manifest package="%s" ' % pkg, xml, count=1)
xml = re.sub(r'android:versionCode="[^"]*"', 'android:versionCode="%s"' % vcode, xml, count=1)
xml = re.sub(r'android:versionName="[^"]*"', 'android:versionName="%s"' % vname, xml, count=1)
open(dst, 'w', encoding='utf-8').write(xml)
PY

# ---- 6) الموارد ------------------------------------------------------------
"$BT/aapt2" compile --dir "$APP/src/main/res" -o "$WORK/res/resources.zip"

# ---- 7) الربط + توليد R.java ----------------------------------------------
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

# ---- 8) جافا ← classes -----------------------------------------------------
find "$APP/src/main/java" "$WORK/gen" -name '*.java' > "$WORK/sources.txt"
javac -nowarn -encoding UTF-8 -source 8 -target 8 \
  -classpath "$PLATFORM" -d "$WORK/classes" @"$WORK/sources.txt"

# ---- 9) dex -----------------------------------------------------------------
"$BT/d8" --lib "$PLATFORM" --min-api 24 --output "$WORK/dex" \
  $(find "$WORK/classes" -name '*.class')

# ---- 10) ضم classes.dex ----------------------------------------------------
python3 - "$WORK/base.apk" "$WORK/dex/classes.dex" "$WORK/app-unsigned.apk" <<'PY'
import sys, zipfile, shutil
base, dex, out = sys.argv[1], sys.argv[2], sys.argv[3]
shutil.copyfile(base, out)
with zipfile.ZipFile(out, 'a', zipfile.ZIP_DEFLATED) as z:
    z.write(dex, 'classes.dex')
PY

# ---- 11) محاذاة وتوقيع -----------------------------------------------------
"$BT/zipalign" -f -p 4 "$WORK/app-unsigned.apk" "$WORK/app-aligned.apk"
mkdir -p "$(dirname "$OUT")"
"$BT/apksigner" sign \
  --ks "$KEYSTORE" --ks-pass "pass:$KS_PASS" --key-pass "pass:$KS_PASS" \
  --ks-key-alias "$KEY_ALIAS" --min-sdk-version 24 \
  --out "$OUT" "$WORK/app-aligned.apk"

echo "=== verify ==="
"$BT/apksigner" verify --verbose --print-certs "$OUT" | head -12
if [ -x "$BT/aapt" ]; then
  echo "=== badging ==="
  "$BT/aapt" dump badging "$OUT" | head -8
fi
echo "=== output: $OUT ==="
ls -l "$OUT"
( command -v sha256sum >/dev/null 2>&1 && sha256sum "$OUT" ) || true
