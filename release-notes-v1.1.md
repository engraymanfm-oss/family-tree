# Infinity Family 1.1

تطبيق أندرويد لشجرة العائلة الحيّة — نفس الموقع `https://engraymanfm-oss.github.io/family-tree/` داخل تطبيق.

## الملف
- `Infinity-Family.apk` · الحزمة `com.theengineer.infinityfamily` · الإصدار `1.1` (`versionCode 2`)
- أندرويد 7.0 وأحدث (`minSdk 24`، الهدف 34)

## الجديد في هذا الإصدار
- **الدخول بحساب قوقل يعمل داخل التطبيق**: زر قوقل يفتح صفحة الموافقة في Chrome Custom Tab، وقوقل تعيد الرمز إلى `auth-callback.html` التي تحوّله إلى `infinityfamily://auth?id_token=…`، فيستقبله التطبيق ويسلّمه للصفحة عبر `window.__onNativeGoogleToken` ويدخل مباشرة بالدور نفسه.
- **إصلاح `intent://`**: صار يُفكّ بـ `Intent.parseUri(..., Intent.URI_INTENT_SCHEME)` بدل تمريره إلى `ACTION_VIEW` (سبب أن زر قوقل لم يفتح في 1.0).
- **روابط `engraymanfm-oss.github.io` و`accounts.google.com`** لم تعد تُحبس في WebView: روابط المصادقة تُفتح في النافذة الآمنة، وبقية الموقع يبقى داخل التطبيق.

## التركيب
1. نزّل `Infinity-Family.apk`.
2. إن كانت نسخة 1.0 مثبتة بمفتاح قديم، أزلْها أولًا ثم ثبّت 1.1 (بيانات الشجرة المحفوظة في السحابة ترجع عند الدخول بكود الشجرة).
3. افتح التطبيق ثم «الدخول بحساب قوقل».

## ملاحظة إعداد قوقل
يجب إضافة `https://engraymanfm-oss.github.io/family-tree/auth-callback.html` إلى **Authorized redirect URIs** لمعرّف عميل قوقل (Google Cloud Console ← Credentials ← OAuth 2.0 Client ID) وإلا ردّ قوقل بـ`redirect_uri_mismatch`.
