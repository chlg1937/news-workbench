' ---------------------------------------------------------------------------
'  Global News Intelligence Workbench v1.0 - desktop launcher
'  Double-click the desktop shortcut (or this file) to open the workbench as a
'  standalone app window (Microsoft Edge --app mode: no address bar, no tabs).
'
'  Steps:
'    1) check the local service on 127.0.0.1:8756
'    2) if it is down, start websearch_server.js hidden and wait for health
'    3) open the workbench window (falls back to the default browser)
'
'  Portable: the project folder is resolved from this script's own location;
'  Node.js and Edge are looked up in their usual install paths / PATH.
' ---------------------------------------------------------------------------
Option Explicit

Dim base, nodeExe, edgeExe, healthUrl, appUrl
Dim sh, fso, i

Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

base = fso.GetParentFolderName(WScript.ScriptFullName)
nodeExe = ResolveNode()
edgeExe = ResolveEdge()
healthUrl = "http://127.0.0.1:8756/api/health"
appUrl = "http://127.0.0.1:8756/"

Function ResolveNode()
  Dim pf, la
  ' Portable release: prefer the bundled Node runtime shipped in runtime\node.exe
  If fso.FileExists(base & "\runtime\node.exe") Then ResolveNode = base & "\runtime\node.exe" : Exit Function
  ResolveNode = "node.exe"
  pf = sh.ExpandEnvironmentStrings("%ProgramFiles%")
  If fso.FileExists(pf & "\nodejs\node.exe") Then ResolveNode = pf & "\nodejs\node.exe" : Exit Function
  la = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%")
  If fso.FileExists(la & "\Programs\nodejs\node.exe") Then ResolveNode = la & "\Programs\nodejs\node.exe" : Exit Function
  ' Fallback: Node bundled with WorkBuddy (newest version folder)
  Dim wbRoot, ver, best
  wbRoot = sh.ExpandEnvironmentStrings("%USERPROFILE%") & "\.workbuddy\binaries\node\versions"
  best = ""
  If fso.FolderExists(wbRoot) Then
    For Each ver In fso.GetFolder(wbRoot).SubFolders
      If fso.FileExists(ver.Path & "\node.exe") Then
        If ver.Name > best Then best = ver.Name
      End If
    Next
    If best <> "" Then ResolveNode = wbRoot & "\" & best & "\node.exe" : Exit Function
  End If
End Function

Function ResolveEdge()
  Dim pf, pf86, la, p
  ResolveEdge = ""
  pf86 = sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%")
  pf = sh.ExpandEnvironmentStrings("%ProgramFiles%")
  la = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%")
  For Each p In Array(pf86 & "\Microsoft\Edge\Application\msedge.exe", pf & "\Microsoft\Edge\Application\msedge.exe", la & "\Microsoft\Edge\Application\msedge.exe")
    If fso.FileExists(p) Then ResolveEdge = p : Exit Function
  Next
End Function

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
  sh.CurrentDirectory = base
  sh.Run Chr(34) & nodeExe & Chr(34) & " websearch_server.js", 0, False
  For i = 1 To 24
    WScript.Sleep 500
    If IsAlive() Then Exit For
  Next
End If

If Not IsAlive() Then
  MsgBox "Local service did not start on 127.0.0.1:8756." & vbCrLf & _
         "Please install Node.js 20+ and make sure 'node' is in PATH, then run websearch_server.js once to see the error.", _
         vbExclamation, "Global News Workbench"
  WScript.Quit 1
End If

If edgeExe <> "" Then
  sh.Run Chr(34) & edgeExe & Chr(34) & " --app=" & appUrl & " --window-size=1600,980", 1, False
Else
  sh.Run appUrl, 1, False
End If
WScript.Quit 0
