package org.tsukiweb.android;

import java.io.*;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

final class MediaImport {
    private static final String[] ROOTS = {
        "remake-assets/", "remake-config/", "remake-voice/", "bilingual/", "static/jp/",
        "res/flowchart-spritesheets/"
    };

    static File unpack(InputStream source, File storage) throws IOException {
        File folder = new File(storage, "media-" + UUID.randomUUID());
        if (!folder.mkdir()) throw new IOException("无法创建资源目录");
        boolean complete = false;
        try (ZipInputStream zip = new ZipInputStream(new BufferedInputStream(source))) {
            byte[] buffer = new byte[64 * 1024];
            for (ZipEntry entry; (entry = zip.getNextEntry()) != null; ) {
                String path = mediaPath(entry.getName());
                if (entry.isDirectory() || path == null || !LocalServer.safePath(path)) continue;
                File destination = new File(folder, path);
                File parent = destination.getParentFile();
                if (!parent.isDirectory() && !parent.mkdirs()) throw new IOException("无法创建资源子目录");
                try (OutputStream output = new FileOutputStream(destination)) {
                    for (int count; (count = zip.read(buffer)) != -1; ) {
                        output.write(buffer, 0, count);
                    }
                }
            }
            if (!new File(folder, "remake-assets").isDirectory()
                    || !new File(folder, "remake-config").isDirectory()) {
                throw new IOException("ZIP 中缺少 remake-assets 或 remake-config");
            }
            complete = true;
            return folder;
        } finally {
            if (!complete) delete(folder);
        }
    }

    private static String mediaPath(String path) {
        for (String root : ROOTS) {
            if (path.startsWith(root)) return path;
            int offset = path.indexOf("/" + root);
            if (offset >= 0) return path.substring(offset + 1);
        }
        return null;
    }

    static void delete(File file) {
        if (file == null) return;
        File[] children = file.listFiles();
        if (children != null) {
            for (File child : children) delete(child);
        }
        file.delete();
    }
}
