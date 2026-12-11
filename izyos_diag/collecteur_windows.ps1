<#
  IZYOS Diagnostic - collecteur Windows
  Processus PowerShell permanent piloté par le moteur Python (izyos_diag/windows.py).
  Protocole : une requête JSON par ligne sur l'entrée standard {"fn": "Get-Thermal", "args": {...}},
  une réponse JSON par ligne sur la sortie standard {"ok": true, "r": ...}. Journal sur la sortie d'erreur.
  Fonctions de mesure reprises de la version 1.7.3 (server.ps1), éprouvées sur le parc de l'atelier.
#>
param([string]$ToolsDir = '', [string]$SensorsDir = '')

$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
$utf8 = New-Object Text.UTF8Encoding($false)
try { [Console]::InputEncoding = $utf8 } catch {}
try { [Console]::OutputEncoding = $utf8 } catch {}
try { [Diagnostics.Process]::GetCurrentProcess().PriorityClass = 'AboveNormal' } catch {}
$script:Jobs = @{}

function Write-Step {
    param([string]$Msg, [string]$Color = 'Gray')
    try { [Console]::Error.WriteLine("$Color|$Msg"); [Console]::Error.Flush() } catch {}
}

# ---------------------------------------------------------------- utilitaires

function Test-IsAdmin {
    try {
        $id = [Security.Principal.WindowsIdentity]::GetCurrent()
        return ([Security.Principal.WindowsPrincipal]$id).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    } catch { return $false }
}

function Q {
    param([string]$Class, [string]$Namespace = 'root\cimv2', [string]$Filter = $null)
    try {
        if ($Filter) { return @(Get-CimInstance -Namespace $Namespace -ClassName $Class -Filter $Filter -ErrorAction Stop) }
        return @(Get-CimInstance -Namespace $Namespace -ClassName $Class -ErrorAction Stop)
    } catch { return @() }
}

function S { param($v) if ($null -eq $v) { return '' } return ([string]$v).Trim() }

function N { param($v) if ($null -eq $v -or "$v" -eq '') { return $null } try { return [double]$v } catch { return $null } }

function Format-Date { param($d) if ($null -eq $d) { return '' } try { return ([datetime]$d).ToString('yyyy-MM-dd HH:mm') } catch { return [string]$d } }

# ---------------------------------------------------------------- identification

$script:MemTypes = @{ 20 = 'DDR'; 21 = 'DDR2'; 22 = 'DDR2 FB-DIMM'; 24 = 'DDR3'; 26 = 'DDR4'; 27 = 'LPDDR'; 28 = 'LPDDR2'; 29 = 'LPDDR3'; 30 = 'LPDDR4'; 34 = 'DDR5'; 35 = 'LPDDR5' }
$script:LaptopChassis = @(8, 9, 10, 11, 12, 14, 18, 21, 30, 31, 32)

function Get-GpuVram {
    $map = @{}
    try {
        $base = 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}'
        Get-ChildItem -LiteralPath $base -ErrorAction Stop | Where-Object { $_.PSChildName -match '^\d{4}$' } | ForEach-Object {
            $p = Get-ItemProperty -LiteralPath $_.PSPath -ErrorAction SilentlyContinue
            if ($p -and $p.DriverDesc) {
                $q = $p.'HardwareInformation.qwMemorySize'
                if ($null -eq $q) { $q = $p.'HardwareInformation.MemorySize' }
                if ($q -is [byte[]]) { $q = [BitConverter]::ToUInt32($q, 0) }
                if ($q) { $map[[string]$p.DriverDesc] = [double]$q }
            }
        }
    } catch {}
    return $map
}

function Get-SystemInfo {
    $cs   = @(Q 'Win32_ComputerSystem')[0]
    $csp  = @(Q 'Win32_ComputerSystemProduct')[0]
    $bios = @(Q 'Win32_BIOS')[0]
    $bb   = @(Q 'Win32_BaseBoard')[0]
    $os   = @(Q 'Win32_OperatingSystem')[0]
    $enc  = @(Q 'Win32_SystemEnclosure')[0]
    $bats = @(Q 'Win32_Battery')

    $manu = S $cs.Manufacturer
    $model = S $cs.Model
    $family = S $cs.SystemFamily
    if ($manu -match 'LENOVO' -and (S $csp.Version)) { $model = "$(S $csp.Version) ($(S $cs.Model))" }

    $serial = S $bios.SerialNumber
    if (-not $serial) { $serial = S $csp.IdentifyingNumber }
    $serialValid = -not ($serial -match '^(To be filled.*|Default string|System Serial Number|None|N/?A|Not Applicable|Chassis Serial Number|0+|1234567890|123456789|O\.E\.M\.?|)$')

    $chassis = @()
    if ($enc -and $enc.ChassisTypes) { $chassis = @($enc.ChassisTypes | ForEach-Object { [int]$_ }) }
    $form = 'desktop'
    foreach ($c in $chassis) { if ($script:LaptopChassis -contains $c) { $form = 'laptop' } }
    if ($form -ne 'laptop' -and ($chassis -contains 13)) { $form = 'aio' }
    if ($form -eq 'desktop' -and $bats.Count -gt 0) { $form = 'laptop' }

    $cpus = @(Q 'Win32_Processor' | ForEach-Object {
        [ordered]@{ name = S $_.Name; cores = $_.NumberOfCores; threads = $_.NumberOfLogicalProcessors; maxMHz = $_.MaxClockSpeed; manufacturer = S $_.Manufacturer; socket = S $_.SocketDesignation
            l2KB = N $_.L2CacheSize; l3KB = N $_.L3CacheSize; currentMHz = N $_.CurrentClockSpeed; virtualization = [bool]$_.VirtualizationFirmwareEnabled }
    })

    $vram = Get-GpuVram
    $gpus = @(Q 'Win32_VideoController' | Where-Object { $_.Name -notmatch 'Remote|Mirage|Virtual Display|Parsec|Meta Virtual' } | ForEach-Object {
        $mem = $null
        if ($vram.ContainsKey([string]$_.Name)) { $mem = $vram[[string]$_.Name] } elseif ($_.AdapterRAM) { $mem = [double]$_.AdapterRAM }
        [ordered]@{
            name = S $_.Name; driver = S $_.DriverVersion; driverDate = Format-Date $_.DriverDate
            vramMB = $(if ($mem) { [math]::Round($mem / 1MB) } else { $null })
            resolution = $(if ($_.CurrentHorizontalResolution) { "$($_.CurrentHorizontalResolution) x $($_.CurrentVerticalResolution)" } else { '' })
            refresh = $_.CurrentRefreshRate; status = S $_.Status
            vendorId = $(if ((S $_.PNPDeviceID) -match 'VEN_([0-9A-F]{4})') { $Matches[1] } else { '' }); compat = S $_.AdapterCompatibility
        }
    })

    $mods = @(Q 'Win32_PhysicalMemory' | ForEach-Object {
        $t = [int]$_.SMBIOSMemoryType
        [ordered]@{
            slot = S $_.DeviceLocator; bank = S $_.BankLabel
            sizeGB = [math]::Round([double]$_.Capacity / 1GB, 1)
            speed = $_.Speed; configuredSpeed = $_.ConfiguredClockSpeed
            type = $(if ($script:MemTypes.ContainsKey($t)) { $script:MemTypes[$t] } else { '' })
            manufacturer = S $_.Manufacturer; partNumber = S $_.PartNumber; serial = S $_.SerialNumber
        }
    })
    $slots = 0
    foreach ($a in (Q 'Win32_PhysicalMemoryArray')) { if ($a.Use -eq 3 -or $null -eq $a.Use) { $slots += [int]$a.MemoryDevices } }
    $totalRam = 0; foreach ($m in $mods) { $totalRam += $m.sizeGB }
    if ($totalRam -eq 0 -and $cs.TotalPhysicalMemory) { $totalRam = [math]::Round([double]$cs.TotalPhysicalMemory / 1GB, 1) }

    $disks = @()
    try {
        $disks = @(Get-PhysicalDisk -ErrorAction Stop | Sort-Object DeviceId | ForEach-Object {
            $mt = [string]$_.MediaType
            if (($mt -eq 'Unspecified' -or -not $mt) -and [string]$_.BusType -eq 'NVMe') { $mt = 'SSD' }
            [ordered]@{
                id = [string]$_.DeviceId; model = S $_.FriendlyName; serial = S $_.SerialNumber
                sizeGB = [math]::Round([double]$_.Size / 1GB); mediaType = $mt; bus = [string]$_.BusType
                firmware = S $_.FirmwareVersion; health = [string]$_.HealthStatus
            }
        })
    } catch {}
    if ($disks.Count -eq 0) {
        $disks = @(Q 'Win32_DiskDrive' | ForEach-Object {
            [ordered]@{ id = [string]$_.Index; model = S $_.Model; serial = S $_.SerialNumber; sizeGB = [math]::Round([double]$_.Size / 1GB); mediaType = S $_.MediaType; bus = S $_.InterfaceType; firmware = S $_.FirmwareRevision; health = S $_.Status }
        })
    }

    $displayVersion = ''
    try { $cv = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion' -ErrorAction Stop; $displayVersion = S $cv.DisplayVersion; if (-not $displayVersion) { $displayVersion = S $cv.ReleaseId } } catch {}

    $tpm = ''
    try {
        $t = @(Get-CimInstance -Namespace 'root\cimv2\security\microsofttpm' -ClassName Win32_Tpm -ErrorAction Stop)[0]
        if ($t) { $tpm = (S $t.SpecVersion).Split(',')[0]; if ($t.IsEnabled_InitialValue -eq $false) { $tpm += ' (desactive)' } }
    } catch {}
    $secureBoot = 'Inconnu'
    try { if (Confirm-SecureBootUEFI -ErrorAction Stop) { $secureBoot = 'Active' } else { $secureBoot = 'Desactive' } } catch { $secureBoot = 'Non supporte / BIOS Legacy' }

    return [ordered]@{
        computerName = $env:COMPUTERNAME
        manufacturer = $manu; model = $model; family = $family; sku = S $cs.SystemSKUNumber
        serial = $serial; serialValid = $serialValid
        formFactor = $form; chassisTypes = $chassis; hasBattery = ($bats.Count -gt 0)
        cpu = $cpus; gpu = $gpus
        ram = [ordered]@{ totalGB = $totalRam; visibleGB = $(if ($cs.TotalPhysicalMemory) { [math]::Round([double]$cs.TotalPhysicalMemory / 1GB, 1) } else { $null }); slots = $slots; modules = $mods }
        disks = $disks
        os = [ordered]@{ caption = S $os.Caption; version = S $os.Version; build = S $os.BuildNumber; displayVersion = $displayVersion; arch = S $os.OSArchitecture; installDate = Format-Date $os.InstallDate; lastBoot = Format-Date $os.LastBootUpTime }
        bios = [ordered]@{ manufacturer = S $bios.Manufacturer; version = S $bios.SMBIOSBIOSVersion; date = Format-Date $bios.ReleaseDate; uefi = ($secureBoot -ne 'Non supporte / BIOS Legacy') }
        board = [ordered]@{ manufacturer = S $bb.Manufacturer; product = S $bb.Product; serial = S $bb.SerialNumber; version = S $bb.Version }
        tpm = $tpm; secureBoot = $secureBoot
        isAdmin = (Test-IsAdmin)
    }
}

# ---------------------------------------------------------------- batterie

function Convert-Duration {
    param([string]$s)
    if (-not $s) { return $null }
    try { $ts = [System.Xml.XmlConvert]::ToTimeSpan($s); if ($ts.TotalMinutes -gt 0) { return [math]::Round($ts.TotalMinutes) } } catch {}
    return $null
}

function Get-BatteryInfo {
    $res = [ordered]@{ present = $false; batteries = @(); source = ''; runtimeFullMin = $null; runtimeDesignMin = $null; powerOnline = $null; charging = $null; chargePercent = $null; dischargeRateMW = $null; chargeRateMW = $null; voltageMV = $null; critical = $false; error = '' }
    $w32 = @(Q 'Win32_Battery')
    if ($w32.Count -eq 0) { return $res }
    $res.present = $true
    $res.chargePercent = $w32[0].EstimatedChargeRemaining

    $list = @()
    $tmp = Join-Path $env:TEMP ("izyos_battery_{0}.xml" -f ([guid]::NewGuid().ToString('N')))
    try {
        $null = & powercfg.exe /batteryreport /xml /output "$tmp" 2>&1
        if (Test-Path -LiteralPath $tmp) {
            $doc = New-Object Xml.XmlDocument
            $doc.Load($tmp)
            $bnodes = @($doc.BatteryReport.Batteries.Battery)
            foreach ($b in $bnodes) {
                if (-not $b) { continue }
                $list += [ordered]@{
                    id = S $b.Id; manufacturer = S $b.Manufacturer; serial = S $b.SerialNumber; chemistry = S $b.Chemistry
                    designMWh = N $b.DesignCapacity; fullMWh = N $b.FullChargeCapacity; cycles = N $b.CycleCount
                }
            }
            $re = $doc.BatteryReport.RuntimeEstimates
            if ($re) {
                $res.runtimeFullMin = Convert-Duration ([string]$re.FullChargeCapacity.ActiveRuntime)
                $res.runtimeDesignMin = Convert-Duration ([string]$re.DesignCapacity.ActiveRuntime)
            }
            $res.source = 'powercfg'
        }
    } catch { $res.error = "powercfg: $($_.Exception.Message)" }
    finally { if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue } }

    $st  = @(Q 'BatteryStatus' 'root\wmi')
    $sd  = @(Q 'BatteryStaticData' 'root\wmi')
    $fc  = @(Q 'BatteryFullChargedCapacity' 'root\wmi')
    $cc  = @(Q 'BatteryCycleCount' 'root\wmi')
    if ($list.Count -eq 0 -and $sd.Count -gt 0) {
        for ($i = 0; $i -lt $sd.Count; $i++) {
            $list += [ordered]@{
                id = S $sd[$i].DeviceName; manufacturer = S $sd[$i].ManufactureName; serial = S $sd[$i].SerialNumber; chemistry = ''
                designMWh = N $sd[$i].DesignedCapacity
                fullMWh = $(if ($fc.Count -gt $i) { N $fc[$i].FullChargedCapacity } else { $null })
                cycles = $(if ($cc.Count -gt $i) { N $cc[$i].CycleCount } else { $null })
            }
        }
        $res.source = 'wmi'
    }
    # completer les cycles manquants via WMI
    for ($i = 0; $i -lt $list.Count; $i++) {
        if ((-not $list[$i].cycles) -and $cc.Count -gt $i -and $cc[$i].CycleCount) { $list[$i].cycles = N $cc[$i].CycleCount }
    }
    if ($st.Count -gt 0) {
        $s0 = $st[0]
        $res.powerOnline = [bool]$s0.PowerOnline
        $res.charging = [bool]$s0.Charging
        $res.critical = [bool]$s0.Critical
        $dr = 0; $cr = 0
        foreach ($s in $st) { if ($s.DischargeRate -gt 0) { $dr += [double]$s.DischargeRate }; if ($s.ChargeRate -gt 0) { $cr += [double]$s.ChargeRate } }
        $res.dischargeRateMW = $dr; $res.chargeRateMW = $cr
        $res.voltageMV = N $s0.Voltage
    }
    $res.batteries = $list
    return $res
}

