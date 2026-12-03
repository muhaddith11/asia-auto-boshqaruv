# Asia Auto Service - davomat skaneri
#
# Har daqiqada ishxona WiFi tarmog'ini tekshiradi va hozir ulangan qurilmalarni
# (MAC + IP) serverga yuboradi: /api/attendance/scan. Kim kimligi va boshliqqa
# xabar - serverda (boshqaruv paneli -> Xodimlar -> Davomat).
#
# Yuz terminali (Hikvision DS-K1T343MWX) bo'lsa: config.json dagi "face" ga
# terminal IP, login va parolini yozing - skaner har daqiqada terminalning
# so'nggi hodisalarini (kim qachon yuz ko'rsatdi) shu so'rov bilan yuboradi.
# Terminalda xodim raqami (Employee ID) = Xodimlar sahifasidagi ID.
#
# Sozlash: config.example.json dan config.json nusxa oling va "key" ga Davomat
# sahifasidagi "Skaner kaliti"ni qo'ying.
#
# Ishga tushirish:  powershell -ExecutionPolicy Bypass -File skaner.ps1
# Bir marta sinash: powershell -ExecutionPolicy Bypass -File skaner.ps1 -Once
# Kompyuter yoqilganda o'zi ishlashi uchun: ornatish.ps1

param([switch]$Once)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Dir     = Split-Path -Parent $MyInvocation.MyCommand.Path
$Config  = Get-Content (Join-Path $Dir 'config.json') -Raw | ConvertFrom-Json
$LogFile = Join-Path $Dir 'skaner.log'
$GatewayMac = ($Config.gatewayMac -replace '[^0-9a-fA-F]', '').ToLower()

function Log([string]$msg) {
    $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $msg"
    Write-Host $line
    if ((Test-Path $LogFile) -and (Get-Item $LogFile).Length -gt 1MB) {
        Move-Item $LogFile "$LogFile.old" -Force
    }
    Add-Content -Path $LogFile -Value $line -Encoding UTF8
}

# Ishxona tarmog'idamizmi? Router MAC manzili bo'yicha tekshiramiz -
# laptop uyga olib ketilsa, uydagi qurilmalar yuborilmasin.
function Get-WorkshopNetwork {
    $cfg = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } | Select-Object -First 1
    if (-not $cfg) { return $null }
    $gw = $cfg.IPv4DefaultGateway.NextHop
    $ip = ($cfg.IPv4Address | Select-Object -First 1).IPAddress
    $n = Get-NetNeighbor -AddressFamily IPv4 -IPAddress $gw -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $n) {
        # Router hali ARP jadvalida yo'q - bir marta ping qilib olamiz.
        $null = (New-Object System.Net.NetworkInformation.Ping).Send($gw, 1000)
        $n = Get-NetNeighbor -AddressFamily IPv4 -IPAddress $gw -ErrorAction SilentlyContinue | Select-Object -First 1
    }
    if (-not $n) { return $null }
    $mac = ($n.LinkLayerAddress -replace '[^0-9a-fA-F]', '').ToLower()
    if ($GatewayMac -and $mac -ne $GatewayMac) { return $null }
    return @{ Gateway = $gw; Ip = $ip; IfIndex = $cfg.InterfaceIndex }
}

