package com.theengineer.infinityfamily;

import android.content.ContentValues;
import android.content.Context;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * حفظ ملفات التصدير على الجهاز: في «التنزيلات/Infinity Family» على أندرويد 10+
 * عبر MediaStore (بلا أي إذن)، وعلى الأقدم في المجلد العام نفسه؛ وإن تعذّر ذلك
 * (إذن مرفوض أو وسيط للقراءة فقط) يُحفظ في مساحة التطبيق ويُفتح للمشاركة.
 */
public final class FileSaver {

    public static final String FOLDER = "Infinity Family";

    private FileSaver() {
    }

    /** نتيجة الحفظ: إما مسار ظاهر في التنزيلات، أو Uri للمشاركة كبديل. */
    public static final class Result {
        public final String displayPath;   // "التنزيلات/Infinity Family/الاسم.png" أو null
        public final Uri shareUri;         // بديل حين تعذّر الحفظ العام
        public final String fileName;
        public final String mime;

        Result(String displayPath, Uri shareUri, String fileName, String mime) {
            this.displayPath = displayPath;
            this.shareUri = shareUri;
            this.fileName = fileName;
            this.mime = mime;
        }

        public boolean inDownloads() {
            return displayPath != null;
        }
    }

    public static Result save(Context ctx, File src, String name, String mime) {
        String safe = safeName(name, mime);
        String type = mime == null || mime.isEmpty() ? guessMime(safe) : mime;
        try {
            return toDownloads(ctx, src, safe, type);
        } catch (Exception e) {
            return toAppSpace(ctx, src, safe, type);
        }
    }

    /** أندرويد 10+: MediaStore.Downloads بلا إذن · أندرويد 9 وأقدم: المجلد العام بإذن الكتابة. */
    private static Result toDownloads(Context ctx, File src, String name, String mime) throws IOException {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + FOLDER);
            v.put(MediaStore.MediaColumns.IS_PENDING, 1);
            Uri uri = ctx.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            if (uri == null) {
                throw new IOException("mediastore-insert");
            }
            OutputStream os = null;
            try {
                os = ctx.getContentResolver().openOutputStream(uri);
                if (os == null) {
                    throw new IOException("mediastore-open");
                }
                copy(src, os);
            } finally {
                closeQuietly(os);
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.MediaColumns.IS_PENDING, 0);
            ctx.getContentResolver().update(uri, done, null, null);
            return new Result(Environment.DIRECTORY_DOWNLOADS + "/" + FOLDER + "/" + name, null, name, mime);
        }

        File pub = new File(Environment.getExternalStoragePublicDirectory(
                Environment.DIRECTORY_DOWNLOADS), FOLDER);
        if (!pub.exists() && !pub.mkdirs()) {
            throw new IOException("mkdirs");
        }
        File out = unique(pub, name);
        copyTo(src, out);
        MediaScannerConnection.scanFile(ctx, new String[]{out.getAbsolutePath()},
                new String[]{mime}, null);
        return new Result(Environment.DIRECTORY_DOWNLOADS + "/" + FOLDER + "/" + out.getName(),
                null, out.getName(), mime);
    }

    private static Result toAppSpace(Context ctx, File src, String name, String mime) {
        File dir = ExportProvider.dir(ctx);
        File out = unique(dir, name);
        try {
            copyTo(src, out);
            return new Result(null, ExportProvider.uriFor(ctx, out), out.getName(), mime);
        } catch (IOException e) {
            return null;
        }
    }

    private static File unique(File dir, String name) {
        File f = new File(dir, name);
        if (!f.exists()) {
            return f;
        }
        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name;
        String ext = dot > 0 ? name.substring(dot) : "";
        for (int i = 2; i < 1000; i++) {
            File c = new File(dir, base + " (" + i + ")" + ext);
            if (!c.exists()) {
                return c;
            }
        }
        return new File(dir, base + "-" + System.currentTimeMillis() + ext);
    }

    static void copy(File src, OutputStream os) throws IOException {
        InputStream in = new java.io.FileInputStream(src);
        try {
            copy(in, os);
        } finally {
            closeQuietly(in);
        }
    }

    private static void copyTo(File src, File dst) throws IOException {
        FileOutputStream os = new FileOutputStream(dst);
        try {
            copy(src, os);
        } finally {
            closeQuietly(os);
        }
    }

    private static void copy(InputStream in, OutputStream os) throws IOException {
        byte[] buf = new byte[64 * 1024];
        int n;
        while ((n = in.read(buf)) > 0) {
            os.write(buf, 0, n);
        }
        os.flush();
    }

    private static void closeQuietly(java.io.Closeable c) {
        if (c != null) {
            try {
                c.close();
            } catch (IOException ignored) {
                // لا شيء
            }
        }
    }

    /** اسم ملف آمن للأنظمة: بلا فواصل مسارات أو محارف تحكم، وله امتداد واضح. */
    public static String safeName(String name, String mime) {
        String n = name == null ? "" : name.trim();
        n = n.replaceAll("[\\\\/:*?\"<>|\\r\\n\\t]+", "-").replaceAll("\\s+", " ").trim();
        if (n.isEmpty()) {
            n = "family-tree-" + System.currentTimeMillis();
        }
        if (n.length() > 110) {
            String ext = "";
            int dot = n.lastIndexOf('.');
            if (dot > 0 && n.length() - dot <= 6) {
                ext = n.substring(dot);
                n = n.substring(0, dot);
            }
            n = n.substring(0, Math.max(1, 110 - ext.length())) + ext;
        }
        if (n.lastIndexOf('.') <= 0) {
            String ext = extFor(mime);
            if (ext != null) {
                n = n + ext;
            }
        }
        return n;
    }

    private static String extFor(String mime) {
        if (mime == null) return null;
        String m = mime.toLowerCase();
        if (m.contains("json")) return ".json";
        if (m.contains("png")) return ".png";
        if (m.contains("jpeg") || m.contains("jpg")) return ".jpg";
        if (m.contains("pdf")) return ".pdf";
        if (m.contains("svg")) return ".svg";
        return null;
    }

    private static String guessMime(String name) {
        String n = name.toLowerCase();
        if (n.endsWith(".json")) return "application/json";
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
        if (n.endsWith(".pdf")) return "application/pdf";
        if (n.endsWith(".svg")) return "image/svg+xml";
        return "application/octet-stream";
    }
}