# ---------------------------------------------------------------- alimentation (chargeur)

# lecture rapide de l'etat secteur / batterie (test du chargeur, interroge chaque seconde)
function Get-PowerState {
    $o = [ordered]@{ present = $false; powerOnline = $null; charging = $null; discharging = $null; percent = $null; chargeRateW = $null; dischargeRateW = $null; voltageV = $null; fullChargeMWh = $null; remainingMWh = $null }
    $w = @(Q 'Win32_Battery')
    if ($w.Count -eq 0) { return $o }
    $o.present = $true
    $o.percent = N $w[0].EstimatedChargeRemaining
    $st = @(Q 'BatteryStatus' 'root\wmi')
    if ($st.Count -gt 0) {
        $o.powerOnline = (@($st | Where-Object { $_.PowerOnline }).Count -gt 0)
        $o.charging = (@($st | Where-Object { $_.Charging }).Count -gt 0)
        $o.discharging = (@($st | Where-Object { $_.Discharging }).Count -gt 0)
        $cr = 0; $dr = 0; $rem = 0
        foreach ($s in $st) { if ($s.ChargeRate -gt 0) { $cr += [double]$s.ChargeRate }; if ($s.DischargeRate -gt 0) { $dr += [double]$s.DischargeRate }; if ($s.RemainingCapacity -gt 0) { $rem += [double]$s.RemainingCapacity } }
        $o.chargeRateW = [math]::Round($cr / 1000, 1); $o.dischargeRateW = [math]::Round($dr / 1000, 1)
        if ($st[0].Voltage -gt 0) { $o.voltageV = [math]::Round([double]$st[0].Voltage / 1000, 2) }
        if ($rem -gt 0) { $o.remainingMWh = $rem }
    } else {
        # repli Win32_Battery : 2 = secteur
        # Win32_Battery.BatteryStatus : 2 secteur, 3 pleine (sur secteur), 6-9 en charge ; 1, 4, 5 sur batterie
        $bs = [int]$w[0].BatteryStatus
        $o.powerOnline = ($bs -in @(2, 3, 6, 7, 8, 9))
        $o.charging = ($bs -ge 6 -and $bs -le 9)
        $o.discharging = ($bs -in @(1, 4, 5))
    }
    $fc = @(Q 'BatteryFullChargedCapacity' 'root\wmi')
    if ($fc.Count -gt 0) { $o.fullChargeMWh = ($fc | Measure-Object -Property FullChargedCapacity -Sum).Sum }
    return $o
}

# ---------------------------------------------------------------- BIOS & securite (verrouillages)

