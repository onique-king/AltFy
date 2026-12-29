param(
    [Parameter(Mandatory)][string]$SignedDirectory
)
$SignedDirectory = (Resolve-Path -LiteralPath $SignedDirectory -ErrorAction Stop).Path
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$version = (Get-Content -Raw package.json | ConvertFrom-Json).version
$config = Get-Content -Raw src-tauri/tauri.conf.json | ConvertFrom-Json
$manifest = Get-Content -Raw src-tauri/Cargo.toml
if ($version -notmatch '^\d+\.\d+\.\d+$' -or $version -ne $config.version -or
    $manifest -notmatch ('(?m)^version = "' + [regex]::Escape($version) + '"\s*$')) {
    throw 'Check application versions'
}

& "$PSScriptRoot/verify-signpath.ps1" -Directory $SignedDirectory -Version $version
$exe = Get-Item -LiteralPath "$SignedDirectory/AltFy_${version}_x64-setup.exe"
$msi = Get-Item -LiteralPath "$SignedDirectory/AltFy_${version}_x64_en-US.msi"
$destination = "release/$version"
if (Test-Path -LiteralPath $destination) { throw 'Release folder already exists' }
$publicKey = (Get-Content -Raw src-tauri/update.pub).Trim()
if ($env:ALTFY_UPDATE_PUBLIC_KEY -and $env:ALTFY_UPDATE_PUBLIC_KEY -cne $publicKey) {
    throw 'Unexpected public key override'
}

$oldPassword = $env:ALTFY_SIGN_PASSWORD
$oldKey = $env:ALTFY_UPDATE_PUBLIC_KEY
try {
    if (!$oldPassword) {
        $password = Get-Content -LiteralPath "$HOME/.altfy-signing.dpapi" | ConvertTo-SecureString
        $env:ALTFY_SIGN_PASSWORD = [Net.NetworkCredential]::new('', $password).Password
    }
    $env:ALTFY_UPDATE_PUBLIC_KEY = $publicKey
    $out = New-Item -ItemType Directory -Path $destination
    node scripts/sign.mjs $exe.FullName $out.FullName
    if ($LASTEXITCODE) { throw 'Update signing failed' }
} finally {
    $env:ALTFY_SIGN_PASSWORD = $oldPassword
    $env:ALTFY_UPDATE_PUBLIC_KEY = $oldKey
}
Copy-Item -LiteralPath $msi.FullName -Destination "$destination/AltFy-x64.msi"
$hashes = Get-ChildItem -LiteralPath $destination -File | Sort-Object Name | ForEach-Object {
    (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant() + '  ' + $_.Name
}
Set-Content -LiteralPath "$destination/SHA256SUMS.txt" -Value $hashes -Encoding Ascii
Get-ChildItem -LiteralPath $destination | Select-Object Name, Length
