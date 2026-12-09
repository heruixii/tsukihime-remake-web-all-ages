param(
    [Parameter(Mandatory=$true)]
    [string]$AppDir,
    [int]$Port = 18888,
    [switch]$Lan,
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
        if ($Lan) {
            Write-Host "[月姬 · 重制版] 检测到端口 $Port 已被本机服务占用。" -ForegroundColor Yellow
            Write-Host "  如果您刚才启动的是普通单机窗口，请先关闭旧的黑窗，再重新运行局域网启动脚本！" -ForegroundColor Yellow
            [Environment]::Exit(0)
        }
        Write-Host "[月姬 · 重制版] 检测到本地服务已在 $url 运行，正在打开游戏页面..." -ForegroundColor Cyan
        if (-not $NoOpen) {
            try { Start-Process $url } catch { Write-Host "请手动用浏览器打开: $url" -ForegroundColor Yellow }
        }
        [Environment]::Exit(0)
    }

    # Pure C# 2.0 / .NET 2.0 compatible high-performance HTTP/1.1 Keep-Alive server
    # Works on Windows 7 PowerShell 2.0 through Windows 11 PowerShell 5.1 with zero external deps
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

    public TsukiLocalHttpServer(string rootDir, int port, bool allowLan) {
        _root = Path.GetFullPath(rootDir).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        _port = port;
        _listener = new TcpListener(allowLan ? IPAddress.Any : IPAddress.Loopback, port);
    }

    public void Start() {
        _listener.Start(64);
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
            client.NoDelay = true;
            client.ReceiveTimeout = 15000;
            client.SendTimeout = 30000;
            try {
                NetworkStream stream = client.GetStream();
                byte[] rxBuf = new byte[8192];
                int rxPos = 0;
                int rxLen = 0;

                for (int reqCount = 0; _running && reqCount < 120; reqCount++) {
                    string headerBlock = ReadHeadersBuffered(stream, rxBuf, ref rxPos, ref rxLen);
                    if (string.IsNullOrEmpty(headerBlock)) break;

                    string[] lines = headerBlock.Split(new string[] { "\r\n" }, StringSplitOptions.None);
                    if (lines.Length == 0) break;

                    string[] reqParts = lines[0].Split(' ');
                    if (reqParts.Length < 2) break;
                    string method = reqParts[0].ToUpperInvariant();
                    string rawTarget = reqParts[1];
                    string httpVer = reqParts.Length >= 3 ? reqParts[2].ToUpperInvariant() : "HTTP/1.1";

                    string rangeHeader = null;
                    string ifNoneMatch = null;
                    string connHeader = null;
                    for (int i = 1; i < lines.Length; i++) {
                        int idx = lines[i].IndexOf(':');
                        if (idx > 0) {
                            string k = lines[i].Substring(0, idx).Trim();
                            string v = lines[i].Substring(idx + 1).Trim();
                            if (k.Equals("Range", StringComparison.OrdinalIgnoreCase)) {
                                rangeHeader = v;
                            } else if (k.Equals("If-None-Match", StringComparison.OrdinalIgnoreCase)) {
                                ifNoneMatch = v;
                            } else if (k.Equals("Connection", StringComparison.OrdinalIgnoreCase)) {
                                connHeader = v;
                            }
                        }
                    }

                    bool isHttp10 = httpVer == "HTTP/1.0";
                    bool clientClose = (connHeader != null && connHeader.IndexOf("close", StringComparison.OrdinalIgnoreCase) >= 0)
                        || (isHttp10 && (connHeader == null || connHeader.IndexOf("keep-alive", StringComparison.OrdinalIgnoreCase) < 0));
                    bool keepAlive = !clientClose && (reqCount + 1 < 120);

                    if (method != "GET" && method != "HEAD") {
                        WriteSimple(stream, 405, "Method Not Allowed", "Method Not Allowed", method == "HEAD", false);
                        break;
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
                        WriteSimple(stream, 403, "Forbidden", "Forbidden", method == "HEAD", keepAlive);
                        if (!keepAlive) break;
                        continue;
                    }

                    if (Directory.Exists(candidate)) {
                        candidate = Path.Combine(candidate, "index.html");
                    }

                    if (!File.Exists(candidate)) {
                        string extCheck = Path.GetExtension(decoded);
                        if (string.IsNullOrEmpty(extCheck)) {
                            candidate = Path.Combine(_root, "index.html");
                        } else {
                            WriteSimple(stream, 404, "Not Found", "Not Found", method == "HEAD", keepAlive);
                            if (!keepAlive) break;
                            continue;
                        }
                    }

                    if (!ServeFile(stream, candidate, method == "HEAD", rangeHeader, ifNoneMatch, keepAlive)) {
                        break;
                    }
                    if (!keepAlive) break;
                }
            } catch {
                // ignore aborted or idle-timed-out client connections
            }
        }
    }

    private static string ReadHeadersBuffered(NetworkStream stream, byte[] buf, ref int pos, ref int len) {
        if (pos > 0 && pos < len) {
            Buffer.BlockCopy(buf, pos, buf, 0, len - pos);
            len -= pos;
            pos = 0;
        } else if (pos >= len) {
            pos = 0;
            len = 0;
        }

        while (true) {
            if (len >= 4) {
                for (int i = 0; i <= len - 4; i++) {
                    if (buf[i] == 13 && buf[i + 1] == 10 && buf[i + 2] == 13 && buf[i + 3] == 10) {
                        string hdr = Encoding.ASCII.GetString(buf, 0, i);
                        pos = i + 4;
                        return hdr;
                    }
                }
            }
            if (len >= buf.Length) return null;
            int n = stream.Read(buf, len, buf.Length - len);
            if (n <= 0) return null;
            len += n;
        }
    }

    private static void WriteSimple(NetworkStream stream, int code, string status, string body, bool headOnly, bool keepAlive) {
        byte[] bodyBytes = Encoding.UTF8.GetBytes(body);
        string hdr =
            "HTTP/1.1 " + code + " " + status + "\r\n" +
            "Content-Type: text/plain; charset=utf-8\r\n" +
            "Content-Length: " + bodyBytes.Length + "\r\n" +
            "Connection: " + (keepAlive ? "keep-alive" : "close") + "\r\n" +
            (keepAlive ? "Keep-Alive: timeout=15, max=120\r\n" : "") + "\r\n";
        byte[] hdrBytes = Encoding.ASCII.GetBytes(hdr);
        stream.Write(hdrBytes, 0, hdrBytes.Length);
        if (!headOnly && bodyBytes.Length > 0) {
            stream.Write(bodyBytes, 0, bodyBytes.Length);
        }
    }

    private static bool ServeFile(NetworkStream stream, string filePath, bool headOnly, string rangeHeader, string ifNoneMatch, bool keepAlive) {
        FileInfo fi = new FileInfo(filePath);
        long totalLen = fi.Length;
        string ext = fi.Extension;
        string mime;
        if (!MimeTypes.TryGetValue(ext, out mime)) {
            mime = "application/octet-stream";
        }

        string fileNameLow = fi.Name.ToLowerInvariant();
        string extLow = ext.ToLowerInvariant();
        bool isImmutable = (fileNameLow != "index.html" && fileNameLow != "manifest.json") &&
            (extLow == ".ogg" || extLow == ".m4a" || extLow == ".webm" || extLow == ".webp" ||
             extLow == ".png" || extLow == ".jpg" || extLow == ".jpeg" || extLow == ".svg" ||
             extLow == ".woff2" || extLow == ".wasm" || extLow == ".js" || extLow == ".css");
        string cacheCtrl = isImmutable ? "public, max-age=31536000, immutable" : "no-cache";
        string etag = "W/\"" + totalLen.ToString("x") + "-" + fi.LastWriteTimeUtc.Ticks.ToString("x") + "\"";

        if (!string.IsNullOrEmpty(ifNoneMatch) && string.IsNullOrEmpty(rangeHeader) && ifNoneMatch.IndexOf(etag, StringComparison.Ordinal) >= 0) {
            StringBuilder sb304 = new StringBuilder();
            sb304.Append("HTTP/1.1 304 Not Modified\r\n");
            sb304.Append("ETag: ").Append(etag).Append("\r\n");
            sb304.Append("Cache-Control: ").Append(cacheCtrl).Append("\r\n");
            sb304.Append("Content-Length: 0\r\n");
            sb304.Append("Connection: ").Append(keepAlive ? "keep-alive" : "close").Append("\r\n");
            if (keepAlive) sb304.Append("Keep-Alive: timeout=15, max=120\r\n");
            sb304.Append("\r\n");
            byte[] b304 = Encoding.ASCII.GetBytes(sb304.ToString());
            stream.Write(b304, 0, b304.Length);
            return true;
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
                        "Content-Length: 0\r\n" +
                        "Connection: " + (keepAlive ? "keep-alive" : "close") + "\r\n\r\n";
                    byte[] b416 = Encoding.ASCII.GetBytes(hdr416);
                    stream.Write(b416, 0, b416.Length);
                    return true;
                }
            }
        }

        long sendLen = totalLen == 0 ? 0 : (end - start + 1);
        StringBuilder sb = new StringBuilder();
        sb.Append(isPartial ? "HTTP/1.1 206 Partial Content\r\n" : "HTTP/1.1 200 OK\r\n");
        sb.Append("Content-Type: ").Append(mime).Append("\r\n");
        sb.Append("Accept-Ranges: bytes\r\n");
        sb.Append("ETag: ").Append(etag).Append("\r\n");
        sb.Append("Cache-Control: ").Append(cacheCtrl).Append("\r\n");
        sb.Append("Content-Length: ").Append(sendLen).Append("\r\n");
        if (isPartial) {
            sb.Append("Content-Range: bytes ").Append(start).Append("-").Append(end).Append("/").Append(totalLen).Append("\r\n");
        }
        sb.Append("Connection: ").Append(keepAlive ? "keep-alive" : "close").Append("\r\n");
        if (keepAlive) sb.Append("Keep-Alive: timeout=15, max=120\r\n");
        sb.Append("\r\n");

        byte[] headerBytes = Encoding.ASCII.GetBytes(sb.ToString());
        stream.Write(headerBytes, 0, headerBytes.Length);

        if (headOnly || sendLen == 0) return true;

        using (FileStream fs = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite)) {
            if (start > 0) fs.Seek(start, SeekOrigin.Begin);
            byte[] buffer = new byte[262144];
            long remaining = sendLen;
            while (remaining > 0) {
                int toRead = (int)Math.Min(buffer.Length, remaining);
                int read = fs.Read(buffer, 0, toRead);
                if (read <= 0) return false;
                stream.Write(buffer, 0, read);
                remaining -= read;
            }
        }
        return true;
    }
}
"@

    if (-not ("TsukiLocalHttpServer" -as [type])) {
        Add-Type -TypeDefinition $csharp -Language CSharp
    }

    $server = New-Object TsukiLocalHttpServer($resolvedApp, $Port, [bool]$Lan)
    $server.Start()

    $lanIp = $null
    if ($Lan) {
        try {
            $ips = [System.Net.Dns]::GetHostAddresses([System.Net.Dns]::GetHostName())
            foreach ($ip in $ips) {
                if ($ip.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork -and -not [System.Net.IPAddress]::IsLoopback($ip)) {
                    $sIp = $ip.ToString()
                    if (-not $sIp.StartsWith("169.254.")) {
                        $lanIp = $sIp
                        break
                    }
                }
            }
        } catch { }
    }

    Write-Host "==========================================================" -ForegroundColor Cyan
    Write-Host "  月姬 · 重制版 (全年龄本地离线版 · HTTP/1.1 Keep-Alive) 已启动" -ForegroundColor White
    Write-Host "  本机访问地址: $url" -ForegroundColor Green
    if ($Lan) {
        if ($lanIp) {
            Write-Host "  手机/平板局域网地址: http://$($lanIp):$Port/" -ForegroundColor Yellow
        } else {
            Write-Host "  局域网模式已开启: 请查看本机局域网 IP 并访问 http://<本机IP>:$Port/" -ForegroundColor Yellow
        }
        Write-Host "  手机与电脑连接同一 Wi-Fi，用 Safari / Chrome 打开上方地址即可零占用秒玩！" -ForegroundColor Gray
        Write-Host "  (若 Windows 防火墙弹窗，请勾选「专用网络」并点击「允许访问」)" -ForegroundColor Gray
    }
    Write-Host "  固定端口说明: 请始终通过本脚本启动，以保留浏览器本地存档" -ForegroundColor Yellow
    Write-Host "  游玩期间请保持此窗口开启，关闭本窗口即可停止本地服务。" -ForegroundColor Gray
    Write-Host "  (Win7 用户请使用 Chrome 109 / Edge 109 / Firefox 115 ESR 打开)" -ForegroundColor Gray
    Write-Host "==========================================================" -ForegroundColor Cyan

    if (-not $NoOpen -and -not $Lan) {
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
