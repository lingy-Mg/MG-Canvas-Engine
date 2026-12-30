; Keep the stock macro signature. Never force-close an editing workbench.
!macroundef CheckIfAppIsRunning
!macro CheckIfAppIsRunning executablePath productName
  Push $8
  Push $R9
  !insertmacro CanvasWaitForExit "${executablePath}"
  !insertmacro CanvasWaitForExit "$INSTDIR\mgcanvas.exe"
  Pop $R9
  Pop $8
  ClearErrors
!macroend
