@echo off
echo INNOVISION 2 - Read-only local checks
echo Run this while the laptop dashboard service is open.
powershell.exe -NoProfile -Command "Get-NetConnectionProfile | Format-Table InterfaceAlias,NetworkCategory,IPv4Connectivity; Get-NetIPAddress -AddressFamily IPv4 | Where-Object {$_.IPAddress -notlike '127.*'} | Format-Table InterfaceAlias,IPAddress; Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object {$_.LocalPort -in 5173,8443} | Format-Table LocalAddress,LocalPort,OwningProcess"
echo Expect the dashboard on 127.0.0.1 port 5173 and phone service on 0.0.0.0 port 8443.
echo Compare the Wi-Fi IPv4 with the list below the laptop QR.
echo This checks listeners only. It cannot verify the route from your phone.
echo For private-network firewall steps see README.md.
pause
