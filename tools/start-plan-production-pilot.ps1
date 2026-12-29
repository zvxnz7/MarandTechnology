param()
$ErrorActionPreference = 'Stop'

$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$pilot = [System.IO.Path]::GetFullPath((Join-Path $repo '..\pilot-plan-production'))
$data = Join-Path $pilot 'data'
$database = Join-Path $data 'marand-pilot.sqlite3'
$documents = Join-Path $data 'documents'
$integrationConfig = Join-Path $pilot 'integrations\config.json'
$port = 8766
$hostAddress = if ($env:MARAND_PILOT_HOST) { $env:MARAND_PILOT_HOST } else { '127.0.0.1' }

if (-not (Test-Path -LiteralPath $database)) { throw "Brak bazy pilotażu. Uruchom najpierw node tools/init-plan-production-pilot.js z katalogu repozytorium." }
if (-not (Test-Path -LiteralPath $integrationConfig)) { throw "Brak osobnej konfiguracji integracji pilotażu: $integrationConfig" }
$resolvedData = [System.IO.Path]::GetFullPath($data).TrimEnd('\')
$resolvedDatabase = [System.IO.Path]::GetFullPath($database)
if (-not $resolvedDatabase.StartsWith($resolvedData + '\', [System.StringComparison]::OrdinalIgnoreCase)) { throw "Baza nie znajduje się w katalogu danych pilotażu: $resolvedDatabase" }
if ($resolvedData -eq [System.IO.Path]::GetFullPath((Join-Path $repo 'data')).TrimEnd('\')) { throw 'Baza pilotażu wskazuje na folder danych aplikacji.' }
if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) { throw "Port $port jest już zajęty. Nie zatrzymałem istniejącego procesu." }

New-Item -ItemType Directory -Force -Path $documents | Out-Null
$node = (Get-Command node.exe -ErrorAction Stop).Source

$names = @('MARAND_DATA','MARAND_DATABASE','MARAND_DOCUMENTS_DIRECTORY','MARAND_INTEGRATION_CONFIG','MARAND_TEST_MODE','MARAND_HOST','MARAND_PORT','MARAND_UPDATER','MARAND_GITHUB_TOKEN','MARAND_GITHUB_REPO','MARAND_UPDATE_CONFIG','OPENAI_API_KEY')
$prior = @{}
foreach ($name in $names) { $prior[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
try {
  $env:MARAND_DATA = $data
  $env:MARAND_DATABASE = $database
  $env:MARAND_DOCUMENTS_DIRECTORY = $documents
  $env:MARAND_INTEGRATION_CONFIG = $integrationConfig
  $env:MARAND_TEST_MODE = '1'
  $env:MARAND_HOST = $hostAddress
  $env:MARAND_PORT = [string]$port
  $env:MARAND_UPDATER = ''
  $env:MARAND_GITHUB_TOKEN = ''
  $env:MARAND_GITHUB_REPO = ''
  $env:MARAND_UPDATE_CONFIG = $integrationConfig
  Remove-Item Env:OPENAI_API_KEY -ErrorAction SilentlyContinue
  Write-Host "Baza pilotażu: $database"
  Write-Host "Dokumenty pilotażu: $documents"
  Write-Host "Integracje wyłączone przez: $integrationConfig"
  Write-Host 'Aktualizator i połączenia zewnętrzne: wyłączone'
  Write-Host "Nasłuch: $hostAddress`:$port"
  if (-not $env:MARAND_PILOT_HOST) { Write-Host 'Dostęp z VPN wymaga jawnego ustawienia MARAND_PILOT_HOST na adres serwera.' }
  Write-Host 'Otwórz adres pilota w przeglądarce. Naciśnij Ctrl+C w tym oknie, aby go zatrzymać.'
  & $node 'manage.js' 'run' '--host' $hostAddress '--port' ([string]$port)
} finally {
  foreach ($name in $names) {
    if ($null -eq $prior[$name]) { Remove-Item "Env:$name" -ErrorAction SilentlyContinue }
    else { [Environment]::SetEnvironmentVariable($name, $prior[$name], 'Process') }
  }
}
