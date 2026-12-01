' Runs the given command line without a window, waits for it and passes its exit code through.
' Usage: wscript //B //Nologo run-hidden.vbs <exe> <arg> ...
Dim command, i
For i = 0 To WScript.Arguments.Count - 1
  command = command & """" & WScript.Arguments(i) & """ "
Next
WScript.Quit CreateObject("WScript.Shell").Run(command, 0, True)
