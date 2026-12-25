$ErrorActionPreference = 'Stop'
$Identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$Principal = New-Object Security.Principal.WindowsPrincipal($Identity)
if (!$Principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    $Arguments = '-NoProfile -ExecutionPolicy Bypass -File "{0}"' -f $PSCommandPath
    $Elevated = Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $Arguments -Wait -PassThru
    exit $Elevated.ExitCode
}

$Program = Split-Path -Parent $PSScriptRoot
$SettingsPath = Join-Path (Split-Path -Parent $Program) 'administracja\server-settings.json'
if (Test-Path -LiteralPath $SettingsPath -PathType Leaf) {
    $Settings = Get-Content -LiteralPath $SettingsPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $Data = [IO.Path]::GetFullPath([string]$Settings.data_dir)
} else {
    $Data = Join-Path $Program 'data'
}
if (!(Test-Path -LiteralPath $Data -PathType Container)) {
    throw 'Nie znaleziono katalogu danych. Najpierw zainstaluj lub zainicjuj aplikację.'
}

$Secret = Read-Host 'Wklej klucz OpenAI API' -AsSecureString
$Credential = New-Object System.Net.NetworkCredential('', $Secret)
$Key = $Credential.Password.Trim()
if ($Key.Length -lt 20 -or !$Key.StartsWith('sk-')) {
    throw 'Nieprawidłowy format klucza. Poprzedni klucz pozostał bez zmian.'
}
Add-Type -AssemblyName System.Security
$Bytes = [Text.Encoding]::UTF8.GetBytes($Key)
try {
    $Protected = [Security.Cryptography.ProtectedData]::Protect(
        $Bytes, $null, [Security.Cryptography.DataProtectionScope]::LocalMachine
    )
    $KeyPath = Join-Path $Data 'openai-api-key.dpapi'
    if (!(Test-Path -LiteralPath $KeyPath)) {
        [IO.File]::WriteAllBytes($KeyPath, [byte[]]@())
    }
    $Acl = New-Object Security.AccessControl.FileSecurity
    $Acl.SetAccessRuleProtection($true, $false)
    foreach ($SidText in @('S-1-5-18','S-1-5-32-544',$Identity.User.Value)) {
        $Sid = New-Object Security.Principal.SecurityIdentifier($SidText)
        $Rule = New-Object Security.AccessControl.FileSystemAccessRule($Sid, 'FullControl', 'Allow')
        $Acl.AddAccessRule($Rule)
    }
    Set-Acl -LiteralPath $KeyPath -AclObject $Acl
    [IO.File]::WriteAllBytes($KeyPath, $Protected)
} finally {
    [Array]::Clear($Bytes, 0, $Bytes.Length)
    $Key = $null
    $Credential = $null
    $Secret.Dispose()
}
Write-Host 'Klucz zapisano w katalogu danych. Uruchom ponownie program lub zadanie MarandTechnologia.'
