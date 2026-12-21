param(
    [Parameter(Mandatory=$true)]
    [string]$AppDir,
    [int]$Port = 18888,
    [string]$SavesDir = "",
    [switch]$Lan,
    [switch]$NoOpen
)

$ErrorActionPreference = "Stop"

try {
    $resolvedApp = [System.IO.Path]::GetFullPath($AppDir)
    $indexCheck = [System.IO.Path]::Combine($resolvedApp, "index.html")
    if (-not [System.IO.File]::Exists($indexCheck)) {
        throw ("找不到 app\index.html (" + $resolvedApp + ")，请先将整个压缩包完整解压到文件夹后再运行，切勿在压缩软件内直接双击！")
    }
    $logicCheck = [System.IO.Path]::Combine([System.IO.Path]::Combine($resolvedApp, "static"), "logic.txt")
    if (-not [System.IO.File]::Exists($logicCheck)) {
        throw ("缺少核心剧本文件 app\static\logic.txt！您可能只下载了约 1.4 MB 的增量补丁包(Patch.zip)，尚未下载 1.3 GB 完整整合包(Portable.zip)。请先下载并解压完整包，再将补丁覆盖解压到完整包根目录！")
    }
    $remakeCheck = [System.IO.Path]::Combine([System.IO.Path]::Combine($resolvedApp, "remake-assets"), "remake_index.json")
    $voiceCheck = [System.IO.Path]::Combine([System.IO.Path]::Combine($resolvedApp, "remake-voice"), "voice_manifest.json")
    if ((-not [System.IO.File]::Exists($remakeCheck)) -or (-not [System.IO.File]::Exists($voiceCheck))) {
        Write-Host "[警告] 检测到离线图片或语音目录不完整 (app\remake-assets 或 app\remake-voice 缺失)！" -ForegroundColor Yellow
        Write-Host "  如果您看到无图无语音，请确认已完整解压 1.3 GB 的 Portable.zip（非仓库源码 ZIP 或解压中断）。" -ForegroundColor Yellow
    }

    if ([string]::IsNullOrEmpty($SavesDir)) {
        $parentDir = [System.IO.Directory]::GetParent($resolvedApp)
        if ($parentDir -ne $null) {
            $resolvedSaves = [System.IO.Path]::Combine($parentDir.FullName, "saves")
        } else {
            $resolvedSaves = [System.IO.Path]::Combine($resolvedApp, "saves")
        }
    } else {
        $resolvedSaves = [System.IO.Path]::GetFullPath($SavesDir)
    }

    # Check if port 18888 is already in use and distinguish our own server vs another app via /api/ping
    $portOpen = $false
    $isOwnServer = $false
    try {
        $tcp = New-Object System.Net.Sockets.TcpClient
        $iar = $tcp.BeginConnect("127.0.0.1", $Port, $null, $null)
        if ($iar.AsyncWaitHandle.WaitOne(250, $false) -and $tcp.Connected) {
            $portOpen = $true
            try {
                $tcp.ReceiveTimeout = 500
                $tcp.SendTimeout = 500
                $ns = $tcp.GetStream()
                $probe = [System.Text.Encoding]::ASCII.GetBytes("GET /api/ping HTTP/1.0`r`nHost: 127.0.0.1`r`nConnection: close`r`n`r`n")
                $ns.Write($probe, 0, $probe.Length)
                $buf = New-Object byte[] 512
                $n = $ns.Read($buf, 0, $buf.Length)
                if ($n -gt 0) {
                    $respTxt = [System.Text.Encoding]::UTF8.GetString($buf, 0, $n)
                    if ($respTxt.IndexOf("tsukiLocalServer", [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
                        $isOwnServer = $true
                    }
                }
            } catch { }
        }
        $tcp.Close()
    } catch {
        $portOpen = $false
    }

    $url = "http://127.0.0.1:$Port/"
    if ($portOpen) {
        if (-not $isOwnServer) {
            throw ("本机端口 $Port 已被其他程序占用（非月姬本地服务）。请先关闭占用 $Port 端口的软件后再重试。")
        }
        if ($Lan) {
            Write-Host "[月姬 · 重制版] 检测到端口 $Port 已被本机普通单机服务占用。" -ForegroundColor Yellow
            Write-Host "  请先关闭已打开的普通游戏黑窗，再重新双击「手机局域网游玩.bat」！" -ForegroundColor Yellow
            [Environment]::Exit(0)
        }
        Write-Host "[月姬 · 重制版] 检测到本地服务已在 $url 运行，正在打开游戏页面..." -ForegroundColor Cyan
        if (-not $NoOpen) {
            try { Start-Process $url } catch { Write-Host "请手动用浏览器打开: $url" -ForegroundColor Yellow }
        }
        [Environment]::Exit(0)
    }

    # Pure C# 2.0 / .NET 2.0 compatible high-performance HTTP/1.1 Keep-Alive server + atomic local disk saves
    # Works on Windows 7 PowerShell 2.0 through Windows 11 PowerShell 5.1 with zero external deps
    $csharp = @"
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;

public sealed class TsukiLocalHttpServer {
    private const int MAX_SAVE_BYTES = 16777216;
    private const int GZIP_MIN_BYTES = 1024;
    private const int GZIP_MAX_BYTES = 2097152;
    private const int GZIP_CACHE_MAX = 48;
    private readonly string _root;
    private readonly string _savesDir;
    private readonly int _port;
    private readonly TcpListener _listener;
    private readonly object _saveLock = new object();
    private readonly object _gzipLock = new object();
    private readonly Dictionary<string, byte[]> _gzipCache = new Dictionary<string, byte[]>(StringComparer.Ordinal);
    private readonly LinkedList<string> _gzipOrder = new LinkedList<string>();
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

    public TsukiLocalHttpServer(string rootDir, int port, bool allowLan, string savesDir) {
        _root = Path.GetFullPath(rootDir).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        if (string.IsNullOrEmpty(savesDir)) {
            DirectoryInfo parent = Directory.GetParent(_root);
            _savesDir = parent != null ? Path.Combine(parent.FullName, "saves") : Path.Combine(_root, "saves");
        } else {
            _savesDir = Path.GetFullPath(savesDir);
        }
        _port = port;
        _listener = new TcpListener(allowLan ? IPAddress.Any : IPAddress.Loopback, port);
    }

    public void Start() {
        int minW, minIo;
        ThreadPool.GetMinThreads(out minW, out minIo);
        if (minW < 32) {
            ThreadPool.SetMinThreads(32, minIo);
        }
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
                    string expectHeader = null;
                    string acceptEncoding = null;
                    long contentLength = -1;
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
                            } else if (k.Equals("Content-Length", StringComparison.OrdinalIgnoreCase)) {
                                long parsedLen;
                                if (long.TryParse(v, out parsedLen) && parsedLen >= 0) contentLength = parsedLen;
                            } else if (k.Equals("Expect", StringComparison.OrdinalIgnoreCase)) {
                                expectHeader = v;
                            } else if (k.Equals("Accept-Encoding", StringComparison.OrdinalIgnoreCase)) {
                                acceptEncoding = v;
                            }
                        }
                    }

                    bool isHttp10 = httpVer == "HTTP/1.0";
                    bool clientClose = (connHeader != null && connHeader.IndexOf("close", StringComparison.OrdinalIgnoreCase) >= 0)
                        || (isHttp10 && (connHeader == null || connHeader.IndexOf("keep-alive", StringComparison.OrdinalIgnoreCase) < 0));
                    bool keepAlive = !clientClose && (reqCount + 1 < 120);

                    int qIdx = rawTarget.IndexOf('?');
                    string pathPart = qIdx >= 0 ? rawTarget.Substring(0, qIdx) : rawTarget;

                    if (pathPart.Equals("/api/ping", StringComparison.OrdinalIgnoreCase)) {
                        if (method == "GET" || method == "HEAD") {
                            byte[] pingResp = Encoding.UTF8.GetBytes("{\"ok\":1,\"tsukiLocalServer\":1}");
                            WriteJsonHeader(stream, 200, "OK", pingResp.Length, keepAlive);
                            if (method != "HEAD") stream.Write(pingResp, 0, pingResp.Length);
                            if (!keepAlive) break;
                            continue;
                        }
                        WriteSimple(stream, 405, "Method Not Allowed", "Method Not Allowed", false, false);
                        break;
                    }

                    if (pathPart.Equals("/api/local-save", StringComparison.OrdinalIgnoreCase)) {
                        if (!HandleLocalSaveApi(stream, method, contentLength, expectHeader, rxBuf, ref rxPos, ref rxLen, keepAlive)) {
                            break;
                        }
                        if (!keepAlive) break;
                        continue;
                    }

                    if (method != "GET" && method != "HEAD") {
                        // Drain small unread request body before closing so Winsock sends FIN instead of TCP RST
                        if (contentLength > 0 && contentLength <= 65536) {
                            ReadExactBodyBuffered(stream, rxBuf, ref rxPos, ref rxLen, (int)contentLength);
                        }
                        WriteSimple(stream, 405, "Method Not Allowed", "Method Not Allowed", method == "HEAD", false);
                        try { client.Client.Shutdown(SocketShutdown.Send); } catch { }
                        break;
                    }

                    if (pathPart == "/api/fonts") {
                        byte[] fontBody = ListFonts(rawTarget == "/api/fonts?versions=1");
                        WriteJsonHeader(stream, 200, "OK", fontBody.Length, keepAlive);
                        if (method != "HEAD") stream.Write(fontBody, 0, fontBody.Length);
                        if (!keepAlive) break;
                        continue;
                    }

                    string decoded;
                    try { decoded = Uri.UnescapeDataString(pathPart); }
                    catch { decoded = pathPart; }

                    string rel = decoded.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
                    if (string.IsNullOrEmpty(rel)) rel = "index.html";

                    string candidate;
                    try {
                        candidate = Path.GetFullPath(Path.Combine(_root, rel));
                    } catch {
                        WriteSimple(stream, 400, "Bad Request", "Bad Request", method == "HEAD", false);
                        break;
                    }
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

                    if (!ServeFile(stream, candidate, qIdx < 0 ? "" : rawTarget.Substring(qIdx + 1), method == "HEAD", rangeHeader, ifNoneMatch, acceptEncoding, keepAlive)) {
                        break;
                    }
                    if (!keepAlive) break;
                }
            } catch {
                // ignore aborted or idle-timed-out client connections
            }
        }
    }

    private static string EscapeJsonString(string s) {
        StringBuilder sb = new StringBuilder(s.Length + 2);
        sb.Append('"');
        for (int i = 0; i < s.Length; i++) {
            char c = s[i];
            if (c == '"' || c == '\\') { sb.Append('\\'); sb.Append(c); }
            else if (c < 0x20) { sb.Append("\\u"); sb.Append(((int)c).ToString("x4")); }
            else sb.Append(c);
        }
        sb.Append('"');
        return sb.ToString();
    }

    private byte[] ListFonts(bool versions) {
        List<string> names = new List<string>();
        DirectoryInfo dir = new DirectoryInfo(Path.Combine(_root, "fonts"));
        try {
            if (dir.Exists && (dir.Attributes & FileAttributes.ReparsePoint) == 0) {
                foreach (FileInfo file in dir.GetFiles()) {
                    if (!file.Name.StartsWith(".") && (file.Attributes & FileAttributes.ReparsePoint) == 0 &&
                        (file.Extension.Equals(".woff2", StringComparison.OrdinalIgnoreCase) ||
                         file.Name.EndsWith(".font.json", StringComparison.OrdinalIgnoreCase))) {
                        string name = EscapeJsonString(file.Name);
                        names.Add(versions ? "[" + name + ",\"" + FontVersion(file) + "\"]" : name);
                    }
                }
            }
        } catch (IOException) { }
          catch (UnauthorizedAccessException) { }
        names.Sort(StringComparer.Ordinal);
        return Encoding.UTF8.GetBytes("[" + String.Join(",", names.ToArray()) + "]");
    }

    private bool HandleLocalSaveApi(
        NetworkStream stream,
        string method,
        long contentLength,
        string expectHeader,
        byte[] rxBuf,
        ref int rxPos,
        ref int rxLen,
        bool keepAlive
    ) {
        string mainPath = Path.Combine(_savesDir, "tsukihime_autosave.thfull");
        string bakPath = Path.Combine(_savesDir, "tsukihime_autosave.thfull.bak");
        string tmpPath = Path.Combine(_savesDir, "tsukihime_autosave.thfull.tmp");
        string erasedPath = Path.Combine(_savesDir, "tsukihime_autosave.thfull.erased.bak");

        if (method == "OPTIONS") {
            string hdr =
                "HTTP/1.1 204 No Content\r\n" +
                "Allow: GET, HEAD, POST, DELETE, OPTIONS\r\n" +
                "X-Tsuki-Local-Save: 1\r\n" +
                "Content-Length: 0\r\n" +
                "Connection: " + (keepAlive ? "keep-alive" : "close") + "\r\n" +
                (keepAlive ? "Keep-Alive: timeout=15, max=120\r\n" : "") + "\r\n";
            byte[] hb = Encoding.ASCII.GetBytes(hdr);
            stream.Write(hb, 0, hb.Length);
            return true;
        }

        if (method == "GET" || method == "HEAD") {
            byte[] fileBytes = null;
            string source = null;
            lock (_saveLock) {
                fileBytes = TryReadValidJsonFile(mainPath);
                if (fileBytes != null) {
                    source = "primary";
                } else {
                    fileBytes = TryReadValidJsonFile(bakPath);
                    if (fileBytes != null) source = "backup";
                }
            }
            if (fileBytes != null && source != null) {
                byte[] prefix = Encoding.UTF8.GetBytes("{\"tsukiLocalSave\":1,\"exists\":true,\"source\":\"" + source + "\",\"data\":");
                byte[] suffix = Encoding.UTF8.GetBytes("}");
                int total = prefix.Length + fileBytes.Length + suffix.Length;
                WriteJsonHeader(stream, 200, "OK", total, keepAlive);
                if (method != "HEAD") {
                    stream.Write(prefix, 0, prefix.Length);
                    stream.Write(fileBytes, 0, fileBytes.Length);
                    stream.Write(suffix, 0, suffix.Length);
                }
            } else {
                byte[] resp = Encoding.UTF8.GetBytes("{\"tsukiLocalSave\":1,\"exists\":false}");
                WriteJsonHeader(stream, 200, "OK", resp.Length, keepAlive);
                if (method != "HEAD") stream.Write(resp, 0, resp.Length);
            }
            return true;
        }

        if (method == "POST") {
            if (contentLength <= 0) {
                WriteJsonBody(stream, 400, "Bad Request", "{\"tsukiLocalSave\":1,\"ok\":false,\"error\":\"missing_body\"}", false);
                return false;
            }
            if (contentLength > MAX_SAVE_BYTES) {
                WriteJsonBody(stream, 413, "Payload Too Large", "{\"tsukiLocalSave\":1,\"ok\":false,\"error\":\"too_large\"}", false);
                return false;
            }
            if (expectHeader != null && expectHeader.IndexOf("100-continue", StringComparison.OrdinalIgnoreCase) >= 0) {
                byte[] cont = Encoding.ASCII.GetBytes("HTTP/1.1 100 Continue\r\n\r\n");
                stream.Write(cont, 0, cont.Length);
            }
            byte[] body = ReadExactBodyBuffered(stream, rxBuf, ref rxPos, ref rxLen, (int)contentLength);
            if (body == null) return false;

            if (!IsValidSavePayload(body)) {
                WriteJsonBody(stream, 400, "Bad Request", "{\"tsukiLocalSave\":1,\"ok\":false,\"error\":\"invalid_json\"}", keepAlive);
                return keepAlive;
            }

            try {
                lock (_saveLock) {
                    if (!Directory.Exists(_savesDir)) Directory.CreateDirectory(_savesDir);
                    using (FileStream fs = new FileStream(tmpPath, FileMode.Create, FileAccess.Write, FileShare.None)) {
                        fs.Write(body, 0, body.Length);
                        fs.Flush();
                    }
                    if (File.Exists(mainPath)) {
                        try {
                            File.Replace(tmpPath, mainPath, bakPath, true);
                        } catch {
                            try { File.Copy(mainPath, bakPath, true); } catch { }
                            if (File.Exists(mainPath)) File.Delete(mainPath);
                            File.Move(tmpPath, mainPath);
                        }
                    } else {
                        File.Move(tmpPath, mainPath);
                    }
                }
                WriteJsonBody(stream, 200, "OK", "{\"tsukiLocalSave\":1,\"ok\":true,\"bytes\":" + body.Length + "}", keepAlive);
                return true;
            } catch {
                WriteJsonBody(stream, 500, "Internal Server Error", "{\"tsukiLocalSave\":1,\"ok\":false,\"error\":\"io_error\"}", keepAlive);
                return true;
            }
        }

        if (method == "DELETE") {
            try {
                lock (_saveLock) {
                    if (File.Exists(mainPath)) {
                        try { File.Copy(mainPath, erasedPath, true); } catch { }
                        File.Delete(mainPath);
                    }
                    if (File.Exists(bakPath)) {
                        File.Delete(bakPath);
                    }
                }
                WriteJsonBody(stream, 200, "OK", "{\"tsukiLocalSave\":1,\"ok\":true,\"cleared\":true}", keepAlive);
                return true;
            } catch {
                WriteJsonBody(stream, 500, "Internal Server Error", "{\"tsukiLocalSave\":1,\"ok\":false,\"error\":\"io_error\"}", keepAlive);
                return true;
            }
        }

        WriteSimple(stream, 405, "Method Not Allowed", "Method Not Allowed", false, false);
        return false;
    }

    private static byte[] TryReadValidJsonFile(string path) {
        try {
            if (!File.Exists(path)) return null;
            byte[] data = File.ReadAllBytes(path);
            if (IsValidSavePayload(data)) return data;
        } catch {
            // ignore unreadable/corrupt file
        }
        return null;
    }

    private static bool IsValidSavePayload(byte[] data) {
        if (data == null || data.Length < 12) return false;
        try {
            string s = Encoding.UTF8.GetString(data).Trim();
            return s.Length >= 12
                && s[0] == '{'
                && s[s.Length - 1] == '}'
                && s.IndexOf("\"settings\"", StringComparison.Ordinal) >= 0;
        } catch {
            return false;
        }
    }

    private static byte[] ReadExactBodyBuffered(NetworkStream stream, byte[] buf, ref int pos, ref int len, int targetLen) {
        byte[] outBuf = new byte[targetLen];
        int copied = 0;
        if (pos < len) {
            int avail = len - pos;
            int take = avail < targetLen ? avail : targetLen;
            Buffer.BlockCopy(buf, pos, outBuf, 0, take);
            pos += take;
            copied += take;
        }
        while (copied < targetLen) {
            int n = stream.Read(outBuf, copied, targetLen - copied);
            if (n <= 0) return null;
            copied += n;
        }
        return outBuf;
    }

    private static void WriteJsonHeader(NetworkStream stream, int code, string status, int contentLength, bool keepAlive) {
        string hdr =
            "HTTP/1.1 " + code + " " + status + "\r\n" +
            "Content-Type: application/json; charset=utf-8\r\n" +
            "Cache-Control: no-store, no-cache, must-revalidate\r\n" +
            "X-Tsuki-Local-Save: 1\r\n" +
            "Content-Length: " + contentLength + "\r\n" +
            "Connection: " + (keepAlive ? "keep-alive" : "close") + "\r\n" +
            (keepAlive ? "Keep-Alive: timeout=15, max=120\r\n" : "") + "\r\n";
        byte[] hb = Encoding.ASCII.GetBytes(hdr);
        stream.Write(hb, 0, hb.Length);
    }

    private static void WriteJsonBody(NetworkStream stream, int code, string status, string json, bool keepAlive) {
        byte[] bb = Encoding.UTF8.GetBytes(json);
        WriteJsonHeader(stream, code, status, bb.Length, keepAlive);
        if (bb.Length > 0) stream.Write(bb, 0, bb.Length);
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

    private static bool IsCompressibleExt(string extLow) {
        return extLow == ".html" || extLow == ".js" || extLow == ".mjs" ||
               extLow == ".css" || extLow == ".json" || extLow == ".txt" || extLow == ".svg";
    }

    private byte[] GetGzippedBytes(string filePath, long totalLen, long ticks) {
        string key = filePath + "|" + totalLen.ToString() + "|" + ticks.ToString();
        lock (_gzipLock) {
            byte[] cached;
            if (_gzipCache.TryGetValue(key, out cached)) {
                return cached;
            }
        }
        byte[] raw = File.ReadAllBytes(filePath);
        byte[] compressed;
        using (MemoryStream ms = new MemoryStream()) {
            using (GZipStream gz = new GZipStream(ms, CompressionMode.Compress, true)) {
                gz.Write(raw, 0, raw.Length);
            }
            compressed = ms.ToArray();
        }
        lock (_gzipLock) {
            if (!_gzipCache.ContainsKey(key)) {
                _gzipCache.Add(key, compressed);
                _gzipOrder.AddLast(key);
                while (_gzipOrder.Count > GZIP_CACHE_MAX) {
                    string oldest = _gzipOrder.First.Value;
                    _gzipOrder.RemoveFirst();
                    _gzipCache.Remove(oldest);
                }
            }
        }
        return compressed;
    }

    private static string FontVersion(FileInfo file) {
        return file.Length.ToString("x") + "-" + file.LastWriteTimeUtc.Ticks.ToString("x");
    }

    private bool ServeFile(NetworkStream stream, string filePath, string query, bool headOnly, string rangeHeader, string ifNoneMatch, string acceptEncoding, bool keepAlive) {
        FileInfo fi = new FileInfo(filePath);
        long totalLen = fi.Length;
        string ext = fi.Extension;
        string mime;
        if (!MimeTypes.TryGetValue(ext, out mime)) {
            mime = "application/octet-stream";
        }

        string fileNameLow = fi.Name.ToLowerInvariant();
        string extLow = ext.ToLowerInvariant();
        string fontRoot = Path.Combine(_root, "fonts");
        bool isFont = filePath.StartsWith(fontRoot + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase);
        bool isImmutable = !isFont &&
            (fileNameLow != "index.html" && fileNameLow != "manifest.json") &&
            (extLow == ".ogg" || extLow == ".m4a" || extLow == ".webm" || extLow == ".webp" ||
             extLow == ".png" || extLow == ".jpg" || extLow == ".jpeg" || extLow == ".svg" ||
             extLow == ".woff2" || extLow == ".wasm" || extLow == ".js" || extLow == ".css");
        string cacheCtrl = isImmutable ? "public, max-age=31536000, immutable" : "no-cache";
        if (extLow == ".woff2" && isFont) {
            bool shard = string.Equals(Path.GetDirectoryName(fi.DirectoryName), fontRoot, StringComparison.OrdinalIgnoreCase)
                && System.Text.RegularExpressions.Regex.IsMatch(fi.Name, "^[a-f0-9]{24}[.]woff2$");
            if (shard || query == "v=" + FontVersion(fi)) cacheCtrl = "private, max-age=31536000, immutable";
        }
        bool compressible = IsCompressibleExt(extLow);
        bool useGzip = compressible && totalLen >= GZIP_MIN_BYTES && totalLen <= GZIP_MAX_BYTES &&
            string.IsNullOrEmpty(rangeHeader) && acceptEncoding != null &&
            acceptEncoding.IndexOf("gzip", StringComparison.OrdinalIgnoreCase) >= 0;
        long ticks = fi.LastWriteTimeUtc.Ticks;
        string etag = "W/\"" + totalLen.ToString("x") + "-" + ticks.ToString("x") + (useGzip ? "-gz" : "") + "\"";

        if (!string.IsNullOrEmpty(ifNoneMatch) && string.IsNullOrEmpty(rangeHeader) && ifNoneMatch.IndexOf(etag, StringComparison.Ordinal) >= 0) {
            StringBuilder sb304 = new StringBuilder();
            sb304.Append("HTTP/1.1 304 Not Modified\r\n");
            sb304.Append("ETag: ").Append(etag).Append("\r\n");
            sb304.Append("Cache-Control: ").Append(cacheCtrl).Append("\r\n");
            if (compressible) sb304.Append("Vary: Accept-Encoding\r\n");
            sb304.Append("Connection: ").Append(keepAlive ? "keep-alive" : "close").Append("\r\n");
            if (keepAlive) sb304.Append("Keep-Alive: timeout=15, max=120\r\n");
            sb304.Append("\r\n");
            byte[] b304 = Encoding.ASCII.GetBytes(sb304.ToString());
            stream.Write(b304, 0, b304.Length);
            return true;
        }

        if (useGzip) {
            byte[] gzBytes = GetGzippedBytes(filePath, totalLen, ticks);
            StringBuilder sbGz = new StringBuilder();
            sbGz.Append("HTTP/1.1 200 OK\r\n");
            sbGz.Append("Content-Type: ").Append(mime).Append("\r\n");
            sbGz.Append("Content-Encoding: gzip\r\n");
            sbGz.Append("Vary: Accept-Encoding\r\n");
            sbGz.Append("ETag: ").Append(etag).Append("\r\n");
            sbGz.Append("Cache-Control: ").Append(cacheCtrl).Append("\r\n");
            sbGz.Append("Content-Length: ").Append(gzBytes.Length).Append("\r\n");
            sbGz.Append("Connection: ").Append(keepAlive ? "keep-alive" : "close").Append("\r\n");
            if (keepAlive) sbGz.Append("Keep-Alive: timeout=15, max=120\r\n");
            sbGz.Append("\r\n");
            byte[] gzHdr = Encoding.ASCII.GetBytes(sbGz.ToString());
            stream.Write(gzHdr, 0, gzHdr.Length);
            if (!headOnly && gzBytes.Length > 0) {
                stream.Write(gzBytes, 0, gzBytes.Length);
            }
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
        if (compressible) sb.Append("Vary: Accept-Encoding\r\n");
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

    $server = New-Object TsukiLocalHttpServer($resolvedApp, $Port, [bool]$Lan, $resolvedSaves)
    $server.Start()

    $lanIps = New-Object System.Collections.ArrayList
    if ($Lan) {
        try {
            $virtRe = [regex]"(?i)(virtual|hyper-v|vethernet|wsl|vmware|virtualbox|clash|mihomo|wintun|tap-windows|wireguard|zerotier|tailscale|radmin|bluetooth|docker|loopback|teredo|isatap)"
            $scored = New-Object System.Collections.ArrayList
            $nics = [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()
            foreach ($nic in $nics) {
                if ($nic.OperationalStatus -ne [System.Net.NetworkInformation.OperationalStatus]::Up) { continue }
                if ($nic.NetworkInterfaceType -eq [System.Net.NetworkInformation.NetworkInterfaceType]::Loopback) { continue }
                if ($nic.NetworkInterfaceType -eq [System.Net.NetworkInformation.NetworkInterfaceType]::Tunnel) { continue }
                $desc = ($nic.Name + " " + $nic.Description)
                if ($virtRe.IsMatch($desc)) { continue }
                $props = $nic.GetIPProperties()
                $hasGw = ($props.GatewayAddresses -ne $null -and $props.GatewayAddresses.Count -gt 0)
                foreach ($ua in $props.UnicastAddresses) {
                    $ip = $ua.Address
                    if ($ip.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork) { continue }
                    if ([System.Net.IPAddress]::IsLoopback($ip)) { continue }
                    $b = $ip.GetAddressBytes()
                    # Skip link-local 169.254.*, Clash/TUN fake-IP 198.18.0.0/15, CGNAT/Tailscale 100.64.0.0/10
                    if ($b[0] -eq 169 -and $b[1] -eq 254) { continue }
                    if ($b[0] -eq 198 -and ($b[1] -eq 18 -or $b[1] -eq 19)) { continue }
                    if ($b[0] -eq 100 -and $b[1] -ge 64 -and $b[1] -le 127) { continue }
                    $sIp = $ip.ToString()
                    $score = 0
                    if ($hasGw) { $score += 100 }
                    if ($nic.NetworkInterfaceType -eq [System.Net.NetworkInformation.NetworkInterfaceType]::Wireless80211) { $score += 20 }
                    elseif ($nic.NetworkInterfaceType -eq [System.Net.NetworkInformation.NetworkInterfaceType]::Ethernet) { $score += 15 }
                    if ($b[0] -eq 192 -and $b[1] -eq 168) { $score += 30 }
                    elseif ($b[0] -eq 10) { $score += 20 }
                    elseif ($b[0] -eq 172 -and $b[1] -ge 16 -and $b[1] -le 31) { $score += 10 }
                    $null = $scored.Add((New-Object PSObject -Property @{ Score = $score; Ip = $sIp }))
                }
            }
            if ($scored.Count -gt 0) {
                $sorted = $scored | Sort-Object -Property Score -Descending
                foreach ($item in $sorted) {
                    if (-not $lanIps.Contains($item.Ip)) {
                        $null = $lanIps.Add($item.Ip)
                    }
                }
            }
        } catch { }
        if ($lanIps.Count -eq 0) {
            try {
                $ips = [System.Net.Dns]::GetHostAddresses([System.Net.Dns]::GetHostName())
                foreach ($ip in $ips) {
                    if ($ip.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork -and -not [System.Net.IPAddress]::IsLoopback($ip)) {
                        $b = $ip.GetAddressBytes()
                        if ($b[0] -eq 169 -and $b[1] -eq 254) { continue }
                        if ($b[0] -eq 198 -and ($b[1] -eq 18 -or $b[1] -eq 19)) { continue }
                        if ($b[0] -eq 100 -and $b[1] -ge 64 -and $b[1] -le 127) { continue }
                        $sIp = $ip.ToString()
                        if (-not $lanIps.Contains($sIp)) { $null = $lanIps.Add($sIp) }
                    }
                }
            } catch { }
        }
    }

    Write-Host "==========================================================" -ForegroundColor Cyan
    Write-Host "  月姬 · 重制版 (全年龄本地离线版 v1.9.9 · 自动存档 + Gzip + Keep-Alive) 已启动" -ForegroundColor White
    Write-Host "  本机访问地址: $url" -ForegroundColor Green
    if ($Lan) {
        if ($lanIps.Count -gt 0) {
            Write-Host "  手机/平板局域网地址: http://$($lanIps[0]):$Port/" -ForegroundColor Yellow
            if ($lanIps.Count -gt 1) {
                for ($k = 1; $k -lt [Math]::Min($lanIps.Count, 3); $k++) {
                    Write-Host "  备用局域网地址 #$($k): http://$($lanIps[$k]):$Port/" -ForegroundColor Yellow
                }
            }
        } else {
            Write-Host "  局域网模式已开启: 请查看本机局域网 IP 并访问 http://<本机IP>:$Port/" -ForegroundColor Yellow
        }
        Write-Host "  手机与电脑连接同一 Wi-Fi，用 Safari / Chrome 打开上方地址即可零占用秒玩！" -ForegroundColor Gray
        Write-Host "  (若 Windows 防火墙弹窗，请勾选「专用网络」并点击「允许访问」；已自动过滤 Clash/WSL 虚拟网卡)" -ForegroundColor Gray
    }
    Write-Host "  本地自动存档: $resolvedSaves\tsukihime_autosave.thfull (电脑/手机局域网自动互通)" -ForegroundColor Green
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
