@echo off
powershell.exe -NoProfile -Command "try { $result = Invoke-RestMethod -Uri 'http://127.0.0.1:7865/api/system/shutdown' -Method Post -Headers @{'X-Servus-Client'='1'}; Write-Host $result.message } catch { Write-Host 'Servus is already stopped, or is running from an older development session.' }"
