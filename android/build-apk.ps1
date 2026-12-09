param(
    [string]$AndroidSdk = $(if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA 'Android/Sdk' }),
    [string]$JavaHome = $(if ($env:JAVA_HOME) { $env:JAVA_HOME } else { Join-Path $env:ProgramFiles 'Android/Android Studio/jbr' }),
    [string]$BuildToolsVersion = '36.1.0',
    [string]$PortableZip,
    [switch]$SkipWebBuild
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot
$source = Join-Path $PSScriptRoot 'src/main'
$build = Join-Path $PSScriptRoot 'build'
$tools = Join-Path $AndroidSdk "build-tools/$BuildToolsVersion"
$platform = Join-Path $AndroidSdk 'platforms/android-36/android.jar'
$java = Join-Path $JavaHome 'bin'
if ($PortableZip) { $PortableZip = (Resolve-Path -LiteralPath $PortableZip).Path }

function Invoke-BuildTool([string]$Command, [string[]]$Arguments) {
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Command exited with code $LASTEXITCODE" }
}

foreach ($path in @($platform, "$tools/aapt2.exe", "$tools/apksigner.bat", "$java/javac.exe")) {
    if (!(Test-Path -LiteralPath $path)) { throw "Missing Android build prerequisite: $path" }
}

$previousJava = $env:JAVA_HOME
$env:JAVA_HOME = $JavaHome
Push-Location -LiteralPath $repo
try {
    if (!$SkipWebBuild) { Invoke-BuildTool 'npm.cmd' @('run', 'build') }
    if (!(Test-Path -LiteralPath 'dist/index.html')) { throw 'Missing dist/index.html' }
    $stage = Join-Path $build ([Guid]::NewGuid().ToString('N'))
    $assets = Join-Path $stage 'assets'
    $resources = Join-Path $stage 'res'
    $classes = Join-Path $stage 'classes'
    $dex = Join-Path $stage 'dex'
    New-Item -ItemType Directory -Force -Path $assets, "$resources/drawable", $classes, $dex | Out-Null
    $androidJar = Join-Path $stage 'android.jar'
    Copy-Item -LiteralPath $platform -Destination $androidJar
    Copy-Item -LiteralPath 'dist' -Destination "$assets/web" -Recurse
    if ($PortableZip) {
        $archive = [IO.Compression.ZipFile]::OpenRead($PortableZip)
        try {
            foreach ($entry in $archive.Entries) {
                if (!$entry.Name) { continue }
                $path = $entry.FullName.Replace('\', '/')
                $match = [regex]::Match($path, '(?:^|/)((?:remake-assets|remake-config|remake-voice|bilingual|static/jp|res/flowchart-spritesheets)/.+)$')
                if (!$match.Success) { continue }
                $relative = $match.Groups[1].Value
                if (($relative -split '/') -match '^(\.|\.\.|)$' -or $relative.Contains(':')) {
                    throw "Invalid media path in ZIP: $path"
                }
                $target = Join-Path "$assets/web" $relative
                if ([IO.File]::Exists($target)) { continue }
                [IO.Directory]::CreateDirectory((Split-Path $target)) | Out-Null
                [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $target)
            }
        } finally {
            $archive.Dispose()
        }
        foreach ($mediaFile in @('remake-assets/bg/ima_02.webp', 'static/jp/bgm/track09.webm')) {
            if (!(Test-Path -LiteralPath "$assets/web/$mediaFile" -PathType Leaf)) {
                throw "Portable media is missing $mediaFile"
            }
        }
        New-Item -ItemType File -Path "$assets/portable-media" | Out-Null
    }
    Copy-Item -LiteralPath "$source/res/xml" -Destination "$resources/xml" -Recurse
    Copy-Item -LiteralPath 'public/icons/icon_192.png' -Destination "$resources/drawable/game_icon.png"
    Invoke-BuildTool "$tools/aapt2.exe" @('compile', '--dir', $resources, '-o', "$stage/resources.zip")
    Invoke-BuildTool "$tools/aapt2.exe" @('link', '-o', "$stage/resources.apk", '-I', $androidJar,
        '--manifest', "$source/AndroidManifest.xml", "$stage/resources.zip")

    $sources = @(Get-ChildItem -LiteralPath "$source/java" -Filter '*.java' -Recurse |
        Select-Object -ExpandProperty FullName)
    Invoke-BuildTool "$java/javac.exe" (@('-encoding', 'UTF-8', '--release', '8', '-cp', $androidJar,
        '-d', $classes) + $sources)
    Invoke-BuildTool "$java/jar.exe" @('cf', "$stage/classes.jar", '-C', $classes, '.')
    Invoke-BuildTool "$tools/d8.bat" @('--min-api', '24', '--lib', $androidJar, '--output', $dex, "$stage/classes.jar")
    Invoke-BuildTool "$java/jar.exe" @('uf0', "$stage/resources.apk", '-C', $stage, 'assets',
        '-C', $dex, 'classes.dex')
    Invoke-BuildTool "$tools/zipalign.exe" @('-f', '4', "$stage/resources.apk", "$stage/aligned.apk")

    $key = Join-Path $build 'debug.keystore'
    if (!(Test-Path -LiteralPath $key)) {
        Invoke-BuildTool "$java/keytool.exe" @('-genkeypair', '-keystore', $key, '-storepass', 'android',
            '-keypass', 'android', '-alias', 'androiddebugkey', '-keyalg', 'RSA', '-keysize', '2048',
            '-validity', '10000', '-dname', 'CN=Android Debug,O=Android,C=US')
    }
    Invoke-BuildTool "$tools/apksigner.bat" @('sign', '--ks', $key, '--ks-pass', 'pass:android',
        '--out', "$stage/tsukiweb-all-ages.apk", "$stage/aligned.apk")
    Invoke-BuildTool "$tools/apksigner.bat" @('verify', '--verbose', "$stage/tsukiweb-all-ages.apk")
    $apkName = if ($PortableZip) { 'tsukiweb-all-ages-offline.apk' } else { 'tsukiweb-all-ages.apk' }
    $apk = Join-Path $build $apkName
    Move-Item -LiteralPath "$stage/tsukiweb-all-ages.apk" -Destination $apk -Force
    Write-Output $apk
} finally {
    try {
        if ($stage -and (Test-Path -LiteralPath $stage)) {
            $resolvedStage = (Resolve-Path -LiteralPath $stage).Path
            $resolvedBuild = (Resolve-Path -LiteralPath $build).Path
            if ((Split-Path $resolvedStage) -eq $resolvedBuild -and (Split-Path $resolvedStage -Leaf) -match '^[a-f0-9]{32}$') {
                Remove-Item -LiteralPath $resolvedStage -Recurse -Force
            }
        }
    } finally {
        Pop-Location
        $env:JAVA_HOME = $previousJava
    }
}
