# Installa l'aggiornamento automatico dell'IP nell'allowlist (aggiorna_ip.py).
#
# - un ambiente Python dedicato in ~/.finance-alert/aggiorna-ip-venv, col solo
#   pacchetto `oci` (fuori dal backend e dal server MCP, che hanno i loro);
# - un'attivita' «FinanceAlert-AggiornaIP» nell'Utilita' di pianificazione,
#   per l'utente corrente e senza privilegi: all'accesso e una volta al giorno
#   (alle 9; se il PC era spento a quell'ora, appena si riaccende).
#   Gira con pythonw.exe, quindi non apre finestre.
#
# Si rilancia senza danni: ricrea l'ambiente se manca e sostituisce l'attivita'.
# Per toglierla:  Unregister-ScheduledTask -TaskName FinanceAlert-AggiornaIP -Confirm:$false

$ErrorActionPreference = "Stop"
$script = Join-Path $PSScriptRoot "aggiorna_ip.py"
$venv = Join-Path $HOME ".finance-alert\aggiorna-ip-venv"
$pythonw = Join-Path $venv "Scripts\pythonw.exe"

if (-not (Test-Path $pythonw)) {
    uv venv $venv --python 3.11
    if ($LASTEXITCODE -ne 0) { throw "uv venv fallito" }
}
uv pip install --python (Join-Path $venv "Scripts\python.exe") --quiet oci
if ($LASTEXITCODE -ne 0) { throw "installazione di oci fallita" }

$azione = New-ScheduledTaskAction -Execute $pythonw -Argument "`"$script`"" -WorkingDirectory $PSScriptRoot
$ognigiorno = New-ScheduledTaskTrigger -Daily -At 9am
$accesso = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$impost = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -MultipleInstances IgnoreNew
$chi = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName "FinanceAlert-AggiornaIP" -Action $azione -Trigger @($ognigiorno, $accesso) `
    -Settings $impost -Principal $chi -Force | Out-Null

Write-Output "Attivita' FinanceAlert-AggiornaIP registrata: all'accesso e ogni giorno alle 9."
Write-Output "Log: $HOME\.finance-alert\aggiorna-ip.log"
