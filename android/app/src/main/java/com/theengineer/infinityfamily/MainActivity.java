package com.theengineer.infinityfamily;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.util.Base64;
import android.view.KeyEvent;
import android.view.View;
import android.view.Window;
import android.view.animation.AlphaAnimation;
import android.view.animation.DecelerateInterpolator;
import android.webkit.CookieManager;
import android.webkit.JsResult;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;

/**
 * Infinity Family — نافذة كاملة الشاشة حول شجرة العائلة الحيّة.
 *
 * الصفحة تُقدَّم من GitHub Pages وتُحدَّث من المستودع نفسه؛ هذا التطبيق يعرضها
 * ويزيد ما لا يعمل في WebView وحده:
 *  · استيراد ملف النسخة الاحتياطية (onShowFileChooser).
 *  · تنزيل التصدير JSON/PNG/JPG/PDF/SVG عبر جسر Base64 لأن روابط blob:
 *    لا تُنزَّل في WebView، مع الحفظ في «التنزيلات/Infinity Family».
 *  · فتح دعوات البريد والواتساب والرسائل في تطبيقاتها.
 *  · حوارات الصفحة (تأكيد الاستيراد والتنبيهات)، وزر الرجوع في سجل الصفحة.
 */
public class MainActivity extends Activity implements DownloadBridge.Host {

    private static final String HOME = "https://engraymanfm-oss.github.io/family-tree/";
    private static final String SITE_HOST = "engraymanfm-oss.github.io";
    private static final String UA_SUFFIX = " InfinityFamilyApp/1.0";
    private static final String BG = "#00224B";

    private static final int REQ_FILE = 9101;
    private static final int REQ_STORAGE = 9102;

    /** إزالة target="_blank" كي تصل روابط الدعوات (واتساب/البريد) إلى التطبيق لا لنافذة جديدة. */
    private static final String EXTERNAL_JS =
            "(function(){var fix=function(){try{document.querySelectorAll('a[target=\\\"_blank\\\"]')"
            + ".forEach(function(a){a.removeAttribute('target');});}catch(e){}};fix();"
            + "try{var t=null;new MutationObserver(function(){clearTimeout(t);t=setTimeout(fix,400);})"
            + ".observe(document.documentElement,{childList:true,subtree:true});}catch(e){}})();";

    private WebView web;
    private ProgressBar progress;
    private LinearLayout errorPanel;
    private View splash;
    private boolean firstPageShown = false;

    /** طلب اختيار الملف المعلّق من الصفحة (استيراد JSON أو صورة فرد). */
    private ValueCallback<Uri[]> pendingFileCallback = null;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        Window window = getWindow();
        window.setStatusBarColor(Color.parseColor(BG));
        window.setNavigationBarColor(Color.parseColor(BG));

        web = findViewById(R.id.web);
        progress = findViewById(R.id.progress);
        errorPanel = findViewById(R.id.errorPanel);
        splash = findViewById(R.id.splash);
        Button retry = findViewById(R.id.retry);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUserAgentString(s.getUserAgentString() + UA_SUFFIX);

        CookieManager.getInstance().setAcceptCookie(true);
        web.setBackgroundColor(Color.parseColor(BG));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.addJavascriptInterface(new DownloadBridge(this, this), "AndroidDownload");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrl(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrl(Uri.parse(url));
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                progress.setVisibility(View.GONE);
                errorPanel.setVisibility(View.GONE);
                hideSplash();
                view.evaluateJavascript(EXTERNAL_JS, null);
            }

