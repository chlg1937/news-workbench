' Silent launcher for the local news websearch service (127.0.0.1:8756)
' Used by an optional Windows Startup shortcut. No console window is shown.
' Portable: project folder = folder of this script; Node.js from usual install paths / PATH.
Option Explicit

Dim base, nodeExe, healthUrl, sh, fso, http, alive

Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

base = fso.GetParentFolderName(WScript.ScriptFullName)
healthUrl = "http://127.0.0.1:8756/api/health"

Function ResolveNode()
  Dim pf, la
  ' Portable release: prefer the bundled Node runtime shipped in runtime\node.exe
  If fso.FileExists(base & "\runtime\node.exe") Then ResolveNode = base & "\runtime\node.exe" : Exit Function
  ResolveNode = "node.exe"
  pf = sh.ExpandEnvironmentStrings("%ProgramFiles%")
  If fso.FileExists(pf & "\nodejs\node.exe") Then ResolveNode = pf & "\nodejs\node.exe" : Exit Function
  la = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%")
  If fso.FileExists(la & "\Programs\nodejs\node.exe") Then ResolveNode = la & "\Programs\nodejs\node.exe" : Exit Function
End Function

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

' 2) Start hidden (0) and do not wait.
nodeExe = ResolveNode()
sh.CurrentDirectory = base
sh.Run Chr(34) & nodeExe & Chr(34) & " websearch_server.js", 0, False
WScript.Quit 0
