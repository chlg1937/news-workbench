' Silent launcher for the local news websearch service (127.0.0.1:8756)
' Used by the Windows Startup shortcut. No console window is shown.
Option Explicit

Dim base, nodeExe, healthUrl
Dim sh, fso, http, alive

base = "F:\AI\2026-12-11-11-54-57"
nodeExe = "C:\Users\win10\.workbuddy\binaries\node\versions\22.23.4-6\node.exe"
healthUrl = "http://127.0.0.1:8756/api/health"

Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

' 1) Already running? Exit quietly (only one instance on the port).
alive = False
On Error Resume Next
Set http = CreateObject("MSXML2.XMLHTTP")
http.setTimeouts 800, 800, 800, 1500
http.Open "GET", healthUrl, False
http.Send
If Err.Number = 0 Then
  If http.Status = 200 Then alive = True
End If
Err.Clear
On Error GoTo 0
If alive Then WScript.Quit 0

' 2) Fall back to PATH node.exe if the bundled runtime is missing.
If Not fso.FileExists(nodeExe) Then nodeExe = "node.exe"

' 3) Start hidden (0) and do not wait.
sh.CurrentDirectory = base
sh.Run Chr(34) & nodeExe & Chr(34) & " websearch_server.js", 0, False
WScript.Quit 0
