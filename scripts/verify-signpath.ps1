param(
    [Parameter(Mandatory)][string]$Directory,
    [Parameter(Mandatory)][string]$Version
)
$ErrorActionPreference = 'Stop'
if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid expected version' }
$exe = Get-Item -LiteralPath (Join-Path $Directory "AltFy_${Version}_x64-setup.exe")
$msi = Get-Item -LiteralPath (Join-Path $Directory "AltFy_${Version}_x64_en-US.msi")
foreach ($file in $exe, $msi) {
    $sig = Get-AuthenticodeSignature -LiteralPath $file.FullName
    if ($sig.Status -ne 'Valid' -or !$sig.TimeStamperCertificate -or
        $sig.SignerCertificate.Subject -notmatch '(?:^|,\s*)O="?SignPath Foundation"?(?:,|$)') {
        throw "Invalid publisher, signature or timestamp on $file"
    }
}
if ($exe.VersionInfo.ProductName -ne 'AltFy' -or $exe.VersionInfo.ProductVersion -ne $Version) {
    throw 'Unexpected EXE metadata'
}
$installer = New-Object -ComObject WindowsInstaller.Installer
$db = $installer.OpenDatabase($msi.FullName, 0)
foreach ($property in 'ProductName', 'ProductVersion') {
    $view = $db.OpenView("SELECT Value FROM Property WHERE Property='$property'")
    $view.Execute()
    $expected = if ($property -eq 'ProductName') { 'AltFy' } else { $Version }
    if ($view.Fetch().StringData(1) -ne $expected) { throw "Unexpected MSI $property" }
    $view.Close()
}