function Get-OnlineDevices($net) {
    $base = ($net.Ip -split '\.')[0..2] -join '.'

    # Hammaga bir vaqtda ping: javob bermasa ham (iPhone ICMP'ni yopadi) Windows
    # avval ARP so'raydi va telefon ARP'ga javob beradi -> qo'shnilar jadvalida "Reachable".
    $tasks = 1..254 | ForEach-Object { (New-Object System.Net.NetworkInformation.Ping).SendPingAsync("$base.$_", 700) }
    try { [System.Threading.Tasks.Task]::WaitAll($tasks) } catch { }
    $pinged = @{}
    for ($i = 0; $i -lt 254; $i++) {
        if ($tasks[$i].Status -eq 'RanToCompletion' -and $tasks[$i].Result.Status -eq 'Success') { $pinged["$base.$($i + 1)"] = $true }
    }
    # Uxlab yotgan telefon ARP'ga 2-5 soniyada javob beradi: 2 soniya kutilganda
    # telefonlar uzilib-uzilib ko'rinardi, 6 soniyada har skanda ko'rinadi.
    Start-Sleep -Seconds 6

    $devices = @()
    foreach ($n in (Get-NetNeighbor -AddressFamily IPv4 -InterfaceIndex $net.IfIndex -ErrorAction SilentlyContinue)) {
        if (-not $n.IPAddress.StartsWith("$base.") -or $n.IPAddress -eq $net.Gateway) { continue }
        $mac = $n.LinkLayerAddress
        if (-not $mac -or $mac -eq '00-00-00-00-00-00' -or $mac -eq 'FF-FF-FF-FF-FF-FF') { continue }
        if ($n.State -eq 'Reachable' -or $pinged.ContainsKey($n.IPAddress)) {
            $devices += @{ mac = $mac; ip = $n.IPAddress }
        }
    }
    return ,$devices
}

# --- Yuz terminali (Hikvision ISAPI) ---------------------------------------
$FaceStateFile = Join-Path $Dir 'face-state.json'
$FaceOn = [bool]($Config.face -and $Config.face.ip)
$Tz = [TimeSpan]::FromHours(5)   # Toshkent, yozgi vaqt yo'q

function Invoke-Isapi([string]$path, [string]$json) {
    $uri = New-Object Uri ("http://$($Config.face.ip)$path")
    $cred = New-Object System.Net.NetworkCredential([string]$Config.face.user, [string]$Config.face.password)
    $cache = New-Object System.Net.CredentialCache
    $cache.Add($uri, 'Digest', $cred)
    $cache.Add($uri, 'Basic', $cred)
    $req = [System.Net.HttpWebRequest]::Create($uri)
    $req.Method = 'POST'
    $req.Credentials = $cache
    $req.ContentType = 'application/json'
    $req.Timeout = 15000
    $req.ReadWriteTimeout = 15000
    $bytes = [Text.Encoding]::UTF8.GetBytes($json)
    $req.ContentLength = $bytes.Length
    $stream = $req.GetRequestStream()
    try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Close() }
    $resp = $req.GetResponse()
    try {
        $reader = New-Object System.IO.StreamReader($resp.GetResponseStream(), [Text.Encoding]::UTF8)
        return ($reader.ReadToEnd() | ConvertFrom-Json)
    } finally { $resp.Close() }
}

function Format-Isapi([DateTimeOffset]$t) {
    return $t.ToOffset($Tz).ToString("yyyy-MM-dd'T'HH:mm:ss") + '+05:00'
}

# Terminaldagi hodisalar: oxirgi muvaffaqiyatli yuborishdan 10 daqiqa oldingidan
# hozirgacha (ustma-ust - server takrorlarni tashlaydi). Birinchi marta - bugun
# 00:00 dan. Laptop bir necha kun o'chiq tursa ham 7 kundan eskisi so'ralmaydi.
function Get-FaceEvents {
    $now = [DateTimeOffset]::UtcNow.ToOffset($Tz)
    $from = New-Object DateTimeOffset($now.Year, $now.Month, $now.Day, 0, 0, 0, $Tz)
    if (Test-Path $FaceStateFile) {
        try {
            $from = [DateTimeOffset]::Parse((Get-Content $FaceStateFile -Raw | ConvertFrom-Json).lastSent).AddMinutes(-10)
        } catch { }
    }
    if ($from -lt $now.AddDays(-7)) { $from = $now.AddDays(-7) }

    $searchId = [guid]::NewGuid().ToString('N')
    $events = New-Object System.Collections.ArrayList
    $pos = 0
    while ($true) {
        $cond = @{ AcsEventCond = @{
            searchID = $searchId; searchResultPosition = $pos; maxResults = 30
            major = 5; minor = 0
            startTime = (Format-Isapi $from); endTime = (Format-Isapi $now.AddMinutes(1))
        } } | ConvertTo-Json -Depth 4 -Compress
        $res = Invoke-Isapi '/ISAPI/AccessControl/AcsEvent?format=json' $cond
        $info = @()
        if ($res.AcsEvent -and $res.AcsEvent.InfoList) { $info = @($res.AcsEvent.InfoList) }
        foreach ($e in $info) {
            # Notanish yuz / ro'yxatda yo'q karta - xodim raqami bo'lmaydi.
            $no = $e.employeeNoString
            if (-not $no -and $e.employeeNo) { $no = [string]$e.employeeNo }
            $time = $e.time
            if ($time -is [DateTime]) { $time = $time.ToString('o') }
            if ($no -and $time) { [void]$events.Add(@{ employeeNo = [string]$no; time = [string]$time }) }
        }
        $pos += $info.Count
        if ($res.AcsEvent.responseStatusStrg -ne 'MORE' -or $info.Count -eq 0 -or $pos -ge 2000) { break }
    }
    return @{ Events = @($events); Until = $now }
}

