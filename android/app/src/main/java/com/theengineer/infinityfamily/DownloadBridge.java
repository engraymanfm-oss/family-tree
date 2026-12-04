package com.theengineer.infinityfamily;

import android.content.Context;
import android.util.Base64;
import android.webkit.JavascriptInterface;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * جسر التنزيل بين الصفحة والتطبيق.
 *
 * تصدير الشجرة في الموقع (JSON / PNG / JPG / PDF / SVG) يبني الملف في المتصفح
 * عبر روابط blob: — وWebView لا يستطيع تنزيلها. فتمرّر الصفحة الملف إلى هنا
 * على قطع Base64 صغيرة (begin → chunk × n → finish) فيُكتب على الجهاز ويُحفظ
 * في «التنزيلات/Infinity Family». القطع تمنع تجاوز حدود تمرير النصوص الطويلة.
 */
public class DownloadBridge {

    /** ما يرجع إلى الواجهة بعد انتهاء التنزيل. */
    public interface Host {
        void onDownloadSaved(FileSaver.Result result);

        void onDownloadFailed(String reason);
    }

    private static final long MAX_BYTES = 80L * 1024 * 1024;

    private final Context context;
    private final Host host;
    private final Map<String, Pending> pending = new LinkedHashMap<>();

    private static final class Pending {
        final String name;
        final String mime;
        final File temp;
        final OutputStream out;
        long bytes;

        Pending(String name, String mime, File temp, OutputStream out) {
            this.name = name;
            this.mime = mime;
            this.temp = temp;
            this.out = out;
        }
    }

    public DownloadBridge(Context context, Host host) {
        this.context = context.getApplicationContext();
        this.host = host;
    }

    /** يبدأ تنزيلًا ويعيد رمزًا يُمرَّر مع كل قطعة. */
    @JavascriptInterface
    public String begin(String name, String mime) {
        try {
            String token = UUID.randomUUID().toString();
            File dir = new File(context.getCacheDir(), "incoming");
            if (!dir.exists()) {
                dir.mkdirs();
            }
            File temp = new File(dir, token + ".part");
            OutputStream out = new FileOutputStream(temp);
            synchronized (pending) {
                pending.put(token, new Pending(name, mime, temp, out));
            }
            return token;
        } catch (Exception e) {
            return "";
        }
    }

    /** قطعة Base64 من الملف. */
    @JavascriptInterface
    public boolean chunk(String token, String base64) {
        Pending p;
        synchronized (pending) {
            p = pending.get(token);
        }
        if (p == null || base64 == null) {
            return false;
        }
        try {
            byte[] data = Base64.decode(base64, Base64.DEFAULT);
            if (p.bytes + data.length > MAX_BYTES) {
                abort(token);
                notifyFailed("الملف أكبر من الحد المسموح");
                return false;
            }
            p.out.write(data);
            p.bytes += data.length;
            return true;
        } catch (Exception e) {
            abort(token);
            return false;
        }
    }

    /** إغلاق الملف وحفظه في التنزيلات. */
    @JavascriptInterface
    public boolean finish(String token) {
        Pending p;
        synchronized (pending) {
            p = pending.remove(token);
        }
        if (p == null) {
            return false;
        }
        try {
            p.out.flush();
            p.out.close();
            if (p.bytes <= 0) {
                p.temp.delete();
                notifyFailed("الملف فاضي");
                return false;
            }
            FileSaver.Result r = FileSaver.save(context, p.temp, p.name, p.mime);
            p.temp.delete();
            if (r == null) {
                notifyFailed("تعذّر حفظ الملف");
                return false;
            }
            host.onDownloadSaved(r);
            return true;
        } catch (Exception e) {
            p.temp.delete();
            notifyFailed("تعذّر حفظ الملف");
            return false;
        }
    }

    /** إلغاء تنزيل بدأ ولم يكتمل. */
    @JavascriptInterface
    public void abort(String token) {
        Pending p;
        synchronized (pending) {
            p = pending.remove(token);
        }
        if (p == null) {
            return;
        }
        try {
            p.out.close();
        } catch (Exception ignored) {
            // لا شيء
        }
        p.temp.delete();
    }

    private void notifyFailed(String reason) {
        if (host != null) {
            host.onDownloadFailed(reason);
        }
    }

    /** اسم ملف مقترح من ترويسة Content-Disposition. */
    static String nameFromDisposition(String disposition, String mime) {
        if (disposition != null) {
            String d = disposition;
            int i = d.toLowerCase(Locale.US).indexOf("filename=");
            if (i >= 0) {
                String n = d.substring(i + 9).trim();
                if (n.startsWith("\"")) {
                    int end = n.indexOf('"', 1);
                    n = end > 0 ? n.substring(1, end) : n.substring(1);
                } else {
                    int end = n.indexOf(';');
                    if (end > 0) {
                        n = n.substring(0, end);
                    }
                }
                n = n.trim();
                if (!n.isEmpty()) {
                    return n;
                }
            }
        }
        String ext = ".bin";
        if (mime != null) {
            if (mime.contains("json")) ext = ".json";
            else if (mime.contains("png")) ext = ".png";
            else if (mime.contains("jpeg")) ext = ".jpg";
            else if (mime.contains("pdf")) ext = ".pdf";
            else if (mime.contains("svg")) ext = ".svg";
        }
        return "family-tree-" + System.currentTimeMillis() + ext;
    }
}