function Get-SecurityInfo {
    $o = [ordered]@{
        isAdmin = (Test-IsAdmin); vendor = ''
        secureBoot = 'Inconnu'; uefi = $null; tpm = ''; tpmVersion = $null; tpmReady = $null
        biosPassword = [ordered]@{ state = 'unknown'; items = @(); source = '' }
        antitheft = [ordered]@{ state = 'unknown'; items = @(); source = ''; agent = $false }
        autopilot = [ordered]@{ assigned = $false; tenant = '' }
        mdm = [ordered]@{ enrolled = $false; providers = @() }
        join = [ordered]@{ azure = $false; domain = $false; domainName = ''; tenant = '' }
        bitlocker = [ordered]@{ protection = $null; encryption = $null; percent = $null }
    }
    $sw = [Diagnostics.Stopwatch]::StartNew(); $o.ms = [ordered]@{}
    $cs = @(Q 'Win32_ComputerSystem')[0]
    $m = (S $cs.Manufacturer)
    $o.vendor = $(if ($m -match 'HP|Hewlett') { 'HP' } elseif ($m -match 'LENOVO') { 'Lenovo' } elseif ($m -match 'Dell') { 'Dell' } else { $m })
    try { if (Confirm-SecureBootUEFI -ErrorAction Stop) { $o.secureBoot = 'on' } else { $o.secureBoot = 'off' }; $o.uefi = $true } catch { if ($_.Exception.Message -match 'not supported|non pris en charge') { $o.secureBoot = 'legacy'; $o.uefi = $false } }
    try {
        $t = @(Get-CimInstance -Namespace 'root\cimv2\security\microsofttpm' -ClassName Win32_Tpm -ErrorAction Stop)[0]
        if ($t) { $o.tpm = (S $t.SpecVersion).Split(',')[0].Trim(); $o.tpmVersion = N ($o.tpm -replace '[^\d\.]', ''); $o.tpmReady = [bool]$t.IsEnabled_InitialValue -and [bool]$t.IsActivated_InitialValue }
    } catch {}

    # mot de passe BIOS + antivol du BIOS (Absolute / Computrace), selon le constructeur
    if ($o.vendor -eq 'HP') {
        $pw = @(Q 'HP_BIOSPassword' 'root\HP\InstrumentedBIOS')
        if ($pw.Count) {
            $o.biosPassword.source = 'HP BIOS'
            foreach ($p in $pw) { if ([int]$p.IsSet -eq 1) { $o.biosPassword.items += (S $p.Name) } }
            $o.biosPassword.state = $(if ($o.biosPassword.items.Count) { 'set' } else { 'none' })
        }
        $en = @(Q 'HP_BIOSEnumeration' 'root\HP\InstrumentedBIOS' | Where-Object { (S $_.Name) -match 'Absolute|Computrace|LoJack' })
        if ($en.Count) {
            $o.antitheft.source = 'HP BIOS'; $on = $false
            foreach ($e in $en) {
                $v = S $e.CurrentValue; $o.antitheft.items += "$(S $e.Name) = $v"
                if ($v -match '(?i)^(active|activated|enable|enabled)$') { $on = $true }
            }
            $o.antitheft.state = $(if ($on) { 'on' } else { 'off' })
        }
    } elseif ($o.vendor -eq 'Lenovo') {
        $pw = @(Q 'Lenovo_BiosPasswordSettings' 'root\wmi')[0]
        if ($pw) {
            $o.biosPassword.source = 'Lenovo BIOS'
            $ps = [int]$pw.PasswordState
            if ($ps -band 1) { $o.biosPassword.items += 'Mot de passe au demarrage' }
            if ($ps -band 2) { $o.biosPassword.items += 'Mot de passe superviseur' }
            if ($ps -band 4) { $o.biosPassword.items += 'Mot de passe disque' }
            if ($ps -band 8) { $o.biosPassword.items += 'Mot de passe systeme' }
            $o.biosPassword.state = $(if ($ps -gt 0) { 'set' } else { 'none' })
        }
        $bs = @(Q 'Lenovo_BiosSetting' 'root\wmi' | Where-Object { (S $_.CurrentSetting) -match 'Computrace|Absolute' })
        if ($bs.Count) {
            $o.antitheft.source = 'Lenovo BIOS'; $on = $false
            foreach ($b in $bs) {
                $v = (S $b.CurrentSetting) -replace ';.*$', ''; $o.antitheft.items += $v
                if ($v -match '(?i),\s*(enable|enabled|active|activated)$') { $on = $true }
            }
            $o.antitheft.state = $(if ($on) { 'on' } else { 'off' })
        }
    } elseif ($o.vendor -eq 'Dell') {
        $pw = @(Q 'PasswordObject' 'root\dcim\sysman\wmisecurity')
        if ($pw.Count) {
            $o.biosPassword.source = 'Dell BIOS'
            foreach ($p in $pw) { if ([int]$p.IsPasswordSet -eq 1) { $o.biosPassword.items += (S $p.NameId) } }
            $o.biosPassword.state = $(if ($o.biosPassword.items.Count) { 'set' } else { 'none' })
        }
        $at = @(Q 'EnumerationAttribute' 'root\dcim\sysman\biosattributes' | Where-Object { (S $_.AttributeName) -match 'Absolute|Computrace' })
        if ($at.Count) {
            $o.antitheft.source = 'Dell BIOS'; $on = $false
            foreach ($a in $at) { $v = S $a.CurrentValue; $o.antitheft.items += "$(S $a.AttributeName) = $v"; if ($v -match '(?i)^(enable|enabled|active|activated)$') { $on = $true } }
            $o.antitheft.state = $(if ($on) { 'on' } else { 'off' })
        }
    }
    $o.ms.bios = $sw.ElapsedMilliseconds; $sw.Restart()
    # agent Absolute present dans Windows (preuve que l'antivol est actif)
    $agent = (Test-Path -LiteralPath (Join-Path $env:SystemRoot 'System32\rpcnet.exe')) -or (Test-Path -LiteralPath (Join-Path $env:SystemRoot 'System32\rpcnetp.exe')) -or [bool](Get-Service -Name 'rpcnet', 'rpcnetp' -ErrorAction SilentlyContinue)
    if ($agent) { $o.antitheft.agent = $true; $o.antitheft.state = 'on'; $o.antitheft.items += 'Agent Absolute (rpcnet) present dans Windows' }

    $o.ms.agent = $sw.ElapsedMilliseconds; $sw.Restart()
    # rattachement a une entreprise : Autopilot, MDM (Intune...), Entra ID / domaine
    try {
        $ap = Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Provisioning\Diagnostics\Autopilot' -ErrorAction Stop
        if (S $ap.CloudAssignedTenantDomain) { $o.autopilot.assigned = $true; $o.autopilot.tenant = S $ap.CloudAssignedTenantDomain }
    } catch {}
    try {
        foreach ($k in @(Get-ChildItem -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Enrollments' -ErrorAction Stop)) {
            $p = Get-ItemProperty -LiteralPath $k.PSPath -ErrorAction SilentlyContinue
            $prov = S $p.ProviderID; $upn = S $p.UPN
            if ($prov -and $prov -ne 'MS DM Server' -and -not $upn) { continue }
            if ($prov -and ($upn -or $prov -eq 'MS DM Server') -and ([int]$p.EnrollmentState -eq 1 -or $upn)) { $o.mdm.enrolled = $true; $o.mdm.providers += $(if ($upn) { "$prov ($upn)" } else { $prov }) }
        }
    } catch {}
    try {
        $ds = (& dsregcmd.exe /status 2>$null) -join "`n"
        if ($ds -match '(?m)AzureAdJoined\s*:\s*YES') { $o.join.azure = $true }
        if ($ds -match '(?m)DomainJoined\s*:\s*YES') { $o.join.domain = $true }
        if ($ds -match '(?m)DomainName\s*:\s*(\S+)') { $o.join.domainName = $Matches[1] }
        if ($ds -match '(?m)TenantName\s*:\s*(.+)$') { $o.join.tenant = $Matches[1].Trim() }
    } catch {}
    if (-not $o.join.domain -and $cs -and $cs.PartOfDomain) { $o.join.domain = $true; $o.join.domainName = S $cs.Domain }
    $o.ms.join = $sw.ElapsedMilliseconds; $sw.Restart()
    # BitLocker sur le disque systeme
    try {
        $bl = @(Get-CimInstance -Namespace 'root\cimv2\Security\MicrosoftVolumeEncryption' -ClassName Win32_EncryptableVolume -Filter "DriveLetter='$($env:SystemDrive)'" -ErrorAction Stop)[0]
        if ($bl) {
            $o.bitlocker.protection = [int]$bl.ProtectionStatus
            $cv = Invoke-CimMethod -InputObject $bl -MethodName GetConversionStatus -ErrorAction SilentlyContinue
            if ($cv) { $o.bitlocker.encryption = [int]$cv.ConversionStatus; $o.bitlocker.percent = N $cv.EncryptionPercentage }
        }
    } catch {}
    $o.ms.bitlocker = $sw.ElapsedMilliseconds
    return $o
}

# ---------------------------------------------------------------- Windows & mises a jour

# fin de support Windows 11 Famille / Pro par build (Windows 10 : 14/10/2025)
$script:WinEol = @{ 22000 = '2023-10-10'; 22621 = '2024-10-08'; 22631 = '2025-11-11'; 26100 = '2026-10-13'; 26200 = '2027-10-12'; 26300 = '2028-10-10' }
function Get-UpdatesInfo {
    $os = @(Q 'Win32_OperatingSystem')[0]
    $bios = @(Q 'Win32_BIOS')[0]
    $cs = @(Q 'Win32_ComputerSystem')[0]
    $csp = @(Q 'Win32_ComputerSystemProduct')[0]
    $o = [ordered]@{ caption = S $os.Caption; build = [int](S $os.BuildNumber); displayVersion = ''; ubr = $null; win11 = $false; eol = ''; supported = $null
        lastUpdate = ''; lastUpdateDays = $null; lastSearch = ''; pending = $null; pendingTitles = @(); pendingError = ''
        biosVersion = S $bios.SMBIOSBIOSVersion; biosDate = Format-Date $bios.ReleaseDate; biosAgeYears = $null; supportUrl = ''
        win11Ready = $null; win11Checks = @() }
    try { $cv = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion' -ErrorAction Stop; $o.displayVersion = S $cv.DisplayVersion; $o.ubr = N $cv.UBR } catch {}
    $o.win11 = ($o.build -ge 22000)
    $eol = $(if (-not $o.win11) { '2025-10-14' } elseif ($script:WinEol.ContainsKey($o.build)) { $script:WinEol[$o.build] } else { '' })
    if ($o.caption -match 'Enterprise|Entreprise|Education') { $eol = '' }   # cycles de support plus longs
    $o.eol = $eol
    if ($eol) { $o.supported = ([datetime]$eol -gt (Get-Date)) } elseif ($o.win11) { $o.supported = $true }
    try {
        if ($bios.ReleaseDate) { $o.biosAgeYears = [math]::Round(((Get-Date) - [datetime]$bios.ReleaseDate).TotalDays / 365.25, 1) }
    } catch {}
    $sn = (S $csp.IdentifyingNumber); $m = S $cs.Manufacturer
    if ($sn) {
        $e = [uri]::EscapeDataString($sn)
        if ($m -match 'HP|Hewlett') { $o.supportUrl = "https://support.hp.com/fr-fr/drivers?serialnumber=$e" }
        elseif ($m -match 'LENOVO') { $o.supportUrl = "https://pcsupport.lenovo.com/fr/fr/search?query=$e" }
        elseif ($m -match 'Dell') { $o.supportUrl = "https://www.dell.com/support/home/fr-fr/product-support/servicetag/$e/drivers" }
        elseif ($m -match 'ASUS') { $o.supportUrl = 'https://www.asus.com/fr/support/download-center/' }
    }
    # derniere mise a jour installee
    try {
        $hf = @(Get-HotFix -ErrorAction Stop | Where-Object { $_.InstalledOn } | Sort-Object InstalledOn -Descending)[0]
        if ($hf) { $o.lastUpdate = Format-Date $hf.InstalledOn; $o.lastUpdateDays = [int]((Get-Date) - [datetime]$hf.InstalledOn).TotalDays }
    } catch {}
    # mises a jour en attente : recherche Windows Update hors ligne (cache local), dans un processus separe limite a 40 s
    $tmp = Join-Path $env:TEMP ("izyos_wu_{0}.json" -f [guid]::NewGuid().ToString('N'))
    $code = @"
`$r = @{ count = `$null; titles = @(); last = '' ; error = '' }
try { `$au = New-Object -ComObject Microsoft.Update.AutoUpdate; `$d = `$au.Results.LastSearchSuccessDate; if (`$d -and `$d.Year -gt 2000) { `$r.last = `$d.ToString('yyyy-MM-dd HH:mm') } } catch {}
try { `$s = (New-Object -ComObject Microsoft.Update.Session).CreateUpdateSearcher(); `$s.Online = `$false; `$res = `$s.Search('IsInstalled=0 and IsHidden=0 and Type=''Software'''); `$r.count = `$res.Updates.Count; foreach (`$u in `$res.Updates) { `$r.titles += `$u.Title } } catch { `$r.error = `$_.Exception.Message }
(`$r | ConvertTo-Json -Compress) | Out-File -LiteralPath '$($tmp -replace "'", "''")' -Encoding utf8
"@
    try {
        $enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($code))
        $p = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', $enc) -WindowStyle Hidden -PassThru
        if (-not $p.WaitForExit(40000)) { try { $p.Kill() } catch {}; $o.pendingError = 'Recherche Windows Update trop longue' }
        if (Test-Path -LiteralPath $tmp) {
            $j = [IO.File]::ReadAllText($tmp).Trim([char]0xFEFF) | ConvertFrom-Json
            $o.pending = $j.count; $o.pendingTitles = @($j.titles | Select-Object -First 15); $o.lastSearch = S $j.last
            if ($j.error) { $o.pendingError = S $j.error }
        }
    } catch { $o.pendingError = $_.Exception.Message }
    finally { if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue } }
    # compatibilite Windows 11 : verifiee sur tous les PC (sous Windows 10 comme deja sous Windows 11)
    if ($true) {
        $checks = @()
        $tpm = ''; try { $t = @(Get-CimInstance -Namespace 'root\cimv2\security\microsofttpm' -ClassName Win32_Tpm -ErrorAction Stop)[0]; if ($t) { $tpm = (S $t.SpecVersion).Split(',')[0].Trim() } } catch {}
        $checks += [ordered]@{ name = 'TPM 2.0'; ok = ($tpm -like '2*'); value = $(if ($tpm) { $tpm } else { 'absent' }) }
        $uefi = $true; try { $null = Confirm-SecureBootUEFI -ErrorAction Stop } catch { if ($_.Exception.Message -match 'not supported|non pris en charge') { $uefi = $false } }
        $checks += [ordered]@{ name = 'Demarrage UEFI / Secure Boot'; ok = $uefi; value = $(if ($uefi) { 'UEFI' } else { 'BIOS Legacy' }) }
        $ram = [math]::Round([double]$cs.TotalPhysicalMemory / 1GB)
        $checks += [ordered]@{ name = 'Memoire >= 4 Go'; ok = ($ram -ge 4); value = "$ram Go" }
        $cpu = S (@(Q 'Win32_Processor')[0]).Name; $cpuOk = $null
        # liste Microsoft simplifiee : Intel Core 8e generation et plus, Ryzen 3000 et plus (Ryzen 2000 : selon modele)
        if ($cpu -match 'i[3579]-(\d{4,5})') { $g = $Matches[1]; $gen = $(if ($g.Length -eq 5) { [int]$g.Substring(0, 2) } else { [int]$g.Substring(0, 1) }); $cpuOk = ($gen -ge 8) }
        elseif ($cpu -match 'i[3579]\s*-?\s*\d{3}[A-Z]*\b') { $cpuOk = $false }
        elseif ($cpu -match 'Core\(TM\) Ultra|Core Ultra|Core\(TM\) [357] \d{3}|Core [357] \d{3}') { $cpuOk = $true }
        elseif ($cpu -match 'Core\(TM\)2|Core 2|Pentium\(R\) (?:CPU|Dual)|Celeron\(R\) CPU|Atom|Athlon\(tm\) II|Phenom|\bA[4-9]-\d|\bA1[02]-\d|\bE[12]-\d') { $cpuOk = $false }
        elseif ($cpu -match 'Ryzen\s+\d\s+(?:PRO\s+)?(\d)\d{3}') { $cpuOk = $(if ([int]$Matches[1] -ge 3) { $true } elseif ([int]$Matches[1] -eq 1) { $false } else { $null }) }
        elseif ($cpu -match 'Ryzen\s+(?:AI\s+)?\d\s+(?:PRO\s+)?\d{2,3}\b|Ryzen AI') { $cpuOk = $true }
        $checks += [ordered]@{ name = 'Processeur pris en charge'; ok = $cpuOk; value = $cpu }
        $o.win11Checks = $checks
        $o.win11Ready = -not ($checks | Where-Object { $_.ok -eq $false })
    }
    return $o
}

# ---------------------------------------------------------------- stockage (SMART)

# Compteurs SMART detailles : NVMe par le journal « SMART / Health » du disque (comme CrystalDiskInfo),
# SATA par les attributs SMART exposes par Windows. Heures d'utilisation, nombre de demarrages, volume ecrit...
$script:SmartType = $null
function Initialize-SmartReader {
    if ($script:SmartType) { return $true }
    try {
        Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class IzyosSmart {
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr sec, uint disp, uint flags, IntPtr tpl);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool DeviceIoControl(SafeFileHandle h, uint code, byte[] inBuf, int inSize, byte[] outBuf, int outSize, out int ret, IntPtr ov);
    // Journal NVMe 02h (SMART / Health Information, 512 octets) ; null si indisponible
    public static byte[] NvmeHealth(int drive) {
        using (var h = CreateFile(@"\\.\PhysicalDrive" + drive, 0xC0000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero)) {
            if (h.IsInvalid) return null;
            const int hdr = 8, psd = 40, len = 512;
            var buf = new byte[hdr + psd + len];
            BitConverter.GetBytes(50).CopyTo(buf, 0);          // StorageDeviceProtocolSpecificProperty
            BitConverter.GetBytes(0).CopyTo(buf, 4);           // PropertyStandardQuery
            BitConverter.GetBytes(3).CopyTo(buf, 8);           // ProtocolTypeNvme
            BitConverter.GetBytes(2).CopyTo(buf, 12);          // NVMeDataTypeLogPage
            BitConverter.GetBytes(2).CopyTo(buf, 16);          // journal 02h
            BitConverter.GetBytes(0).CopyTo(buf, 20);
            BitConverter.GetBytes(psd).CopyTo(buf, 24);        // ProtocolDataOffset
            BitConverter.GetBytes(len).CopyTo(buf, 28);        // ProtocolDataLength
            int ret;
            if (!DeviceIoControl(h, 0x2D1400, buf, buf.Length, buf, buf.Length, out ret, IntPtr.Zero)) return null;
            var data = new byte[len];
            Array.Copy(buf, hdr + psd, data, 0, len);
            return data;
        }
    }
}
"@ -ErrorAction Stop
        $script:SmartType = $true
    } catch { $script:SmartType = $false; Write-Step "Lecture SMART detaillee indisponible : $($_.Exception.Message)" 'Yellow' }
    return $script:SmartType
}
function Get-U64($b, $o) { return [double][BitConverter]::ToUInt64($b, $o) }
function Get-NvmeCounters([int]$drive) {
    if (-not (Initialize-SmartReader)) { return $null }
    $b = $null; try { $b = [IzyosSmart]::NvmeHealth($drive) } catch {}
    if (-not $b -or ($b | Measure-Object -Sum).Sum -eq 0) { return $null }
    return [ordered]@{
        powerOnHours = Get-U64 $b 128; powerCycles = Get-U64 $b 112; unsafeShutdowns = Get-U64 $b 144
        mediaErrors = Get-U64 $b 160; percentUsed = [int]$b[5]; availableSpare = [int]$b[3]; criticalWarning = [int]$b[0]
        writtenTB = [math]::Round((Get-U64 $b 48) * 512000 / 1e12, 2); readTB = [math]::Round((Get-U64 $b 32) * 512000 / 1e12, 2)
        temperatureC = $(if ([BitConverter]::ToUInt16($b, 1) -gt 0) { [BitConverter]::ToUInt16($b, 1) - 273 } else { $null })
    }
}
function Get-AtaCounters {
    # attributs SMART bruts (SATA) exposes par Windows, indexes par numero de disque
    $map = @{}
    $dd = @(Q 'Win32_DiskDrive')
    foreach ($f in (Q 'MSStorageDriver_FailurePredictData' 'root\wmi')) {
        $v = [byte[]]$f.VendorSpecific; if (-not $v -or $v.Length -lt 362) { continue }
        $inst = (S $f.InstanceName) -replace '_\d+$', ''
        $disk = @($dd | Where-Object { (S $_.PNPDeviceID) -ieq $inst })[0]
        if (-not $disk) { continue }
        $a = @{}
        for ($i = 0; $i -lt 30; $i++) {
            $o = 2 + $i * 12; $id = $v[$o]; if ($id -eq 0) { continue }
            $raw = [double]([BitConverter]::ToUInt32($v, $o + 5)) + [double]$v[$o + 9] * 4294967296
            $a[[int]$id] = $raw
        }
        $map[[string]$disk.Index] = $a
    }
    return $map
}

function Get-StorageHealth {
    $out = [ordered]@{ disks = @(); predictFailure = @(); volumes = @(); error = '' }
    try {
        $pds = @(Get-PhysicalDisk -ErrorAction Stop | Sort-Object DeviceId)
        foreach ($d in $pds) {
            $rc = $null
            try { $rc = $d | Get-StorageReliabilityCounter -ErrorAction Stop } catch {}
            $mt = [string]$d.MediaType
            if (($mt -eq 'Unspecified' -or -not $mt) -and [string]$d.BusType -eq 'NVMe') { $mt = 'SSD' }
            $out.disks += [ordered]@{
                id = [string]$d.DeviceId; model = S $d.FriendlyName; serial = S $d.SerialNumber
                sizeGB = [math]::Round([double]$d.Size / 1GB); mediaType = $mt; bus = [string]$d.BusType
                spindle = N $d.SpindleSpeed
                health = [string]$d.HealthStatus; operational = (@($d.OperationalStatus) -join ', ')
                wear = $(if ($rc) { N $rc.Wear } else { $null })
                temperature = $(if ($rc) { N $rc.Temperature } else { $null })
                temperatureMax = $(if ($rc) { N $rc.TemperatureMax } else { $null })
                powerOnHours = $(if ($rc) { N $rc.PowerOnHours } else { $null })
                readErrorsUncorrected = $(if ($rc) { N $rc.ReadErrorsUncorrected } else { $null })
                writeErrorsUncorrected = $(if ($rc) { N $rc.WriteErrorsUncorrected } else { $null })
                readErrorsTotal = $(if ($rc) { N $rc.ReadErrorsTotal } else { $null })
                startStop = $(if ($rc) { N $rc.StartStopCycleCount } else { $null })
                reliability = ($null -ne $rc)
                powerCycles = $null; unsafeShutdowns = $null; writtenTB = $null; mediaErrors = $null; reallocated = $null; pending = $null; smartSource = ''
            }
        }
        # compteurs detailles (heures, demarrages, volume ecrit) : NVMe puis SATA
        $ata = $null
        foreach ($k in $out.disks) {
            if ($k.bus -eq 'NVMe') {
                $n = Get-NvmeCounters ([int]$k.id)
                if ($n) {
                    if (-not $k.powerOnHours) { $k.powerOnHours = $n.powerOnHours }
                    $k.powerCycles = $n.powerCycles; $k.unsafeShutdowns = $n.unsafeShutdowns; $k.writtenTB = $n.writtenTB; $k.mediaErrors = $n.mediaErrors
                    if ($null -eq $k.wear) { $k.wear = $n.percentUsed }
                    if ($null -eq $k.temperature -and $n.temperatureC) { $k.temperature = $n.temperatureC }
                    $k.smartSource = 'NVMe'
                }
            } elseif ($k.bus -in @('SATA', 'ATA', 'RAID')) {
                if ($null -eq $ata) { $ata = Get-AtaCounters }
                $a = $ata[[string]$k.id]
                if ($a) {
                    if (-not $k.powerOnHours -and $a.ContainsKey(9)) { $k.powerOnHours = [math]::Round($a[9] % 4294967296) }
                    if ($a.ContainsKey(12)) { $k.powerCycles = $a[12] }
                    if ($a.ContainsKey(192)) { $k.unsafeShutdowns = $a[192] } elseif ($a.ContainsKey(174)) { $k.unsafeShutdowns = $a[174] }
                    if ($a.ContainsKey(5)) { $k.reallocated = $a[5] }
                    if ($a.ContainsKey(197)) { $k.pending = $a[197] }
                    $k.smartSource = 'SATA'
                }
            }
        }
    } catch { $out.error = $_.Exception.Message }
    foreach ($f in (Q 'MSStorageDriver_FailurePredictStatus' 'root\wmi')) {
        $out.predictFailure += [ordered]@{ instance = S $f.InstanceName; predict = [bool]$f.PredictFailure; reason = $f.Reason }
    }
    foreach ($v in (Q 'Win32_LogicalDisk' -Filter 'DriveType=3')) {
        $out.volumes += [ordered]@{ letter = S $v.DeviceID; label = S $v.VolumeName; fs = S $v.FileSystem; sizeGB = [math]::Round([double]$v.Size / 1GB, 1); freeGB = [math]::Round([double]$v.FreeSpace / 1GB, 1) }
    }
    return $out
}

# ---------------------------------------------------------------- thermique / CPU

$script:ThermCache = @{ checked = $false; zoneClass = $null; lhmNs = $null; lhmWeb = $false; lhmAt = [datetime]::MinValue; fanClass = $false; maxMHz = $null; gz = $null; gzBad = @{}; lom = $null; lomBad = $false; lenLogged = $false; lhmTried = $false; hp = $false; dell = $false; nvsmi = $null; nvAt = $null; nvLine = $null; cpuRaw = $null }

# ---- Module capteurs integre (2.5) : bibliotheque LibreHardwareMonitor chargee dans ce collecteur, sans fenetre ni serveur web.
# Pour la temperature du processeur, elle a besoin du pilote signe PawnIO (pawnio.eu) : installe a la demande du technicien,
# puis desinstalle a la fermeture de l'application s'il n'etait pas deja present sur le PC.
$script:SensorsDir = $SensorsDir
$script:LhmDll = $(if ($SensorsDir) { Join-Path $SensorsDir 'lhm\LibreHardwareMonitorLib.dll' } else { '' })
$script:PawnSetup = $(if ($SensorsDir) { Join-Path $SensorsDir 'PawnIO_setup.exe' } else { '' })
$script:Lhm = $null; $script:LhmError = ''; $script:LhmAt = [datetime]::MinValue
# marqueur : PawnIO installe par l'application (retire a la fermeture, ou a la fermeture suivante apres un arret brutal)
$script:PawnMark = Join-Path $env:ProgramData 'IzyosDiag\pawnio-installe-par-izyos.txt'
$script:PawnByApp = (Test-Path -LiteralPath $script:PawnMark)
# seuils publies comme temperatures (TjMax, critique, alerte) : ignores
$script:NotTempRx = '(?i)distance|tj ?max|critical|warning|limit'

function Get-PawnIOInfo {
    $svc = $null; try { $g = Get-Service -Name 'PawnIO' -ErrorAction Stop; $svc = "$($g.Status) / $($g.StartType)" } catch {}
    $uninst = @(Get-ChildItem 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall' -ErrorAction SilentlyContinue |
        ForEach-Object { Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue } | Where-Object { "$($_.DisplayName)" -match 'PawnIO' } | ForEach-Object { "$($_.DisplayName) $($_.DisplayVersion)" })
    $files = @(Get-ChildItem -LiteralPath (Join-Path $env:ProgramFiles 'PawnIO') -ErrorAction SilentlyContinue | ForEach-Object { $_.Name })
    return [ordered]@{ service = $svc; uninstall = $uninst; files = $files; marker = (Test-Path -LiteralPath $script:PawnMark) }
}
function Test-PawnIO {
    # installe = bibliotheque presente (apres desinstallation, le service du pilote reste « arrete » jusqu'au redemarrage)
    return (Test-Path -LiteralPath (Join-Path $env:ProgramFiles 'PawnIO\PawnIOLib.dll'))
}
function Open-Sensors {
    if ($script:Lhm) { return $true }
    if (-not $script:LhmDll -or -not (Test-Path -LiteralPath $script:LhmDll)) { $script:LhmError = 'module capteurs absent de cette version'; return $false }
    try {
        # LoadFrom : les dependances (HidSharp, DiskInfoToolkit...) sont cherchees dans le meme dossier
        [void][Reflection.Assembly]::LoadFrom($script:LhmDll)
        $c = New-Object LibreHardwareMonitor.Hardware.Computer
        $c.IsCpuEnabled = $true; $c.IsGpuEnabled = $true; $c.IsMotherboardEnabled = $true; $c.IsControllerEnabled = $true
        $c.IsMemoryEnabled = $false; $c.IsStorageEnabled = $false; $c.IsNetworkEnabled = $false; $c.IsBatteryEnabled = $false
        $c.Open()
        $script:Lhm = $c; $script:LhmError = ''
        Write-Step "Module capteurs ouvert (pilote PawnIO : $(if (Test-PawnIO) { 'present' } else { 'absent' }))." 'Green'
        return $true
    } catch {
        $script:LhmError = $_.Exception.Message
        Write-Step "Module capteurs : $($script:LhmError)" 'Yellow'
        return $false
    }
}
function Close-Sensors {
    if ($script:Lhm) { try { $script:Lhm.Close() } catch {}; $script:Lhm = $null }
}
function Read-Sensors($out) {
    if (-not $script:Lhm) { return }
    $n = 0
    foreach ($hw in $script:Lhm.Hardware) {
        try { $hw.Update() } catch {}
        $all = @($hw) + @($hw.SubHardware)
        foreach ($h in $all) {
            if ($h -ne $hw) { try { $h.Update() } catch {} }
            foreach ($sn in $h.Sensors) {
                $v = $sn.Value
                if ($null -eq $v) { continue }
                $t = [string]$sn.SensorType
                if ($t -eq 'Temperature' -and $v -gt 0 -and $v -lt 130 -and (S $sn.Name) -notmatch $script:NotTempRx) {
                    $out.sensors += [ordered]@{ name = S $sn.Name; parent = S $hw.Name; celsius = [math]::Round([double]$v, 1) }; $n++
                } elseif ($t -eq 'Fan' -and $v -ge 0) {
                    $out.fans += [ordered]@{ name = S $sn.Name; rpm = [math]::Round([double]$v) }
                }
            }
        }
    }
    if ($n) { $out.source += 'module capteurs' }
}
function Get-LhmStatus {
    return [ordered]@{ bundled = [bool]($script:LhmDll -and (Test-Path -LiteralPath $script:LhmDll)); opened = [bool]$script:Lhm; pawnio = (Test-PawnIO)
        pawnByApp = $script:PawnByApp; canInstall = [bool]($script:PawnSetup -and (Test-Path -LiteralPath $script:PawnSetup)); error = $script:LhmError; isAdmin = (Test-IsAdmin)
        # compatibilite avec l'interface 2.4
        installed = [bool]($script:LhmDll -and (Test-Path -LiteralPath $script:LhmDll)); running = [bool]$script:Lhm }
}
function Start-Lhm {
    if (-not (Test-IsAdmin)) { return [ordered]@{ ok = $false; error = 'Droits administrateur necessaires : relancez l''application et acceptez la demande de Windows' } }
    Close-Sensors
    $ok = Open-Sensors
    $script:ThermCache.lhmAt = [datetime]::MinValue
    return [ordered]@{ ok = $ok; error = $script:LhmError; pawnio = (Test-PawnIO) }
}
# Installation du pilote PawnIO (silencieuse, a la demande du technicien) puis ouverture du module capteurs
function Start-LhmInstall {
    if (-not (Test-IsAdmin)) { return [ordered]@{ done = $true; ok = $false; error = 'Droits administrateur necessaires' } }
    if (-not (Test-PawnIO)) {
        if (-not ($script:PawnSetup -and (Test-Path -LiteralPath $script:PawnSetup))) { return [ordered]@{ done = $true; ok = $false; error = 'Installateur PawnIO absent de cette version' } }
        Write-Step 'Installation du pilote PawnIO (capteurs de temperature)...'
        $p = Start-Process -FilePath $script:PawnSetup -ArgumentList @('-install', '-silent') -WindowStyle Hidden -PassThru -Wait
        if (-not (Test-PawnIO)) { return [ordered]@{ done = $true; ok = $false; error = "Installation du pilote PawnIO refusee ou impossible (code $($p.ExitCode))" } }
        $script:PawnByApp = $true
        try { New-Item -ItemType Directory -Force -Path (Split-Path $script:PawnMark) | Out-Null; Set-Content -LiteralPath $script:PawnMark -Value (Get-Date -Format s) } catch {}
        Write-Step 'Pilote PawnIO installe (il sera retire a la fermeture de l''application).' 'Green'
    }
    $r = Start-Lhm
    return [ordered]@{ done = $true; ok = [bool]$r.ok; error = $r.error; pawnio = (Test-PawnIO) }
}
function Stop-Lhm {
    Close-Sensors
    if ($script:PawnByApp -and $script:PawnSetup -and (Test-Path -LiteralPath $script:PawnSetup)) {
        $code = $null
        try { $u = Start-Process -FilePath $script:PawnSetup -ArgumentList @('-uninstall', '-silent') -WindowStyle Hidden -Wait -PassThru; $code = $u.ExitCode } catch {}
        $script:PawnByApp = $false
        Remove-Item -LiteralPath $script:PawnMark -Force -ErrorAction SilentlyContinue
        Write-Step "Pilote PawnIO retire du PC (code $code)."
    }
}
function Get-LhmJobStatus($J) { return [ordered]@{ done = $true; ok = $false; error = 'obsolete' } }

function Get-Thermal {
    $c0 = $script:ThermCache
    $out = [ordered]@{ zones = @(); sensors = @(); fans = @(); cpuLoad = $null; cpuPerf = $null; cpuMHz = $null; source = @() }
    # 1er appel : on repere une seule fois les sources disponibles sur ce PC
    if (-not $c0.checked) {
        $c0.checked = $true
        if (@(Q 'Win32_PerfFormattedData_Counters_ThermalZoneInformation').Count -gt 0) { $c0.zoneClass = 'perf' }
        elseif (@(Q 'MSAcpi_ThermalZoneTemperature' 'root\wmi').Count -gt 0) { $c0.zoneClass = 'acpi' }
        $c0.fanClass = (@(Q 'Win32_Fan' | Where-Object { $_.DesiredSpeed }).Count -gt 0)
        $cpu = @(Q 'Win32_Processor')[0]; if ($cpu) { $c0.maxMHz = [double]$cpu.MaxClockSpeed }
        # capteurs constructeurs exposes par le BIOS (aucune installation necessaire)
        $c0.gz = @(Q 'LENOVO_GAMEZONE_DATA' 'root\wmi')[0]                      # Lenovo Legion / LOQ / IdeaPad Gaming
        $c0.lom = @(Q 'LENOVO_OTHER_METHOD' 'root\wmi')[0]                       # Legion recents (2022 et +)
        $c0.hp = (@(Q 'HP_BIOSNumericSensor' 'root\HP\InstrumentedBIOS').Count -gt 0)   # HP professionnels
        $c0.dell = (@(Q 'DCIM_NumericSensor' 'root\dcim\sysman').Count -gt 0)          # Dell (Dell Command | Monitor)
        foreach ($nv in @((Join-Path $env:SystemRoot 'System32\nvidia-smi.exe'), (Join-Path $env:ProgramFiles 'NVIDIA Corporation\NVSMI\nvidia-smi.exe'))) {
            if (Test-Path -LiteralPath $nv) { $c0.nvsmi = $nv; break }
        }
        $found = @()
        if ($c0.zoneClass) { $found += "zones ACPI ($($c0.zoneClass))" }
        if ($c0.gz) { $found += 'Lenovo GameZone' }
        if ($c0.lom) { $found += 'Lenovo (methodes etendues)' }
        if ($script:LhmDll -and (Test-Path -LiteralPath $script:LhmDll)) { $found += 'module capteurs integre' }
        if ($c0.hp) { $found += 'HP BIOS' }
        if ($c0.dell) { $found += 'Dell' }
        if ($c0.nvsmi) { $found += 'NVIDIA' }
        Write-Step "Capteurs de temperature : $(if ($found.Count) { $found -join ', ' } else { 'aucun expose par Windows' })"
    }
    $sw = [Diagnostics.Stopwatch]::StartNew(); $ms = [ordered]@{}; $lap = { param($k) $ms[$k] = $sw.ElapsedMilliseconds; $sw.Restart() }
    if ($c0.zoneClass -eq 'perf') {
        foreach ($z in (Q 'Win32_PerfFormattedData_Counters_ThermalZoneInformation')) {
            $c = $null
            if ($z.HighPrecisionTemperature) { $c = [math]::Round(([double]$z.HighPrecisionTemperature / 10) - 273.15, 1) }
            elseif ($z.Temperature) { $c = [math]::Round([double]$z.Temperature - 273.15, 1) }
            if ($null -ne $c -and $c -gt 5 -and $c -lt 130) { $out.zones += [ordered]@{ name = (S $z.Name) -replace '^\\_TZ\.', ''; celsius = $c } }
        }
        $out.source += 'ThermalZone'
    } elseif ($c0.zoneClass -eq 'acpi') {
        foreach ($z in (Q 'MSAcpi_ThermalZoneTemperature' 'root\wmi')) {
            $c = [math]::Round(([double]$z.CurrentTemperature / 10) - 273.15, 1)
            if ($c -gt 5 -and $c -lt 130) { $out.zones += [ordered]@{ name = (S $z.InstanceName) -replace '^ACPI\\ThermalZone\\', ''; celsius = $c } }
        }
        $out.source += 'ACPI'
    }
    & $lap 'zones'
    # Lenovo Legion / LOQ : temperatures CPU / GPU et ventilateurs via le BIOS (meme source que Legion Toolkit)
    if ($c0.gz) {
        foreach ($m in @(@('GetCPUTemp', 'CPU (capteur Lenovo)'), @('GetGPUTemp', 'GPU (capteur Lenovo)'), @('GetFan1Speed', 'Ventilateur 1'), @('GetFan2Speed', 'Ventilateur 2'))) {
            if ($c0.gzBad.ContainsKey($m[0])) { continue }
            try {
                $r = Invoke-CimMethod -InputObject $c0.gz -MethodName $m[0] -ErrorAction Stop
                $v = $null
                if ($null -ne $r.Data) { $v = [double]$r.Data } elseif ($null -ne $r.ReturnValue) { $v = [double]$r.ReturnValue }
                if ($m[0] -like '*Temp') { if ($v -gt 0 -and $v -lt 130) { $out.sensors += [ordered]@{ name = $m[1]; parent = 'Lenovo'; celsius = $v } } }
                elseif ($v -gt 0 -and $v -lt 15000) { $out.fans += [ordered]@{ name = $m[1]; rpm = $v } }
            } catch { $c0.gzBad[$m[0]] = $true }
        }
        $out.source += 'Lenovo GameZone'
    }
    # Legion recents : le BIOS renvoie 0 a GetCPUTemp, la valeur est lue par GetFeatureValue (identifiants Legion Toolkit)
    $lenCpu = @($out.sensors | Where-Object { $_.name -eq 'CPU (capteur Lenovo)' }).Count -gt 0
    $lenRaw = @()
    if ($c0.lom -and -not $c0.lomBad -and -not $lenCpu) {
        $okAny = $false
        foreach ($f in @(@(0x05040000, 'CPU (capteur Lenovo)', 't'), @(0x05050000, 'GPU (capteur Lenovo)', 't'), @(0x04030001, 'Ventilateur CPU', 'f'), @(0x04030002, 'Ventilateur GPU', 'f'))) {
            try {
                $r = Invoke-CimMethod -InputObject $c0.lom -MethodName 'GetFeatureValue' -Arguments @{ IDs = [int]$f[0] } -ErrorAction Stop
                $v = $null; if ($null -ne $r.Value) { $v = [double]$r.Value } elseif ($null -ne $r.Data) { $v = [double]$r.Data }
                $lenRaw += ('{0:X8}={1}' -f $f[0], $v)
                if ($f[2] -eq 't' -and $v -gt 0 -and $v -lt 130) { $out.sensors += [ordered]@{ name = $f[1]; parent = 'Lenovo'; celsius = $v }; $okAny = $true }
                elseif ($f[2] -eq 'f' -and $v -gt 0 -and $v -lt 15000) { $out.fans += [ordered]@{ name = $f[1]; rpm = $v }; $okAny = $true }
            } catch { $lenRaw += ('{0:X8}=erreur' -f $f[0]) }
        }
        if ($okAny) { $out.source += 'Lenovo (methodes etendues)' } elseif ($c0.lenLogged) { $c0.lomBad = $true }
    }
    if (($c0.gz -or $c0.lom) -and -not $c0.lenLogged) {
        $c0.lenLogged = $true
        $g = @($out.sensors | Where-Object { $_.parent -eq 'Lenovo' } | ForEach-Object { "$($_.name)=$($_.celsius)" })
        Write-Step "Lenovo : $(if ($g.Count) { $g -join ', ' } else { 'aucune temperature' }) $(if ($lenRaw.Count) { '[' + ($lenRaw -join ' ') + ']' })"
    }
    & $lap 'lenovo'
    # HP (gammes professionnelles) : capteurs numeriques du BIOS
    if ($c0.hp) {
        foreach ($sn in (Q 'HP_BIOSNumericSensor' 'root\HP\InstrumentedBIOS')) {
            $v = N $sn.CurrentReading
            if ($null -eq $v) { continue }
            if ($sn.BaseUnits -eq 2 -and $v -gt 0 -and $v -lt 130) { $out.sensors += [ordered]@{ name = S $sn.Name; parent = 'HP'; celsius = $v } }
            elseif ($sn.BaseUnits -eq 19) { $out.fans += [ordered]@{ name = S $sn.Name; rpm = $v } }
        }
        $out.source += 'HP BIOS'
    }
    & $lap 'hp'
    # Dell (si Dell Command | Monitor est installe)
    if ($c0.dell) {
        foreach ($sn in (Q 'DCIM_NumericSensor' 'root\dcim\sysman')) {
            $v = N $sn.CurrentReading
            if ($null -eq $v) { continue }
            if ($sn.UnitModifier) { $v = $v * [math]::Pow(10, [int]$sn.UnitModifier) }
            if ($sn.BaseUnits -eq 2 -and $v -gt 0 -and $v -lt 130) { $out.sensors += [ordered]@{ name = S $sn.ElementName; parent = 'Dell'; celsius = $v } }
            elseif ($sn.BaseUnits -eq 19) { $out.fans += [ordered]@{ name = S $sn.ElementName; rpm = $v } }
        }
        $out.source += 'Dell'
    }
    & $lap 'dell'
    # Carte graphique NVIDIA (outil installe avec le pilote)
    if ($c0.nvsmi) {
        try {
            # nvidia-smi est lent a lancer (surtout sous charge) : valeur gardee 3 s
            if (-not $c0.nvAt -or ((Get-Date) - $c0.nvAt).TotalSeconds -ge 3) { $c0.nvLine = @(& $c0.nvsmi --query-gpu=name,temperature.gpu,fan.speed --format=csv,noheader,nounits 2>$null)[0]; $c0.nvAt = Get-Date }
            $l = $c0.nvLine
            if ($l) {
                $pp = ([string]$l).Split(',')
                $t = N ($pp[1].Trim())
                if ($t -gt 0) { $out.sensors += [ordered]@{ name = "GPU $($pp[0].Trim())"; parent = 'NVIDIA'; celsius = $t } }
            }
        } catch {}
        $out.source += 'NVIDIA'
    }
    & $lap 'nvidia'
    # LibreHardwareMonitor : presence reverifiee au plus toutes les 30 s (il peut etre lance en cours de route)
    $hmRun = $false
    $lhmEvery = 30
    if ($c0.lhmNs -or $c0.lhmWeb -or ((Get-Date) - $c0.lhmAt).TotalSeconds -gt $lhmEvery) {
        $c0.lhmAt = Get-Date
        # recherche couteuse : seulement si LibreHardwareMonitor / OpenHardwareMonitor tourne
        $hmRun = $c0.lhmNs -or $c0.lhmWeb -or (@(Get-Process -Name 'LibreHardwareMonitor', 'OpenHardwareMonitor' -ErrorAction SilentlyContinue).Count -gt 0)
    }
    if ($hmRun) {
        $found = $null
        foreach ($ns in @('root\LibreHardwareMonitor', 'root\OpenHardwareMonitor')) {
            $sens = @(Q 'Sensor' $ns)
            if ($sens.Count -gt 0) {
                $found = $ns
                $out.source += ($ns -replace 'root\\', '')
                foreach ($s in $sens) {
                    if ($s.SensorType -eq 'Temperature' -and $s.Value -gt 0 -and (S $s.Name) -notmatch $script:NotTempRx) { $out.sensors += [ordered]@{ name = S $s.Name; parent = S $s.Parent; celsius = [math]::Round([double]$s.Value, 1) } }
                    elseif ($s.SensorType -eq 'Fan') { $out.fans += [ordered]@{ name = S $s.Name; rpm = [math]::Round([double]$s.Value) } }
                }
                break
            }
        }
        $c0.lhmNs = $found
        # versions recentes : lecture par le « serveur web distant » de LibreHardwareMonitor (port 8085)
        if (-not $found) {
            $c0.lhmWeb = $false
            try {
                $req = [Net.WebRequest]::Create('http://localhost:8085/data.json'); $req.Timeout = 500
                $resp = $req.GetResponse(); $txt = (New-Object IO.StreamReader($resp.GetResponseStream())).ReadToEnd(); $resp.Close()
                $root = $txt | ConvertFrom-Json
                $c0.lhmWeb = $true
                $out.source += 'LibreHardwareMonitor (web)'
                $stack = New-Object System.Collections.Stack
                $stack.Push(@($root, 0, ''))
                while ($stack.Count -gt 0) {
                    $it = $stack.Pop(); $node = $it[0]; $depth = $it[1]; $hw = $it[2]
                    if ($depth -eq 2) { $hw = S $node.Text }
                    $img = S $node.ImageURL; $typ = S $node.Type
                    $val = S $node.Value
                    if (($typ -eq 'Temperature' -or $img -like '*temperature*') -and (S $node.Text) -notmatch $script:NotTempRx -and $val -match '(-?\d+(?:[\.,]\d+)?)\s*°?C') {
                        $c = [double]($Matches[1] -replace ',', '.')
                        if ($c -gt 0 -and $c -lt 130) { $out.sensors += [ordered]@{ name = S $node.Text; parent = $hw; celsius = [math]::Round($c, 1) } }
                    } elseif (($typ -eq 'Fan' -or $img -like '*fan*') -and $val -match '(\d+(?:[\.,]\d+)?)\s*RPM') {
                        $out.fans += [ordered]@{ name = S $node.Text; rpm = [math]::Round([double]($Matches[1] -replace ',', '.')) }
                    }
                    foreach ($ch in @($node.Children)) { if ($ch) { $stack.Push(@($ch, ($depth + 1), $hw)) } }
                }
            } catch { $c0.lhmWeb = $false }
        }
    }
    & $lap 'lhm'
    if ($c0.fanClass) { foreach ($f in (Q 'Win32_Fan')) { if ($f.DesiredSpeed) { $out.fans += [ordered]@{ name = S $f.Name; rpm = [double]$f.DesiredSpeed } } } }
    # charge et performance CPU : compteurs bruts (rapides) compares a la lecture precedente ; compteurs « formates » (lents) en secours
    $raw = $null; try { $raw = @(Get-CimInstance -ClassName Win32_PerfRawData_Counters_ProcessorInformation -Filter "Name='_Total'" -ErrorAction Stop)[0] } catch {}
    $prev = $c0.cpuRaw
    if ($raw) { $c0.cpuRaw = @{ idle = [double]$raw.PercentIdleTime; ts = [double]$raw.Timestamp_Sys100NS; perf = [double]$raw.PercentProcessorPerformance; base = [double]$raw.PercentProcessorPerformance_Base; mhz = [double]$raw.ProcessorFrequency } }
    if ($raw -and $prev -and ($c0.cpuRaw.ts - $prev.ts) -gt 0) {
        $dt = $c0.cpuRaw.ts - $prev.ts
        $out.cpuLoad = [math]::Max(0, [math]::Min(100, [math]::Round(100 * (1 - ($c0.cpuRaw.idle - $prev.idle) / $dt))))
        $db = $c0.cpuRaw.base - $prev.base
        if ($db -gt 0) { $out.cpuPerf = [math]::Round(($c0.cpuRaw.perf - $prev.perf) / $db) }
        $out.cpuMHz = $c0.cpuRaw.mhz
    } else {
        $p = @(Q 'Win32_PerfFormattedData_PerfOS_Processor' -Filter "Name='_Total'")[0]
        if ($p) { $out.cpuLoad = N $p.PercentProcessorTime }
        $pi = @(Q 'Win32_PerfFormattedData_Counters_ProcessorInformation' -Filter "Name='_Total'")[0]
        if ($pi) { $out.cpuPerf = N $pi.PercentProcessorPerformance; $out.cpuMHz = N $pi.ProcessorFrequency }
    }
    if ($c0.maxMHz -and $null -ne $out.cpuPerf) { $out.cpuMHz = [math]::Round($c0.maxMHz * $out.cpuPerf / 100) }
    & $lap 'cpu'; $out.ms = $ms
    # module capteurs integre : lu s'il est ouvert ; ouvert automatiquement (une fois) quand Windows ne donne pas la
    # temperature du processeur et que le pilote PawnIO est deja present (sinon : bouton dans le test de ventilation)
    $isCpu = { param($x) "$($x.name) $($x.parent)" -notmatch '(?i)gpu|nvidia|geforce|radeon|rtx|gtx|quadro|arc' }
    $cpuT = ($out.zones.Count -gt 0) -or (@($out.sensors | Where-Object { & $isCpu $_ }).Count -gt 0)
    if (-not $cpuT -and -not $c0.lhmTried -and (Test-IsAdmin) -and (Test-PawnIO)) { $c0.lhmTried = $true; [void](Open-Sensors) }
    if ($script:Lhm) {
        $before = $out.sensors.Count
        Read-Sensors $out
        $cpuT = $cpuT -or (@($out.sensors | Select-Object -Skip $before | Where-Object { & $isCpu $_ }).Count -gt 0)
    }
    $out.cpuTemp = $cpuT
    $out.lhm = Get-LhmStatus
    return $out
}

# ---------------------------------------------------------------- reseau

# ---- Wi-Fi : balayage force (API Windows WLAN) + lecture de la liste des reseaux
$script:WlanType = $false
function Invoke-WlanScan {
    if (-not $script:WlanType) {
        try {
            Add-Type -ErrorAction Stop -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public static class IzWlan {
  [DllImport("wlanapi.dll")] static extern int WlanOpenHandle(uint v, IntPtr r, out uint nv, out IntPtr h);
  [DllImport("wlanapi.dll")] static extern int WlanCloseHandle(IntPtr h, IntPtr r);
  [DllImport("wlanapi.dll")] static extern int WlanEnumInterfaces(IntPtr h, IntPtr r, out IntPtr list);
  [DllImport("wlanapi.dll")] static extern int WlanScan(IntPtr h, ref Guid g, IntPtr ssid, IntPtr ie, IntPtr r);
  [DllImport("wlanapi.dll")] static extern void WlanFreeMemory(IntPtr p);
  public static int Scan() {
    uint nv; IntPtr h; int ok = 0, last = 0;
    if (WlanOpenHandle(2, IntPtr.Zero, out nv, out h) != 0) return -1;
    try {
      IntPtr list; if (WlanEnumInterfaces(h, IntPtr.Zero, out list) != 0) return -2;
      int count = Marshal.ReadInt32(list);
      for (int i = 0; i < count; i++) {
        IntPtr item = new IntPtr(list.ToInt64() + 8 + i * 532);
        Guid g = (Guid)Marshal.PtrToStructure(item, typeof(Guid));
        last = WlanScan(h, ref g, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
        if (last == 0) ok++;
      }
      WlanFreeMemory(list);
    } finally { WlanCloseHandle(h, IntPtr.Zero); }
    return ok > 0 ? ok : -1000 - last;
  }
}
"@
            $script:WlanType = $true
        } catch { return -3 }
    }
    try { return [IzWlan]::Scan() } catch { return -4 }
}
function Get-WifiNetworks {
    $sc = Invoke-WlanScan
    if ($sc -gt 0) { Start-Sleep -Milliseconds 4500 }
    $nets = @(& netsh.exe wlan show networks mode=bssid 2>$null)
    $txt = $nets -join "`n"
    $blocked = ($txt -match '(?i)location|localisation|emplacement') -and -not ($txt -match '(?m)^SSID\s+\d+')
    return [ordered]@{ count = @($nets | Where-Object { $_ -match '^SSID\s+\d+\s*:' }).Count; scanned = ($sc -gt 0); blocked = $blocked; scanCode = $sc }
}
# autorisation « Localisation » ouverte temporairement (Windows 11 24H2), valeurs d'origine restaurees juste apres
$script:LocKeys = @('HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\location',
                    'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\location',
                    'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\location\NonPackaged')
function Enable-TempLocation {
    $saved = @()
    foreach ($k in $script:LocKeys) {
        $old = $null; $had = $false
        try { $old = (Get-ItemProperty -LiteralPath $k -Name Value -ErrorAction Stop).Value; $had = $true } catch {}
        $saved += ,@($k, $had, $old)
        try { if (-not (Test-Path -LiteralPath $k)) { New-Item -Path $k -Force | Out-Null }; Set-ItemProperty -LiteralPath $k -Name Value -Value 'Allow' -Type String -ErrorAction Stop } catch {}
    }
    $svc = Get-Service lfsvc -ErrorAction SilentlyContinue
    $wasStopped = $svc -and $svc.Status -ne 'Running'
    if ($wasStopped) { try { Start-Service lfsvc -ErrorAction Stop } catch {} }
    Start-Sleep -Milliseconds 800
    return @{ keys = $saved; svcStopped = $wasStopped }
}
function Restore-TempLocation($saved) {
    if (-not $saved) { return }
    foreach ($e in $saved.keys) {
        try {
            if ($e[1]) { Set-ItemProperty -LiteralPath $e[0] -Name Value -Value $e[2] -ErrorAction Stop }
            else { Remove-ItemProperty -LiteralPath $e[0] -Name Value -ErrorAction SilentlyContinue }
        } catch {}
    }
    if ($saved.svcStopped) { try { Stop-Service lfsvc -Force -ErrorAction SilentlyContinue } catch {} }
}

function Get-NetworkInfo {
    $out = [ordered]@{ adapters = @(); wifi = [ordered]@{ present = $false; enabled = $false; connected = $false; ssid = ''; signal = $null; networksVisible = $null; radioOff = $false; adapter = ''; scanned = $false; locationBlocked = $false; locationFixed = $false; lanSwitch = $false }; bluetooth = [ordered]@{ present = $false; devices = @(); service = '' }; ethernet = @(); internet = $false }
    $ads = @()
    try { $ads = @(Get-NetAdapter -Physical -ErrorAction Stop) } catch {}
    foreach ($a in $ads) {
        $desc = S $a.InterfaceDescription
        $isWifi = ([string]$a.PhysicalMediaType -match '802\.11') -or ($a.NdisPhysicalMedium -eq 9) -or ($desc -match 'Wi-?Fi|Wireless|WLAN|802\.11')
        $isBt = $desc -match 'Bluetooth'
        $info = [ordered]@{ name = S $a.Name; description = $desc; status = [string]$a.Status; media = [string]$a.MediaConnectionState; speed = S $a.LinkSpeed; mac = S $a.MacAddress; type = $(if ($isWifi) { 'wifi' } elseif ($isBt) { 'bluetooth' } else { 'ethernet' }) }
        $out.adapters += $info
        if ($isWifi) {
            $out.wifi.present = $true; $out.wifi.adapter = $desc
            if ([string]$a.Status -ne 'Disabled') { $out.wifi.enabled = $true }
        } elseif (-not $isBt -and $desc -notmatch 'Virtual|VPN|TAP|Hyper-V|VMware|VirtualBox|Loopback|WAN Miniport') {
            $out.ethernet += $info
        }
    }
    if ($out.wifi.present) {
        try {
            $iface = (& netsh.exe wlan show interfaces 2>$null) -join "`n"
            if ($iface -match '(?m)^\s*SSID\s*:\s*(.+)$') { $out.wifi.ssid = $Matches[1].Trim(); $out.wifi.connected = $true }
            if ($iface -match '(?m)^\s*Signal\s*:\s*(\d+)\s*%') { $out.wifi.signal = [int]$Matches[1] }
            if ($iface -match '(?i)(Software Off|Hardware Off|Logiciel d.sactiv|Mat.riel d.sactiv|Logiciel\s*:?\s*D.sactiv|Mat.riel\s*:?\s*D.sactiv)') { $out.wifi.radioOff = $true }
            if (-not $out.wifi.connected -and $out.wifi.enabled) {
                # le PC est souvent en filaire : la carte Wi-Fi ne cherche pas d'elle-meme, on lance un balayage
                $r = Get-WifiNetworks
                if ($r.blocked) {
                    # Windows 11 24H2 : la liste des reseaux exige l'autorisation « Localisation » -> ouverte le temps du test puis restauree
                    $out.wifi.locationBlocked = $true
                    $saved = Enable-TempLocation
                    try { $r = Get-WifiNetworks; if (-not $r.blocked) { $out.wifi.locationBlocked = $false; $out.wifi.locationFixed = $true } }
                    finally { Restore-TempLocation $saved }
                }
                $out.wifi.scanned = $r.scanned
                $out.wifi.networksVisible = $r.count
                Write-Step "Wi-Fi : $($r.count) reseau(x) visible(s)$(if ($out.wifi.locationFixed) { ' (localisation ouverte le temps du test)' })$(if ($out.wifi.locationBlocked) { ' - liste bloquee par Windows (Localisation)' })"
            }
        } catch { Write-Step "Wi-Fi : erreur de lecture ($($_.Exception.Message))" 'Yellow' }
        # options BIOS « LAN/WLAN switching » (HP, Lenovo, Dell) : le Wi-Fi est coupe tant qu'un cable reseau est branche
        $ethUp = @($out.ethernet | Where-Object { $_.status -eq 'Up' }).Count -gt 0
        if ($ethUp -and -not $out.wifi.connected -and -not ($out.wifi.networksVisible -gt 0) -and -not $out.wifi.locationBlocked) {
            $wa = @($out.adapters | Where-Object { $_.type -eq 'wifi' })[0]
            if ($out.wifi.radioOff -or -not $out.wifi.enabled -or ($wa -and $wa.status -notin @('Up', 'Disconnected'))) { $out.wifi.lanSwitch = $true }
        }
    }
    $bt = @(Q 'Win32_PnPEntity' -Filter "PNPClass='Bluetooth'")
    foreach ($b in $bt) { $out.bluetooth.devices += [ordered]@{ name = S $b.Name; status = S $b.Status; error = [int]$b.ConfigManagerErrorCode } }
    $radios = @($bt | Where-Object { $_.Name -notmatch 'Enumerator|RFCOMM|Microsoft Bluetooth LE|Avrcp|Hands-Free|A2DP|Audio|Device \(' })
    $out.bluetooth.present = ($radios.Count -gt 0)
    try { $out.bluetooth.service = [string](Get-Service bthserv -ErrorAction Stop).Status } catch {}
    try {
        $ping = New-Object Net.NetworkInformation.Ping
        $r = $ping.Send('1.1.1.1', 1500)
        $out.internet = ($r.Status -eq 'Success')
        if (-not $out.internet) { $r = $ping.Send('8.8.8.8', 1500); $out.internet = ($r.Status -eq 'Success') }
    } catch {}
    return $out
}

# ---------------------------------------------------------------- peripheriques / pilotes / Windows

function Get-DeviceErrors {
    $list = @(Q 'Win32_PnPEntity' -Filter 'ConfigManagerErrorCode <> 0' | ForEach-Object {
        [ordered]@{ name = S $_.Name; class = S $_.PNPClass; code = [int]$_.ConfigManagerErrorCode; id = S $_.PNPDeviceID }
    })
    return [ordered]@{ errors = $list; total = @(Q 'Win32_PnPEntity').Count }
}

function Get-Activation {
    $out = [ordered]@{ licensed = $false; status = $null; name = ''; channel = ''; oemKey = $false; oemKeyEnd = '' }
    $p = @(Q 'SoftwareLicensingProduct' -Filter "ApplicationID='55c92734-d682-4d71-983e-d6ec3f16059f' AND PartialProductKey IS NOT NULL")
    $lic = @($p | Where-Object { $_.LicenseStatus -eq 1 })
    $sel = $(if ($lic.Count -gt 0) { $lic[0] } elseif ($p.Count -gt 0) { $p[0] } else { $null })
    if ($sel) { $out.status = [int]$sel.LicenseStatus; $out.licensed = ($sel.LicenseStatus -eq 1); $out.name = S $sel.Name; $out.channel = S $sel.ProductKeyChannel }
    $svc = @(Q 'SoftwareLicensingService')[0]
    if ($svc -and (S $svc.OA3xOriginalProductKey)) { $k = S $svc.OA3xOriginalProductKey; $out.oemKey = $true; $out.oemKeyEnd = $k.Substring([math]::Max(0, $k.Length - 5)) }
    return $out
}

function Get-MemTest {
    $out = [ordered]@{ found = $false; ok = $null; date = ''; message = '' }
    try {
        $e = Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = 'Microsoft-Windows-MemoryDiagnostics-Results' } -MaxEvents 1 -ErrorAction Stop
        if ($e) { $out.found = $true; $out.ok = ($e.Id -eq 1101 -or $e.Id -eq 1201); $out.date = Format-Date $e.TimeCreated; $out.message = S $e.Message; $out.eventId = $e.Id }
    } catch {}
    return $out
}

# ---------------------------------------------------------------- ports & ecrans

function Get-UsbSnapshot {
    $list = @(Q 'Win32_PnPEntity' -Filter "PNPDeviceID LIKE 'USB%'" | ForEach-Object { [ordered]@{ id = S $_.PNPDeviceID; name = S $_.Name; class = S $_.PNPClass } })
    return [ordered]@{ devices = $list }
}

function Get-Displays {
    $tech = @{ 0 = 'VGA'; 1 = 'S-Video'; 2 = 'Composite'; 3 = 'Composante'; 4 = 'DVI'; 5 = 'HDMI'; 6 = 'LVDS (interne)'; 8 = 'D-Jpn'; 9 = 'SDI'; 10 = 'DisplayPort'; 11 = 'eDP (interne)'; 12 = 'UDI'; 13 = 'UDI (interne)'; 14 = 'SDTV'; 15 = 'Miracast'; 16 = 'Indirect' }
    $ids = @{}
    foreach ($m in (Q 'WmiMonitorID' 'root\wmi')) {
        $name = ''
        if ($m.UserFriendlyName) { $name = (-join ($m.UserFriendlyName | Where-Object { $_ -gt 0 } | ForEach-Object { [char]$_ })).Trim() }
        $manu = ''
        if ($m.ManufacturerName) { $manu = (-join ($m.ManufacturerName | Where-Object { $_ -gt 0 } | ForEach-Object { [char]$_ })).Trim() }
        $ids[[string]$m.InstanceName] = "$manu $name".Trim()
    }
    $list = @()
    foreach ($c in (Q 'WmiMonitorConnectionParams' 'root\wmi')) {
        $v = [int64]$c.VideoOutputTechnology
        $internal = ($v -eq 2147483648 -or $v -eq -2147483648 -or $v -eq 6 -or $v -eq 11 -or $v -eq 13)
        $label = $(if ($tech.ContainsKey([int]($v -band 0xFF)) -and -not ($v -eq 2147483648 -or $v -eq -2147483648)) { $tech[[int]($v -band 0xFF)] } elseif ($internal) { 'Interne' } else { "Type $v" })
        $list += [ordered]@{ instance = S $c.InstanceName; name = $ids[[string]$c.InstanceName]; connection = $label; code = $v; internal = $internal; active = [bool]$c.Active }
    }
    return [ordered]@{ displays = $list }
}

function Get-Brightness {
    $b = @(Q 'WmiMonitorBrightness' 'root\wmi')[0]
    if (-not $b) { return [ordered]@{ supported = $false; current = $null } }
    return [ordered]@{ supported = $true; current = [int]$b.CurrentBrightness }
}

function Set-Brightness {
    param([int]$Level)
    $Level = [math]::Max(0, [math]::Min(100, $Level))
    try {
        $m = @(Get-CimInstance -Namespace root\wmi -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop)
        if ($m.Count -eq 0) { return [ordered]@{ ok = $false; error = 'Non supporte (ecran externe ou pilote)' } }
        foreach ($x in $m) { Invoke-CimMethod -InputObject $x -MethodName WmiSetBrightness -Arguments @{ Timeout = [uint32]1; Brightness = [byte]$Level } -ErrorAction Stop | Out-Null }
        return [ordered]@{ ok = $true; level = $Level }
    } catch { return [ordered]@{ ok = $false; error = $_.Exception.Message } }
}

# ---------------------------------------------------------------- benchmarks (winsat)

# Les mesures winsat (~1 min) tournent dans un processus a part : le moteur reste disponible.
function Start-BenchJob {
    $drive = ($env:SystemDrive).TrimEnd(':')
    $id = 'bench' + [guid]::NewGuid().ToString('N').Substring(0, 10)
    $dir = Join-Path $env:TEMP "izyos_$id"
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
    $f = @{ r = (Join-Path $dir 'r.txt'); w = (Join-Path $dir 'w.txt'); x = (Join-Path $dir 'x.txt'); m = (Join-Path $dir 'm.txt') }
    $cmd = "/d /c winsat mem > `"$($f.m)`" 2>&1 & winsat disk -seq -read -drive $drive > `"$($f.r)`" 2>&1 & winsat disk -seq -write -drive $drive > `"$($f.w)`" 2>&1 & winsat disk -ran -read -drive $drive > `"$($f.x)`" 2>&1"
    $p = Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\cmd.exe') -ArgumentList $cmd -WindowStyle Hidden -PassThru
    $script:Jobs[$id] = @{ type = 'bench'; proc = $p; files = $f; dir = $dir; started = Get-Date; drive = $drive }
    return [ordered]@{ job = $id }
}

function Read-WinsatValue {
    param([string]$File, [string]$Pattern)
    if (-not (Test-Path -LiteralPath $File)) { return $null }
    $t = ''
    try { $t = [IO.File]::ReadAllText($File) } catch { return $null }
    if ($t -match $Pattern) { return [double]($Matches[1] -replace ',', '.') }
    return $null
}

function Get-BenchJobStatus {
    param($J)
    $elapsed = [math]::Round(((Get-Date) - $J.started).TotalSeconds)
    $stage = 'mem'
    if (Test-Path -LiteralPath $J.files.x) { $stage = 'random' } elseif (Test-Path -LiteralPath $J.files.w) { $stage = 'write' } elseif (Test-Path -LiteralPath $J.files.r) { $stage = 'read' }
    $done = $J.proc.HasExited
    if (-not $done -and $elapsed -gt 240) { try { $J.proc.Kill() } catch {}; $done = $true }
    if (-not $done) { return [ordered]@{ done = $false; elapsed = $elapsed; stage = $stage } }
    $out = [ordered]@{
        done = $true; elapsed = $elapsed; drive = $J.drive
        memMBs = (Read-WinsatValue $J.files.m 'Memory Performance\s+([\d\.,]+)\s*MB/s')
        readMBs = (Read-WinsatValue $J.files.r 'Sequential\s+[\d\.]+\s+Read\s+([\d\.,]+)\s*MB/s')
        writeMBs = (Read-WinsatValue $J.files.w 'Sequential\s+[\d\.]+\s+Write\s+([\d\.,]+)\s*MB/s')
        randomReadMBs = (Read-WinsatValue $J.files.x 'Random\s+[\d\.]+\s+Read\s+([\d\.,]+)\s*MB/s')
        raw = ''
    }
    if ($null -eq $out.readMBs -and (Test-Path -LiteralPath $J.files.r)) { try { $out.raw = (([IO.File]::ReadAllText($J.files.r) -split "`n" | Select-Object -Last 4) -join ' | ').Trim() } catch {} }
    Remove-Item -LiteralPath $J.dir -Recurse -Force -ErrorAction SilentlyContinue
    return $out
}


# ---------------------------------------------------------------- diagnostic approfondi (2.7)

# Historique des pannes : journaux Windows des 30 derniers jours
function Get-EventHistory {
    param([int]$Days = 30)
    $since = (Get-Date).AddDays(-$Days)
    $o = [ordered]@{ days = $Days; bsod = 0; unexpected = 0; wheaFatal = 0; wheaCorrected = 0; diskErrors = 0; ntfs = 0; gpuResets = 0; appCrashes = 0; minidumps = 0; items = @(); error = '' }
    $add = { param($kind, $e, $txt) if ($o.items.Count -lt 40) { $o.items += [ordered]@{ kind = $kind; date = $e.TimeCreated.ToString('s'); id = $e.Id; source = S $e.ProviderName; text = $txt } } }
    try {
        $ev = @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; StartTime = $since; Id = @(41, 1001, 6008, 7, 11, 51, 153, 55, 4101, 1, 17, 18, 19, 47) } -ErrorAction SilentlyContinue)
        foreach ($e in $ev) {
            $p = [string]$e.ProviderName
            if ($e.Id -eq 1001 -and $p -match 'WER-SystemErrorReporting|BugCheck') { $o.bsod++; & $add 'bsod' $e 'Écran bleu (arrêt critique)' }
            elseif ($e.Id -eq 41 -and $p -match 'Kernel-Power') { $o.unexpected++; & $add 'power' $e 'Redémarrage sans arrêt propre (coupure, plantage ou batterie vide)' }
            elseif ($e.Id -eq 6008) { }
            elseif ($p -match 'WHEA') {
                if ($e.Id -in @(1, 18)) { $o.wheaFatal++; & $add 'whea' $e 'Erreur matérielle fatale (processeur / mémoire / PCIe)' }
                elseif ($e.Id -in @(17, 19, 47)) { $o.wheaCorrected++; if ($o.wheaCorrected -le 5) { & $add 'whea-c' $e 'Erreur matérielle corrigée (processeur / mémoire / PCIe)' } }
            }
            elseif ($p -match '^(disk|stornvme|storahci|iaStorA|iaStorAC|nvme)$' -and $e.Id -in @(7, 11, 51, 153)) { $o.diskErrors++; if ($o.diskErrors -le 5) { & $add 'disk' $e $(if ($e.Id -eq 7) { 'Bloc défectueux sur le disque' } elseif ($e.Id -eq 153) { 'Opération disque relancée (délai dépassé)' } else { 'Erreur de lecture / écriture disque' }) } }
            elseif ($p -match 'Ntfs' -and $e.Id -eq 55) { $o.ntfs++; & $add 'ntfs' $e 'Structure du système de fichiers corrompue' }
            elseif ($e.Id -eq 4101 -and $p -match 'Display') { $o.gpuResets++; if ($o.gpuResets -le 3) { & $add 'gpu' $e 'Pilote graphique redémarré (plantage carte graphique)' } }
        }
    } catch { $o.error = $_.Exception.Message }
    try { $o.appCrashes = @(Get-WinEvent -FilterHashtable @{ LogName = 'Application'; StartTime = $since; Id = 1000 } -ErrorAction SilentlyContinue).Count } catch {}
    try { $o.minidumps = @(Get-ChildItem -LiteralPath (Join-Path $env:SystemRoot 'Minidump') -Filter '*.dmp' -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTime -gt $since }).Count } catch {}
    $o.items = @($o.items | Sort-Object { $_.date } -Descending)
    return $o
}

