# Installs Envi Authenticator on Windows: irm https://install.envisecrets.com/authenticator.ps1 | iex
# A file fetched this way isn't marked as downloaded from the internet, so Windows starts it without the warning
# a browser download gets. It installs for you only and needs no administrator. Run it again to update.
$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$file = Join-Path ([IO.Path]::GetTempPath()) "envi-authenticator-$([Guid]::NewGuid()).exe"
try {
    Write-Host "envi: downloading Envi Authenticator..."
    $ProgressPreference = "SilentlyContinue"
    Invoke-WebRequest -Uri "https://install.envisecrets.com/authenticator/windows" -OutFile $file -UseBasicParsing
    Write-Host "envi: installing..."
    # /P shows only a progress bar, and /R opens the app afterwards.
    $setup = Start-Process -FilePath $file -ArgumentList "/P", "/R" -Wait -PassThru
    if ($setup.ExitCode -ne 0) { throw "the installer stopped with code $($setup.ExitCode)" }
    Write-Host "envi: installed. Open Envi Authenticator from the Start menu."
} catch {
    # `exit` would close the person's own window, because this runs inside it.
    Write-Host "envi: $($_.Exception.Message)" -ForegroundColor Red
} finally {
    Remove-Item $file -ErrorAction SilentlyContinue
}
