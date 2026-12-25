$ErrorActionPreference = 'Stop'
$Identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$Principal = New-Object Security.Principal.WindowsPrincipal($Identity)
if (!$Principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    $Arguments = '-NoProfile -ExecutionPolicy Bypass -File "{0}"' -f $PSCommandPath
    $Elevated = Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $Arguments -Wait -PassThru
    exit $Elevated.ExitCode
}

$Program = Split-Path -Parent $PSScriptRoot
$Admin = Join-Path (Split-Path -Parent $Program) 'administracja'
$SettingsPath = Join-Path $Admin 'server-settings.json'
$ConfigPath = Join-Path $Admin 'konfiguracja.json'
if (!(Test-Path -LiteralPath $SettingsPath -PathType Leaf)) {
    throw 'Brak server-settings.json. Sprawdź lokalizację instalacji serwera.'
}
$Settings = Get-Content -LiteralPath $SettingsPath -Raw -Encoding UTF8 | ConvertFrom-Json
$TaskName = 'MarandTechnologia'
$Existing = if (Test-Path -LiteralPath $ConfigPath -PathType Leaf) {
    Get-Content -LiteralPath $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
} else { $null }
if ($Existing -and $Existing.service_name) { $TaskName = [string]$Existing.service_name }
if ($Existing -and $Existing.service_type -and $Existing.service_type -ne 'scheduled-task') {
    throw 'Konfiguracja wskazuje inny typ usługi. Skontaktuj się z administratorem.'
}
$Task = Get-ScheduledTask -TaskName $TaskName -ErrorAction Stop
$Runner = Join-Path $Admin 'run-server.ps1'
$MatchingAction = @($Task.Actions | Where-Object {
    $_.Arguments -and $_.Arguments.IndexOf($Runner, [StringComparison]::OrdinalIgnoreCase) -ge 0
})
if (!$MatchingAction.Count) { throw 'Zadanie Windows nie wskazuje na run-server.ps1 tej instalacji.' }
if ([IO.Path]::GetFullPath([string]$Settings.program_dir) -ine [IO.Path]::GetFullPath($Program)) {
    throw 'server-settings.json wskazuje inny katalog programu.'
}
if (!(Test-Path -LiteralPath (Join-Path ([string]$Settings.data_dir) 'marand.sqlite3') -PathType Leaf)) {
    throw 'Nie znaleziono bazy w katalogu danych z server-settings.json.'
}
if ($Existing) {
    foreach ($Field in @('program_dir','data_dir')) {
        if (!$Existing.$Field -or [IO.Path]::GetFullPath([string]$Existing.$Field) -ine [IO.Path]::GetFullPath([string]$Settings.$Field)) {
            throw 'Konfiguracja aktualizacji wskazuje inne katalogi niż ustawienia serwera.'
        }
    }
    $Config = $Existing
    $Backup = $ConfigPath + '.bak-' + (Get-Date -Format 'yyyyMMddHHmmssfff')
    Copy-Item -LiteralPath $ConfigPath -Destination $Backup
} else {
    $Root = Split-Path -Parent $Admin
    $BackupDir = if (Test-Path -LiteralPath 'D:\' -PathType Container) { 'D:\Kopie\Marand-Technologia' } else { Join-Path $Root 'kopie' }
    $Config = [pscustomobject]@{
        program_dir = [string]$Settings.program_dir
        data_dir = [string]$Settings.data_dir
        backup_dir = $BackupDir
        releases_dir = Join-Path $Root 'poprzednie_wersje'
        service_name = $TaskName
        node_path = [string]$Settings.node_path
        health_url = 'http://127.0.0.1:' + [string]$Settings.port + '/healthz'
        daily_keep = 14
    }
}
$Config | Add-Member -NotePropertyName service_name -NotePropertyValue $TaskName -Force
$Config | Add-Member -NotePropertyName service_type -NotePropertyValue 'scheduled-task' -Force
[IO.File]::WriteAllText($ConfigPath, ($Config | ConvertTo-Json -Depth 10), [Text.UTF8Encoding]::new($false))
Write-Host 'Zapisano konfigurację zarządzania serwerem. Można użyć STOP_SERVER.cmd i START_SERVER.cmd.'