# Ecrans : donnees EDID brutes (fabricant, reference de la dalle, date de fabrication, taille), decodees par le moteur
function Get-PanelEdid {
    $list = @()
    $conn = @{}
    foreach ($c in (Q 'WmiMonitorConnectionParams' 'root\wmi')) { $conn[[string]$c.InstanceName] = [int64]$c.VideoOutputTechnology }
    foreach ($m in (Q 'WmiMonitorID' 'root\wmi')) {
        $inst = [string]$m.InstanceName
        $key = 'HKLM:\SYSTEM\CurrentControlSet\Enum\' + ($inst -replace '_\d+$', '') + '\Device Parameters'
        $edid = $null; try { $edid = (Get-ItemProperty -LiteralPath $key -Name EDID -ErrorAction Stop).EDID } catch {}
        $v = $conn[$inst]
        $internal = ($v -eq 2147483648 -or $v -eq -2147483648 -or $v -eq 6 -or $v -eq 11 -or $v -eq 13)
        $list += [ordered]@{ instance = $inst; internal = $internal; edid = $(if ($edid) { [Convert]::ToBase64String([byte[]]$edid) } else { '' }) }
    }
    return [ordered]@{ panels = $list }
}

# Equipements particuliers : empreintes, Windows Hello (camera IR), lecteur de cartes a puce, NFC, capteurs
function Get-SpecialDevices {
    $out = @()
    $rules = @(
        @('Biometric', '', 'Lecteur d''empreintes'),
        @('SmartCardReader', '', 'Lecteur de cartes à puce'),
        @('Proximity', '', 'NFC'),
        @('', '(?i)\bNFC\b', 'NFC'),
        @('Camera', '(?i)\bIR\b|infrared|infrarouge', 'Caméra infrarouge (Windows Hello)'),
        @('Image', '(?i)\bIR\b|infrared|infrarouge', 'Caméra infrarouge (Windows Hello)'),
        @('Sensor', '', 'Capteur'),
        @('', '(?i)fingerprint|empreinte', 'Lecteur d''empreintes'),
        @('', '(?i)WWAN|LTE|4G|5G|Mobile Broadband|haut d.bit mobile', 'Modem 4G / 5G'),
        @('', '(?i)Thunderbolt', 'Contrôleur Thunderbolt')
    )
    $devs = @(); try { $devs = @(Get-PnpDevice -PresentOnly -ErrorAction Stop) } catch {}
    $seen = @{}
    foreach ($d in $devs) {
        foreach ($r in $rules) {
            $clsOk = (-not $r[0]) -or ([string]$d.Class -eq $r[0])
            $nameOk = (-not $r[1]) -or ("$($d.FriendlyName)" -match $r[1])
            if ($clsOk -and $nameOk -and ($r[0] -or $r[1])) {
                $k = "$($r[2])|$($d.InstanceId)"
                if (-not $seen.ContainsKey($k) -and -not $seen.ContainsKey([string]$d.InstanceId)) {
                    $seen[$k] = 1; $seen[[string]$d.InstanceId] = 1
                    $out += [ordered]@{ kind = $r[2]; name = S $d.FriendlyName; cls = S $d.Class; status = S $d.Status; ok = ([string]$d.Status -eq 'OK') }
                }
                break
            }
        }
    }
    return [ordered]@{ devices = $out }
}

