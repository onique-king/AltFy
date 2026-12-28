$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$folder = $env:ALTFY_BACKUPS

function Get-StaticDns($adapter, $family) {
    $service = if ($family -eq 'IPv4') { 'Tcpip' } else { 'Tcpip6' }
    $guid = ([guid]$adapter.InterfaceGuid).ToString('B')
    $key = "HKLM:\SYSTEM\CurrentControlSet\Services\$service\Parameters\Interfaces\$guid"
    $value = (Get-ItemProperty -LiteralPath $key).NameServer
    if ($value) {
        foreach ($ip in ($value -split '[,;\s]+')) {
            if ($ip) { ([ipaddress]$ip).ToString() }
        }
    }
}

function Set-AdapterDns($adapter, $family, $addresses) {
    $client = Get-DnsClientServerAddress -InterfaceIndex $adapter.ifIndex -AddressFamily $family
    if ($addresses) {
        $ips = @($addresses | ForEach-Object { ([ipaddress]$_).ToString() })
        Set-DnsClientServerAddress -InputObject $client -ServerAddresses $ips
    } else {
        Set-DnsClientServerAddress -InputObject $client -ResetServerAddresses
    }
}

$adapters = Get-NetAdapter -IncludeHidden
if ($env:ALTFY_INTERFACE) {
    $adapter = $adapters | Where-Object Name -EQ $env:ALTFY_INTERFACE
    if (@($adapter).Count -ne 1) { throw 'Adapter unavailable' }
    [IO.Directory]::CreateDirectory($folder) | Out-Null
    $guid = ([guid]$adapter.InterfaceGuid).ToString()
    $family = if ($env:ALTFY_DNS -like '*:*') { 'IPv6' } else { 'IPv4' }
    $file = Join-Path $folder "$guid-$family.json"
    $current = @(Get-StaticDns $adapter $family)
    $original = $current
    if (Test-Path -LiteralPath $file) {
        $old = Get-Content -Raw -LiteralPath $file | ConvertFrom-Json
        if (($current -join ',') -eq ($old.applied -join ',')) { $original = $old.original }
    }
    $record = @{original=$original; applied=$env:ALTFY_DNS}
    $temp = Join-Path $folder ([guid]::NewGuid().ToString())
    $record | ConvertTo-Json | Set-Content -Encoding UTF8 -LiteralPath $temp
    Move-Item -LiteralPath $temp -Destination $file -Force
    try {
        Set-AdapterDns $adapter $family $env:ALTFY_DNS
    } catch {
        $record.applied = $current
        $record | ConvertTo-Json | Set-Content -Encoding UTF8 -LiteralPath $file
        throw
    }
} else {
    $pending = 0
    foreach ($file in Get-ChildItem -LiteralPath $folder -Filter '*.json' -File) {
        if ($file.BaseName -notmatch '^([0-9a-f-]{36})-(IPv[46])$') { continue }
        $guid = [guid]$Matches[1]
        $family = $Matches[2]
        $adapter = $adapters | Where-Object { [guid]$_.InterfaceGuid -eq $guid }
        if (!$adapter) { $pending++; continue }
        $old = Get-Content -Raw -LiteralPath $file.FullName | ConvertFrom-Json
        $current = @(Get-StaticDns $adapter $family)
        if (($current -join ',') -eq ($old.applied -join ',')) {
            Set-AdapterDns $adapter $family $old.original
        }
        Remove-Item -LiteralPath $file.FullName
    }
    if ($pending) { throw 'Some adapters are unavailable. Reconnect them and retry.' }
    Clear-DnsClientCache
}
