# Infinity Family 1.2

تطبيق أندرويد لشجرة العائلة الحيّة — نفس الموقع `https://engraymanfm-oss.github.io/family-tree/` داخل تطبيق.

## الملف
- `Infinity-Family-v1.2.apk` · الحزمة `com.theengineer.infinityfamily` · الإصدار `1.2` (`versionCode 3`)
- أندرويد 7.0 وأحدث (`minSdk 24`، الهدف 34)

## الجديد في هذا الإصدار
- **صوت الإنترو يعمل تلقائيًا**: `setMediaPlaybackRequiresUserGesture(false)` في إعدادات WebView، فيبدأ مقطع «Infinity Family» مع شاشة الإنترو بلا انتظار لمسة، والزر يظهر «الصوت» مفعّلًا افتراضيًا.
- **دخول قوقل بلا رسائل خطأ قديمة**: زر «الدخول بحساب قوقل» يفتح صفحة موافقة قوقل مباشرة في Chrome Custom Tab ويعود عبر `infinityfamily://auth`، وحُذف مسار «افتح الموقع في متصفح الجهاز» ورسالته الحمراء من الموقع.
- **الإنترو لا يُقطع ولا يُعاد**: إعادة التحميل العارضة (الجلب السحابي/التحديث الذاتي) تنتظر انتهاء الإنترو بدل قطعه من جديد.

## التركيب
1. نزّل `Infinity-Family-v1.2.apk`.
2. ثبّته فوق نسخة 1.1 (نفس مفتاح التوقيع، فلا حذف ولا فقدان شجرة الجهاز).
3. افتح التطبيق ثم «الدخول بحساب قوقل».

## ملاحظة إعداد قوقل
يجب إضافة `https://engraymanfm-oss.github.io/family-tree/auth-callback.html` إلى **Authorized redirect URIs** لمعرّف عميل قوقل (Google Cloud Console ← Credentials ← OAuth 2.0 Client ID) وإلا ردّ قوقل بـ`redirect_uri_mismatch`.