# Volumes amovibles (cle USB de test) : lettre et taille, pour mesurer la vitesse du port
function Get-RemovableVolumes {
    $l = @()
    foreach ($v in (Q 'Win32_LogicalDisk' -Filter 'DriveType=2')) { if ($v.Size) { $l += [ordered]@{ letter = S $v.DeviceID; label = S $v.VolumeName; sizeGB = [math]::Round([double]$v.Size / 1GB, 1); freeGB = [math]::Round([double]$v.FreeSpace / 1GB, 1) } } }
    return [ordered]@{ volumes = $l }
}

# ---------------------------------------------------------------- ajouts 2.0 (anciennement dans le routeur)

function Get-EthernetAdapters {
    $list = @()
    try {
        $list = @(Get-NetAdapter -Physical -ErrorAction Stop | Where-Object { -not (([string]$_.PhysicalMediaType -match '802\.11') -or ($_.NdisPhysicalMedium -eq 9) -or ($_.InterfaceDescription -match 'Wi-?Fi|Wireless|WLAN|Bluetooth|Virtual|VPN|TAP|Hyper-V|VMware|VirtualBox')) } | ForEach-Object {
            [ordered]@{ name = S $_.Name; description = S $_.InterfaceDescription; status = [string]$_.Status; media = [string]$_.MediaConnectionState; speed = S $_.LinkSpeed }
        })
    } catch {}
    return [ordered]@{ adapters = $list }
}