            @Override
            public void onPageCommitVisible(WebView view, String url) {
                hideSplash();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    hideSplash();
                    showError();
                }
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                progress.setProgress(newProgress);
                progress.setVisibility(newProgress >= 100 ? View.GONE : View.VISIBLE);
            }

            /* استيراد ملف النسخة الاحتياطية وصورة الفرد: منتقي ملفات النظام */
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (pendingFileCallback != null) {
                    pendingFileCallback.onReceiveValue(null);
                }
                pendingFileCallback = callback;

                Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                pick.addCategory(Intent.CATEGORY_OPENABLE);
                /*
                 * نوع الملف: الصور تُقيَّد بـ image/*، أما JSON فيُفتح المنتقي على *\/* لأن
                 * أندرويد كثيرًا ما يعطي ملفات .json نوع application/octet-stream فتختفي
                 * من القائمة إذا قيّدناها.
                 */
                String type = "*/*";
                String[] accept = params == null ? null : params.getAcceptTypes();
                if (accept != null) {
                    for (String a : accept) {
                        if (a == null) continue;
                        String v = a.trim().toLowerCase();
                        if (v.startsWith("image/")) {
                            type = "image/*";
                            break;
                        }
                    }
                }
                pick.setType(type);
                try {
                    startActivityForResult(Intent.createChooser(pick, getString(R.string.pick_file)), REQ_FILE);
                } catch (ActivityNotFoundException e) {
                    pendingFileCallback = null;
                    toast(getString(R.string.no_file_picker));
                    return false;
                }
                return true;
            }

            /* الصفحة تستخدم confirm() لتأكيد الاستيراد و alert() للتنبيهات */
            @Override
            public boolean onJsConfirm(WebView view, String url, String message, final JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setMessage(message)
                        .setCancelable(false)
                        .setPositiveButton(android.R.string.ok, (d, w) -> result.confirm())
                        .setNegativeButton(android.R.string.cancel, (d, w) -> result.cancel())
                        .show();
                return true;
            }

            @Override
            public boolean onJsAlert(WebView view, String url, String message, final JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setMessage(message)
                        .setCancelable(false)
                        .setPositiveButton(android.R.string.ok, (d, w) -> result.confirm())
                        .show();
                return true;
            }
        });

        /* احتياط: أي رابط تنزيل عادي يمر من هنا؛ أما blob: فتصل عبر جسر AndroidDownload */
        web.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            if (url == null) {
                return;
            }
            if (url.startsWith("data:")) {
                saveDataUrl(url, mimeType, contentDisposition);
                return;
            }
            if (url.startsWith("blob:")) {
                toast(getString(R.string.blob_unsupported));
                return;
            }
            downloadWithManager(url, userAgent, contentDisposition, mimeType);
        });

        retry.setOnClickListener(v -> loadHome());

        /* أندرويد 9 وأقدم: إذن الكتابة مطلوب لحفظ الملفات في مجلد التنزيلات العام */
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
                && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE)
                != PackageManager.PERMISSION_GRANTED) {
            try {
                requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_STORAGE);
            } catch (Exception ignored) {
                // يبقى الحفظ في مساحة التطبيق مع المشاركة
            }
        }

        loadHome();
    }

    private void loadHome() {
        errorPanel.setVisibility(View.GONE);
        progress.setVisibility(View.VISIBLE);
        web.loadUrl(HOME);
    }

    /* ---------------- التنزيل ---------------- */

    private void downloadWithManager(String url, String userAgent, String cd, String mime) {
        try {
            String name = DownloadBridge.nameFromDisposition(cd, mime);
            if (URLUtil.guessFileName(url, cd, mime) != null && (name == null || name.isEmpty())) {
                name = URLUtil.guessFileName(url, cd, mime);
            }
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
            if (userAgent != null) {
                req.addRequestHeader("User-Agent", userAgent);
            }
            req.setMimeType(mime);
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS,
                    FileSaver.FOLDER + "/" + FileSaver.safeName(name, mime));
            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm != null) {
                dm.enqueue(req);
                toast(getString(R.string.download_started));
            }
        } catch (Exception e) {
            openExternally(Uri.parse(url));
        }
    }

    private void saveDataUrl(String url, String mime, String cd) {
        try {
            int comma = url.indexOf(',');
            if (comma < 0) {
                toast(getString(R.string.download_failed));
                return;
            }
            String meta = url.substring(5, comma);
            String payload = url.substring(comma + 1);
            byte[] data = meta.contains(";base64")
                    ? Base64.decode(payload, Base64.DEFAULT)
                    : Uri.decode(payload).getBytes("UTF-8");
            String type = mime;
            if (type == null || type.isEmpty()) {
                int semi = meta.indexOf(';');
                type = semi > 0 ? meta.substring(0, semi) : "application/octet-stream";
            }
            File tmp = new File(getCacheDir(), "data-url.tmp");
            FileOutputStream os = new FileOutputStream(tmp);
            try {
                os.write(data);
            } finally {
                os.close();
            }
            FileSaver.Result r = FileSaver.save(this, tmp, DownloadBridge.nameFromDisposition(cd, type), type);
            tmp.delete();
            if (r != null) {
                onDownloadSaved(r);
            } else {
                toast(getString(R.string.download_failed));
            }
        } catch (Exception e) {
            toast(getString(R.string.download_failed));
        }
    }

    /** نتيجة الجسر: إما حفظ في التنزيلات وإما مشاركة الملف حين تعذّر الحفظ العام. */
    @Override
    public void onDownloadSaved(final FileSaver.Result result) {
        runOnUiThread(() -> {
            if (result == null) {
                toast(getString(R.string.download_failed));
                return;
            }
            if (result.inDownloads()) {
                toast(getString(R.string.saved_to_downloads, result.displayPath));
            } else {
                shareFile(result);
            }
        });
    }

    @Override
    public void onDownloadFailed(final String reason) {
        runOnUiThread(() -> toast(getString(R.string.download_failed_detail,
                reason == null ? "" : reason)));
    }

    private void shareFile(FileSaver.Result result) {
        try {
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(result.mime);
            send.putExtra(Intent.EXTRA_STREAM, result.shareUri);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivity(Intent.createChooser(send, getString(R.string.share_file)));
        } catch (Exception e) {
            toast(getString(R.string.download_failed));
        }
    }

    /* ---------------- الروابط ---------------- */

    /**
     * الموقع نفسه يبقى داخل التطبيق. كل رابط آخر يُفتح في تطبيقه:
     * واتساب (wa.me)، البريد (mailto)، الرسائل (sms)، الاتصال (tel)، أو المتصفح.
     */
    private boolean handleUrl(Uri uri) {
        if (uri == null) {
            return true;
        }
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase();
        String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase();

        if (("http".equals(scheme) || "https".equals(scheme)) && SITE_HOST.equals(host)) {
            return false;
        }
        if ("http".equals(scheme) || "https".equals(scheme)) {
            if (host.endsWith("wa.me") || host.endsWith("whatsapp.com")) {
                if (openWhatsApp(uri)) {
                    return true;
                }
            }
            openExternally(uri);
            return true;
        }
        if ("mailto".equals(scheme)) {
            Intent mail = new Intent(Intent.ACTION_SENDTO, uri);
            if (tryStart(mail)) {
                return true;
            }
            openExternally(uri);
            return true;
        }
        if ("sms".equals(scheme) || "smsto".equals(scheme) || "mms".equals(scheme)) {
            // ACTION_SENDTO مع smsto: يفتح تطبيق الرسائل بنص الدعوة جاهزًا
            String rest = uri.getSchemeSpecificPart();
            Uri sms = Uri.parse("smsto:" + (rest == null ? "" : rest));
            if (tryStart(new Intent(Intent.ACTION_SENDTO, sms))) {
                return true;
            }
            if (tryStart(new Intent(Intent.ACTION_VIEW, uri))) {
                return true;
            }
            return true;
        }
        if ("tel".equals(scheme)) {
            tryStart(new Intent(Intent.ACTION_DIAL, uri));
            return true;
        }
        if ("intent".equals(scheme)) {
            tryStart(new Intent(Intent.ACTION_VIEW, uri));
            return true;
        }
        openExternally(uri);
        return true;
    }

    private boolean openWhatsApp(Uri uri) {
        Intent wa = new Intent(Intent.ACTION_VIEW, uri);
        wa.setPackage("com.whatsapp");
        if (tryStart(wa)) {
            return true;
        }
        Intent biz = new Intent(Intent.ACTION_VIEW, uri);
        biz.setPackage("com.whatsapp.w4b");
        return tryStart(biz);
    }

    private boolean tryStart(Intent intent) {
        try {
            startActivity(intent);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private void openExternally(Uri uri) {
        tryStart(new Intent(Intent.ACTION_VIEW, uri));
    }

    /* ---------------- الواجهة ---------------- */

    private void hideSplash() {
        if (splash == null || splash.getVisibility() != View.VISIBLE || firstPageShown) {
            return;
        }
        firstPageShown = true;
        AlphaAnimation fade = new AlphaAnimation(1f, 0f);
        fade.setDuration(300);
        fade.setInterpolator(new DecelerateInterpolator());
        fade.setFillAfter(true);
        fade.setAnimationListener(new android.view.animation.Animation.AnimationListener() {
            @Override
            public void onAnimationStart(android.view.animation.Animation animation) {
            }

            @Override
            public void onAnimationEnd(android.view.animation.Animation animation) {
                splash.setVisibility(View.GONE);
            }

            @Override
            public void onAnimationRepeat(android.view.animation.Animation animation) {
            }
        });
        splash.startAnimation(fade);
    }

    private void showError() {
        progress.setVisibility(View.GONE);
        errorPanel.setVisibility(View.VISIBLE);
    }

    private void toast(String message) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show();
    }

    /* ---------------- دورة الحياة ---------------- */

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_FILE) {
            return;
        }
        Uri[] result = null;
        if (resultCode == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int n = data.getClipData().getItemCount();
                result = new Uri[n];
                for (int i = 0; i < n; i++) {
                    result[i] = data.getClipData().getItemAt(i).getUri();
                }
            } else if (data.getData() != null) {
                result = new Uri[]{data.getData()};
            }
        }
        ValueCallback<Uri[]> cb = pendingFileCallback;
        pendingFileCallback = null;
        if (cb != null) {
            cb.onReceiveValue(result);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        // لا خطوة معلّقة: الحفظ في التنزيلات يُجرَّب، وإن مُنع الإذن يقع على المشاركة
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) {
            web.onResume();
        }
    }

    @Override
    protected void onPause() {
        if (web != null) {
            web.onPause();
        }
        super.onPause();
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) {
            web.goBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && web != null && web.canGoBack()) {
            web.goBack();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.removeJavascriptInterface("AndroidDownload");
            web.destroy();
        }
        super.onDestroy();
    }
}
