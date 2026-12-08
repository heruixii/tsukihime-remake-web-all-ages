param(
    [Parameter(Mandatory=$true)]
    [string]$AppDir,
    [int]$Port = 18888,
    [switch]$NoOpen
)

$ErrorActionPreference = "Stop"

try {
    $resolvedApp = [System.IO.Path]::GetFullPath($AppDir)
    $indexCheck = [System.IO.Path]::Combine($resolvedApp, "index.html")
    if (-not [System.IO.File]::Exists($indexCheck)) {
        throw ("Missing app\index.html under: " + $resolvedApp + " (please extract the full ZIP archive first)")
    }

    # Check if already running on fixed port 18888 (preserve single origin for persistent localStorage saves)
    $alreadyRunning = $false
    try {
        $tcp = New-Object System.Net.Sockets.TcpClient
        $iar = $tcp.BeginConnect("127.0.0.1", $Port, $null, $null)
        if ($iar.AsyncWaitHandle.WaitOne(250, $false) -and $tcp.Connected) {
            $alreadyRunning = $true
        }
        $tcp.Close()
    } catch {
        $alreadyRunning = $false
    }

    $url = "http://127.0.0.1:$Port/"
    if ($alreadyRunning) {
        Write-Host "[月姬 · 重制版] 检测到本地服务已在 $url 运行，正在打开游戏页面..." -ForegroundColor Cyan
        if (-not $NoOpen) {
            try { Start-Process $url } catch { Write-Host "请手动用浏览器打开: $url" -ForegroundColor Yellow }
        }
        [Environment]::Exit(0)
    }

    # Pure C# 2.0 / .NET 2.0 compatible HTTP server (works on Windows 7 PowerShell 2.0 through Windows 11 PowerShell 5.1)
    $csharp = @"
using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;

public sealed class TsukiLocalHttpServer {
    private readonly string _root;
    private readonly int _port;
    private readonly TcpListener _listener;
    private volatile bool _running;

    private static readonly Dictionary<string, string> MimeTypes;

    static TsukiLocalHttpServer() {
        MimeTypes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        MimeTypes.Add(".html", "text/html; charset=utf-8");
        MimeTypes.Add(".htm",  "text/html; charset=utf-8");
        MimeTypes.Add(".js",   "application/javascript; charset=utf-8");
        MimeTypes.Add(".mjs",  "application/javascript; charset=utf-8");
        MimeTypes.Add(".css",  "text/css; charset=utf-8");
        MimeTypes.Add(".json", "application/json; charset=utf-8");
        MimeTypes.Add(".txt",  "text/plain; charset=utf-8");
        MimeTypes.Add(".svg",  "image/svg+xml");
        MimeTypes.Add(".webp", "image/webp");
        MimeTypes.Add(".png",  "image/png");
        MimeTypes.Add(".jpg",  "image/jpeg");
        MimeTypes.Add(".jpeg", "image/jpeg");
        MimeTypes.Add(".gif",  "image/gif");
        MimeTypes.Add(".ico",  "image/x-icon");
        MimeTypes.Add(".woff", "font/woff");
        MimeTypes.Add(".woff2","font/woff2");
        MimeTypes.Add(".ogg",  "audio/ogg");
        MimeTypes.Add(".webm", "audio/webm");
        MimeTypes.Add(".m4a",  "audio/mp4");
        MimeTypes.Add(".mp3",  "audio/mpeg");
        MimeTypes.Add(".wav",  "audio/wav");
        MimeTypes.Add(".wasm", "application/wasm");
    }

    public TsukiLocalHttpServer(string rootDir, int port) {
        _root = Path.GetFullPath(rootDir).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        _port = port;
        _listener = new TcpListener(IPAddress.Loopback, port);
    }

    public void Start() {
        _listener.Start();
        _running = true;
    }

    public void ServeForever() {
        while (_running) {
            try {
                TcpClient client = _listener.AcceptTcpClient();
                ThreadPool.QueueUserWorkItem(new WaitCallback(HandleClientCallback), client);
            } catch (SocketException) {
                if (!_running) break;
            } catch (ObjectDisposedException) {
                break;
            }
        }
    }

    private void HandleClientCallback(object state) {
        HandleClient((TcpClient)state);
    }

    public void Stop() {
        _running = false;
        try { _listener.Stop(); } catch { }
    }

    private void HandleClient(TcpClient client) {
        using (client) {
            client.ReceiveTimeout = 10000;
            client.SendTimeout = 30000;
            try {
                NetworkStream stream = client.GetStream();
                string headerBlock = ReadHeaders(stream);
                if (string.IsNullOrEmpty(headerBlock)) return;

                string[] lines = headerBlock.Split(new string[] { "\r\n" }, StringSplitOptions.None);
                if (lines.Length == 0) return;

                string[] reqParts = lines[0].Split(' ');
                if (reqParts.Length < 2) return;
                string method = reqParts[0].ToUpperInvariant();
                string rawTarget = reqParts[1];

                if (method != "GET" && method != "HEAD") {
                    WriteSimple(stream, 405, "Method Not Allowed", "Method Not Allowed");
                    return;
                }

                string rangeHeader = null;
                for (int i = 1; i < lines.Length; i++) {
                    int idx = lines[i].IndexOf(':');
                    if (idx > 0) {
                        string k = lines[i].Substring(0, idx).Trim();
                        if (k.Equals("Range", StringComparison.OrdinalIgnoreCase)) {
                            rangeHeader = lines[i].Substring(idx + 1).Trim();
                        }
                    }
                }

                int qIdx = rawTarget.IndexOf('?');
                string pathPart = qIdx >= 0 ? rawTarget.Substring(0, qIdx) : rawTarget;
                string decoded;
                try { decoded = Uri.UnescapeDataString(pathPart); }
                catch { decoded = pathPart; }

                string rel = decoded.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
                if (string.IsNullOrEmpty(rel)) rel = "index.html";

                string candidate = Path.GetFullPath(Path.Combine(_root, rel));
                if (!candidate.StartsWith(_root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) &&
                    !candidate.Equals(_root, StringComparison.OrdinalIgnoreCase)) {
                    WriteSimple(stream, 403, "Forbidden", "Forbidden");
                    return;
                }

                if (Directory.Exists(candidate)) {
                    candidate = Path.Combine(candidate, "index.html");
                }

                if (!File.Exists(candidate)) {
                    string extCheck = Path.GetExtension(decoded);
                    if (string.IsNullOrEmpty(extCheck)) {
                        candidate = Path.Combine(_root, "index.html");
                    } else {
                        WriteSimple(stream, 404, "Not Found", "Not Found");
                        return;
                    }
                }

                ServeFile(stream, candidate, method == "HEAD", rangeHeader);
            } catch {
                // ignore aborted client connections
            }
        }
    }

    private static string ReadHeaders(NetworkStream stream) {
        byte[] buf = new byte[8192];
        int total = 0;
        while (total < buf.Length) {
            int n = stream.Read(buf, total, buf.Length - total);
            if (n <= 0) break;
            total += n;
            string s = Encoding.ASCII.GetString(buf, 0, total);
            int endIdx = s.IndexOf("\r\n\r\n", StringComparison.Ordinal);
            if (endIdx >= 0) {
                return s.Substring(0, endIdx);
            }
        }
        return null;
    }

    private static void WriteSimple(NetworkStream stream, int code, string status, string body) {
        byte[] bodyBytes = Encoding.UTF8.GetBytes(body);
        string hdr =
            "HTTP/1.1 " + code + " " + status + "\r\n" +
            "Content-Type: text/plain; charset=utf-8\r\n" +
            "Content-Length: " + bodyBytes.Length + "\r\n" +
            "Connection: close\r\n\r\n";
        byte[] hdrBytes = Encoding.ASCII.GetBytes(hdr);
        stream.Write(hdrBytes, 0, hdrBytes.Length);
        stream.Write(bodyBytes, 0, bodyBytes.Length);
    }

    private static void ServeFile(NetworkStream stream, string filePath, bool headOnly, string rangeHeader) {
        FileInfo fi = new FileInfo(filePath);
        long totalLen = fi.Length;
        string ext = fi.Extension;
        string mime;
        if (!MimeTypes.TryGetValue(ext, out mime)) {
            mime = "application/octet-stream";
        }

        long start = 0;
        long end = totalLen > 0 ? totalLen - 1 : 0;
        bool isPartial = false;

        if (!string.IsNullOrEmpty(rangeHeader) && totalLen > 0 && rangeHeader.StartsWith("bytes=", StringComparison.OrdinalIgnoreCase)) {
            string spec = rangeHeader.Substring(6).Split(',')[0].Trim();
            string[] parts = spec.Split('-');
            if (parts.Length == 2) {
                long s = 0, e = totalLen - 1;
                bool ok = true;
                if (parts[0].Length == 0 && parts[1].Length > 0) {
                    long suffix;
                    if (long.TryParse(parts[1], out suffix) && suffix > 0) {
                        s = Math.Max(0, totalLen - suffix);
                        e = totalLen - 1;
                    } else ok = false;
                } else {
                    if (!long.TryParse(parts[0], out s)) ok = false;
                    if (ok && parts[1].Length > 0) {
                        if (!long.TryParse(parts[1], out e)) ok = false;
                    }
                }
                if (ok && s >= 0 && s < totalLen) {
                    if (e >= totalLen) e = totalLen - 1;
                    if (s <= e) {
                        start = s;
                        end = e;
                        isPartial = true;
                    }
                } else {
                    string hdr416 =
                        "HTTP/1.1 416 Range Not Satisfiable\r\n" +
                        "Content-Range: bytes */" + totalLen + "\r\n" +
                        "Connection: close\r\n\r\n";
                    byte[] b416 = Encoding.ASCII.GetBytes(hdr416);
                    stream.Write(b416, 0, b416.Length);
                    return;
                }
            }
        }

        long sendLen = totalLen == 0 ? 0 : (end - start + 1);
        StringBuilder sb = new StringBuilder();
        sb.Append(isPartial ? "HTTP/1.1 206 Partial Content\r\n" : "HTTP/1.1 200 OK\r\n");
        sb.Append("Content-Type: ").Append(mime).Append("\r\n");
        sb.Append("Accept-Ranges: bytes\r\n");
        sb.Append("Cache-Control: no-cache\r\n");
        sb.Append("Content-Length: ").Append(sendLen).Append("\r\n");
        if (isPartial) {
            sb.Append("Content-Range: bytes ").Append(start).Append("-").Append(end).Append("/").Append(totalLen).Append("\r\n");
        }
        sb.Append("Connection: close\r\n\r\n");

        byte[] headerBytes = Encoding.ASCII.GetBytes(sb.ToString());
        stream.Write(headerBytes, 0, headerBytes.Length);

        if (headOnly || sendLen == 0) return;

        using (FileStream fs = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite)) {
            if (start > 0) fs.Seek(start, SeekOrigin.Begin);
            byte[] buffer = new byte[65536];
            long remaining = sendLen;
            while (remaining > 0) {
                int toRead = (int)Math.Min(buffer.Length, remaining);
                int read = fs.Read(buffer, 0, toRead);
                if (read <= 0) break;
                stream.Write(buffer, 0, read);
                remaining -= read;
            }
        }
    }
}
"@

    if (-not ("TsukiLocalHttpServer" -as [type])) {
        Add-Type -TypeDefinition $csharp -Language CSharp
    }

    $server = New-Object TsukiLocalHttpServer($resolvedApp, $Port)
    $server.Start()

    Write-Host "==========================================================" -ForegroundColor Cyan
    Write-Host "  月姬 · 重制版 (全年龄本地离线版) 已启动" -ForegroundColor White
    Write-Host "  本地访问地址: $url" -ForegroundColor Green
    Write-Host "  固定端口说明: 请始终通过本脚本启动，以保留浏览器本地存档" -ForegroundColor Yellow
    Write-Host "  游玩期间请保持此窗口开启，关闭本窗口即可停止本地服务。" -ForegroundColor Gray
    Write-Host "  (Win7 用户请使用 Chrome 109 / Edge 109 / Firefox 115 ESR 打开)" -ForegroundColor Gray
    Write-Host "==========================================================" -ForegroundColor Cyan

    if (-not $NoOpen) {
        try {
            Start-Process $url
        } catch {
            Write-Host "无法自动拉起默认浏览器，请手动在浏览器地址栏输入: $url" -ForegroundColor Yellow
        }
    }

    try {
        $server.ServeForever()
    } finally {
        $server.Stop()
    }
} catch {
    Write-Host ""
    Write-Host "[启动失败] $($_.Exception.Message)" -ForegroundColor Red
    if ($_.Exception.InnerException) {
        Write-Host "详细信息: $($_.Exception.InnerException.Message)" -ForegroundColor Red
    }
    [Environment]::Exit(1)
}