function Invoke-Scan {
    $net = Get-WorkshopNetwork
    if (-not $net) {
        Log "Ishxona tarmog'i emas - o'tkazib yuborildi"
        return
    }
    # Daqiqada ikki marta tekshiramiz: telefon qisqa uyg'onganini ham ushlash uchun.
    $byMac = @{}
    foreach ($d in (Get-OnlineDevices $net)) { $byMac[$d.mac] = $d }
    if (-not $Once) {
        Start-Sleep -Seconds 20
        foreach ($d in (Get-OnlineDevices $net)) { $byMac[$d.mac] = $d }
    }
    $devices = @($byMac.Values)
    $payload = @{ devices = $devices }

    # Terminal ishlamasa ham WiFi davomati yuborilaveradi.
    $face = $null
    if ($FaceOn) {
        try {
            $face = Get-FaceEvents
            $payload.face = $face.Events
        } catch {
            Log "Yuz terminali xatosi: $($_.Exception.Message)"
        }
    }

    $body = $payload | ConvertTo-Json -Depth 4 -Compress
    $res = Invoke-RestMethod -Uri "$($Config.server.TrimEnd('/'))/api/attendance/scan" -Method Post `
        -Headers @{ 'x-scanner-key' = $Config.key } -ContentType 'application/json; charset=utf-8' `
        -Body ([Text.Encoding]::UTF8.GetBytes($body)) -TimeoutSec 30

    $faceNote = ''
    if ($face) {
        if ($res.faceOk) {
            # Keyingi safar shu vaqtdan (10 daqiqa ustma-ust) so'raladi.
            @{ lastSent = $face.Until.ToString('o') } | ConvertTo-Json -Compress | Set-Content -Path $FaceStateFile -Encoding ASCII
            $faceNote = ", terminal: $($face.Events.Count) hodisa"
        } else {
            $faceNote = ', terminal hodisalari serverda yozilmadi - keyingi safar qayta yuboriladi'
        }
    }
    Log "OK: $($devices.Count) qurilma yuborildi (server: $($res.seen))$faceNote"
}

# Ikkinchi nusxa ishga tushmasin (rejalashtiruvchi + qo'lda ochilgan).
$mutex = New-Object System.Threading.Mutex($false, 'Global\AsiaAuto-Davomat-Skaner')
if (-not $mutex.WaitOne(0)) {
    Write-Host 'Skaner allaqachon ishlayapti.'
    exit 0
}

try {
    do {
        $started = Get-Date
        try { Invoke-Scan } catch { Log "Xato: $($_.Exception.Message)" }
        if ($Once) { break }
        $wait = 60 - ((Get-Date) - $started).TotalSeconds
        if ($wait -gt 0) { Start-Sleep -Seconds ([int]$wait) }
    } while ($true)
} finally {
    $mutex.ReleaseMutex()
}