function Get-JobStatus {
    param([string]$Id)
    if (-not $Id -or -not $script:Jobs.ContainsKey($Id)) { return [ordered]@{ done = $true; ok = $false; error = 'Tache inconnue (moteur redemarre ?)' } }
    $J = $script:Jobs[$Id]
    $st = $(if ($J.type -eq 'lhm') { Get-LhmJobStatus $J } else { Get-BenchJobStatus $J })
    if ($st.done) { $script:Jobs.Remove($Id) }
    return $st
}

function Get-OsCaption {
    $os = @(Q 'Win32_OperatingSystem')[0]
    if ($os) { return (S $os.Caption) }
    return 'Windows'
}

# ---------------------------------------------------------------- boucle de requêtes

$allowed = @('Get-EventHistory', 'Get-PanelEdid', 'Get-SpecialDevices', 'Get-RemovableVolumes', 'Get-PawnIOInfo', 'Test-PawnIO', 'Get-SystemInfo', 'Get-BatteryInfo', 'Get-PowerState', 'Get-SecurityInfo', 'Get-UpdatesInfo', 'Get-StorageHealth',
    'Get-Thermal', 'Get-NetworkInfo', 'Get-DeviceErrors', 'Get-Activation', 'Get-MemTest', 'Get-UsbSnapshot', 'Get-Displays',
    'Get-Brightness', 'Set-Brightness', 'Start-BenchJob', 'Get-LhmStatus', 'Start-Lhm', 'Stop-Lhm', 'Start-LhmInstall',
    'Get-EthernetAdapters', 'Get-JobStatus', 'Get-OsCaption', 'Test-IsAdmin')
[Console]::Out.WriteLine('{"ready":true}'); [Console]::Out.Flush()
while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    if (-not $line.Trim()) { continue }
    $resp = $null
    try {
        $req = $line | ConvertFrom-Json
        $fn = [string]$req.fn
        if ($allowed -notcontains $fn) { throw "fonction inconnue : $fn" }
        $a = @{}
        if ($req.args) { foreach ($p in $req.args.PSObject.Properties) { $a[$p.Name] = $p.Value } }
        $r = & $fn @a
        $json = ConvertTo-Json -InputObject $r -Depth 10 -Compress
        if (-not $json) { $json = 'null' }
        $resp = '{"ok":true,"r":' + $json + '}'
    } catch {
        $resp = ConvertTo-Json -InputObject ([ordered]@{ ok = $false; error = $_.Exception.Message }) -Compress
    }
    [Console]::Out.WriteLine($resp.Replace("`r", '').Replace("`n", ' '))
    [Console]::Out.Flush()
}
Close-Sensors
