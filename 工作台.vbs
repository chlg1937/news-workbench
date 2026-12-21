' ---------------------------------------------------------------------------
'  Global News Intelligence Workbench - desktop launcher
'  Double-click the desktop shortcut (or this file) to open the workbench as a
'  standalone app window (Microsoft Edge --app mode: no address bar, no tabs).
'
'  Steps:
'    1) check the local service on 127.0.0.1:8756
'    2) if it is down, start websearch_server.js hidden and wait for health
'    3) open the workbench window (falls back to the default browser)
' ---------------------------------------------------------------------------
Option Explicit

Dim base, nodeExe, edgeExe, healthUrl, appUrl
Dim sh, fso, i, alive

base = "F:\AI\2026-12-11-11-54-57"
nodeExe = "C:\Users\win10\.workbuddy\binaries\node\versions\22.23.4-6\node.exe"
edgeExe = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
healthUrl = "http://127.0.0.1:8756/api/health"
appUrl = "http://127.0.0.1:8756/"

Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

Function IsAlive()
  Dim ok, h
  ok = False
  On Error Resume Next
  Set h = CreateObject("MSXML2.XMLHTTP")
  h.setTimeouts 800, 800, 800, 1500
  h.Open "GET", healthUrl, False
  h.Send
  If Err.Number = 0 Then
    If h.Status = 200 Then ok = True
  End If
  Err.Clear
  On Error GoTo 0
  IsAlive = ok
End Function

If Not IsAlive() Then
  If Not fso.FileExists(nodeExe) Then nodeExe = "node.exe"
  sh.CurrentDirectory = base
  sh.Run Chr(34) & nodeExe & Chr(34) & " websearch_server.js", 0, False
  For i = 1 To 24
    WScript.Sleep 500
    If IsAlive() Then Exit For
  Next
End If

If fso.FileExists(edgeExe) Then
  sh.Run Chr(34) & edgeExe & Chr(34) & " --app=" & appUrl & " --window-size=1600,980", 1, False
Else
  sh.Run appUrl, 1, False
End If
WScript.Quit 0
