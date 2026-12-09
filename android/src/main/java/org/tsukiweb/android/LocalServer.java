package org.tsukiweb.android;

import android.content.res.AssetFileDescriptor;
import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.MimeTypeMap;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.*;

final class LocalServer implements Closeable {
    static final int PORT = 18889;
    static final String HOST = "127.0.0.1";
    static final String ORIGIN = "http://" + HOST + ":" + PORT;
    private final ServerSocket listener = new ServerSocket();
    private final ExecutorService workers = new ThreadPoolExecutor(6, 6, 0, TimeUnit.SECONDS,
            new ArrayBlockingQueue<>(64));
    private final AssetManager assets;
    private volatile File media;

    LocalServer(AssetManager assets, File media) throws IOException {
        this.assets = assets;
        this.media = media;
        try {
            listener.setReuseAddress(true);
            listener.bind(new InetSocketAddress(HOST, PORT));
        } catch (IOException error) {
            listener.close();
            throw error;
        }
        new Thread(this::accept, "tsuki-http").start();
    }

    void setMedia(File directory) {
        media = directory;
    }

    private void accept() {
        while (!listener.isClosed()) {
            try {
                Socket socket = listener.accept();
                try {
                    workers.execute(() -> serve(socket));
                } catch (RejectedExecutionException error) {
                    socket.close();
                }
            } catch (IOException error) {
                close();
            }
        }
    }

    private void serve(Socket socket) {
        try (Socket connection = socket) {
            connection.setSoTimeout(3000);
            connection.setTcpNoDelay(true);
            InputStream input = new BufferedInputStream(connection.getInputStream());
            OutputStream output = new BufferedOutputStream(connection.getOutputStream());
            String[] request = line(input).split(" ", 3);
            if (request.length != 3) return;
            String host = "", range = "", accept = "";
            for (int i = 0; i < 64; i++) {
                String header = line(input);
                if (header.isEmpty()) break;
                int colon = header.indexOf(':');
                if (colon <= 0 || i == 63) return;
                String value = header.substring(colon + 1).trim();
                String name = header.substring(0, colon);
                if (name.equalsIgnoreCase("Host")) host = value;
                if (name.equalsIgnoreCase("Range")) range = value;
                if (name.equalsIgnoreCase("Accept")) accept = value;
            }
            if (!host.equals(HOST + ":" + PORT) || !request[1].startsWith("/")) {
                response(output, "400 Bad Request", 0, "");
                return;
            }
            boolean head = request[0].equals("HEAD");
            if (!head && !request[0].equals("GET")) {
                response(output, "405 Method Not Allowed", 0, "Allow: GET, HEAD\r\n");
                return;
            }
            String path = Uri.decode(request[1].split("\\?", 2)[0]).substring(1);
            if (path.isEmpty()) path = "index.html";
            if (!safePath(path)) {
                response(output, "404 Not Found", 0, "");
                return;
            }
            File directory = media;
            File file = directory == null ? null : new File(directory, path);
            if (file != null && file.isFile()) {
                try (InputStream data = new FileInputStream(file)) {
                    send(output, data, path, file.length(), range, head);
                }
                return;
            }

            AssetFileDescriptor descriptor;
            try {
                descriptor = assets.openFd("web/" + path);
            } catch (FileNotFoundException error) {
                if (!accept.contains("text/html") || path.substring(path.lastIndexOf('/') + 1).contains(".")) {
                    response(output, "404 Not Found", 0, "");
                    return;
                }
                path = "index.html";
                descriptor = assets.openFd("web/" + path);
            }
            try (AssetFileDescriptor asset = descriptor; InputStream data = asset.createInputStream()) {
                send(output, data, path, asset.getLength(), range, head);
            }
        } catch (IOException ignored) {
            // WebView can cancel an in-flight request when changing scenes.
        }
    }

    static boolean safePath(String path) {
        if (path.indexOf('\\') >= 0 || path.indexOf('\0') >= 0) return false;
        for (String segment : path.split("/", -1)) {
            if (segment.isEmpty() || segment.equals(".") || segment.equals("..")) return false;
        }
        return true;
    }

    private static String line(InputStream input) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        while (bytes.size() < 8192) {
            int value = input.read();
            if (value < 0) throw new EOFException();
            if (value == '\n') return bytes.toString("ISO-8859-1").trim();
            bytes.write(value);
        }
        throw new IOException("HTTP line too long");
    }

    private static void send(OutputStream output, InputStream data, String path, long size,
                             String range, boolean head) throws IOException {
        long start = 0;
        long end = size - 1;
        boolean partial = !head && range.matches("bytes=(?:[0-9]+-[0-9]*|-[0-9]+)");
        String headers = "Content-Type: " + mime(path) + "\r\nAccept-Ranges: bytes\r\n";
        if (partial) {
            String[] bounds = range.substring(6).split("-", -1);
            try {
                if (bounds[0].isEmpty()) {
                    start = Math.max(0, size - Long.parseLong(bounds[1]));
                } else {
                    start = Long.parseLong(bounds[0]);
                    if (!bounds[1].isEmpty()) end = Math.min(end, Long.parseLong(bounds[1]));
                }
            } catch (NumberFormatException error) {
                start = size;
            }
            if (start > end) {
                response(output, "416 Range Not Satisfiable", 0, "Content-Range: bytes */" + size + "\r\n");
                return;
            }
            headers += "Content-Range: bytes " + start + "-" + end + "/" + size + "\r\n";
            long remaining = start;
            while (remaining > 0) {
                long skipped = data.skip(remaining);
                if (skipped <= 0) throw new EOFException();
                remaining -= skipped;
            }
        }
        long length = end - start + 1;
        response(output, partial ? "206 Partial Content" : "200 OK", length, headers);
        if (head) return;
        byte[] buffer = new byte[64 * 1024];
        while (length > 0) {
            int count = data.read(buffer, 0, (int) Math.min(length, buffer.length));
            if (count < 0) break;
            output.write(buffer, 0, count);
            length -= count;
        }
        output.flush();
    }

    private static String mime(String path) {
        String extension = path.substring(path.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        switch (extension) {
            case "js": case "mjs": return "text/javascript";
            case "html": return "text/html; charset=utf-8";
            case "json": return "application/json; charset=utf-8";
            case "txt": return "text/plain; charset=utf-8";
            case "css": return "text/css";
            case "wasm": return "application/wasm";
            case "webm": return "video/webm";
            case "ogg": case "opus": return "audio/ogg";
            default:
                String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension);
                return type == null ? "application/octet-stream" : type;
        }
    }

    private static void response(OutputStream output, String status, long length, String headers)
            throws IOException {
        output.write(("HTTP/1.1 " + status + "\r\nContent-Length: " + length
                + "\r\nConnection: close\r\nX-Content-Type-Options: nosniff\r\n"
                + "Content-Security-Policy: frame-src 'none'; object-src 'none'; base-uri 'none'\r\n"
                + headers + "\r\n").getBytes(StandardCharsets.US_ASCII));
        output.flush();
    }

    @Override public void close() {
        try { listener.close(); } catch (IOException ignored) {}
        workers.shutdown();
    }
}
