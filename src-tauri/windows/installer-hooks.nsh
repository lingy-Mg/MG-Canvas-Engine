; Tauri selects solid LZMA before this include. Match across both executables.
SetCompressorDictSize 32

; NSIS otherwise derives its upgrade identity from the new display name. An
; existing per-user installation supplies its actual directory, including /D paths.
!define LEGACY_UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\MG Canvas"
!define BOARD_SETTINGS "Software\app.mgcanvas.desktop\FileDisplay"
!define BOARD_HANDLER "Software\Classes\.mgcanvas\ShellEx\{E357FCCD-A995-4576-B01F-234630154E96}"
!define BOARD_CLASS "{679E50BA-16CC-4A1D-A785-2CB224F469BB}"
!define BOARD_COM "Software\Classes\CLSID\${BOARD_CLASS}"
InstallDirRegKey HKCU "${LEGACY_UNINSTALL}" "InstallLocation"

!macro NSIS_HOOK_PREINSTALL
  ReadRegStr $R0 HKCU "${LEGACY_UNINSTALL}" "MainBinaryName"
  ReadRegStr $R1 HKCU "${LEGACY_UNINSTALL}" "InstallLocation"
  ${If} $R0 == "${MAINBINARYNAME}.exe"
  ${AndIf} $R1 != ""
  ${AndIf} $R1 != '"$INSTDIR"'
    MessageBox MB_OK|MB_ICONSTOP "请在旧版目录 $R1 中升级。$\r$\nUpgrade in the existing installation directory $R1." /SD IDOK
    SetErrorLevel 2
    Abort
  ${EndIf}
!macroend

!macro MigrateCanvasShortcut folder
  !insertmacro IsShortcutTarget "${folder}\MG Canvas.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
  Pop $R0
  ${If} $R0 == 1
    ${If} ${FileExists} "${folder}\${PRODUCTNAME}.lnk"
      !insertmacro IsShortcutTarget "${folder}\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
      Pop $R0
      ${IfThen} $R0 == 1 ${|} Delete "${folder}\MG Canvas.lnk" ${|}
    ${Else}
      Rename "${folder}\MG Canvas.lnk" "${folder}\${PRODUCTNAME}.lnk"
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr HKCU "${BOARD_COM}\InprocServer32" "" "$INSTDIR\mgcanvas_thumbnail.dll"
  WriteRegStr HKCU "${BOARD_COM}\InprocServer32" "ThreadingModel" "Apartment"
  WriteRegDWORD HKCU "Software\Classes\MGCanvas.Project" "ThumbnailCutoff" 2
  WriteRegStr HKCU "Software\Classes\MGCanvas.Project" "TypeOverlay" '"$INSTDIR\${MAINBINARYNAME}.exe",0'
  ReadRegDWORD $R0 HKCU "${BOARD_SETTINGS}" "Thumbnails"
  ReadRegStr $R1 HKCU "${BOARD_HANDLER}" ""
  ${If} $R0 == 1
  ${AndIf} $R1 == ""
    WriteRegStr HKCU "${BOARD_HANDLER}" "" "${BOARD_CLASS}"
  ${EndIf}
  ClearErrors
  !insertmacro UPDATEFILEASSOC
  WriteRegStr HKCU "Software\Classes\mgcanvas" "" "URL:Map It Out"
  WriteRegStr HKCU "Software\Classes\mgcanvas" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\mgcanvas\DefaultIcon" "" '"$INSTDIR\${MAINBINARYNAME}.exe",0'
  WriteRegStr HKCU "Software\Classes\mgcanvas\shell\open\command" "" '$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\"'
  ReadRegStr $R0 HKCU "${LEGACY_UNINSTALL}" "MainBinaryName"
  ReadRegStr $R1 HKCU "${LEGACY_UNINSTALL}" "InstallLocation"
  ${If} $R0 == "${MAINBINARYNAME}.exe"
  ${AndIf} $R1 == '"$INSTDIR"'
    !insertmacro MigrateCanvasShortcut "$SMPROGRAMS"
    !insertmacro MigrateCanvasShortcut "$DESKTOP"
    DeleteRegKey HKCU "${LEGACY_UNINSTALL}"
    ReadRegStr $R0 HKCU "Software\mgcanvas\MG Canvas" ""
    ${IfThen} $R0 == $INSTDIR ${|} DeleteRegValue HKCU "Software\mgcanvas\MG Canvas" "" ${|}
    DeleteRegKey /ifempty HKCU "Software\mgcanvas\MG Canvas"
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ; Keep the login choice across in-place updates. Only remove our own path.
  ${If} $UpdateMode <> 1
    ReadRegStr $R0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "MapItOut"
    ${If} $R0 == '$\"$INSTDIR\${MAINBINARYNAME}.exe$\" --prewarm'
    ${OrIf} $R0 == '$\"$INSTDIR\${MAINBINARYNAME}.exe$\" --desktop-pins'
    ${OrIf} $R0 == '$\"$INSTDIR\${MAINBINARYNAME}.exe$\" --prewarm --desktop-pins'
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "MapItOut"
    ${EndIf}
    ClearErrors
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ReadRegStr $R0 HKCU "${BOARD_COM}\InprocServer32" ""
  ${If} $R0 == "$INSTDIR\mgcanvas_thumbnail.dll"
    ReadRegStr $R1 HKCU "${BOARD_HANDLER}" ""
    ${If} $R1 == "${BOARD_CLASS}"
      DeleteRegValue HKCU "${BOARD_HANDLER}" ""
    ${EndIf}
    DeleteRegKey /ifempty HKCU "${BOARD_HANDLER}"
    DeleteRegKey /ifempty HKCU "Software\Classes\.mgcanvas\ShellEx"
    DeleteRegKey HKCU "${BOARD_COM}"
  ${EndIf}
  ClearErrors
  ReadRegStr $R0 HKCU "Software\Classes\mgcanvas\shell\open\command" ""
  ${If} $R0 == '$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\"'
    DeleteRegKey HKCU "Software\Classes\mgcanvas"
  ${EndIf}
!macroend

; Keep Tauri's file association metadata and always provide an Open With
; choice. Use the extension default only when Windows has no other choice.
!macroundef APP_ASSOCIATE
!macro APP_ASSOCIATE EXT FILECLASS DESCRIPTION ICON COMMANDTEXT COMMAND
  WriteRegStr SHCTX "Software\Classes\${FILECLASS}" "" `${DESCRIPTION}`
  Push $R0
  ReadRegStr $R0 HKCU "${BOARD_SETTINGS}" "Icon"
  ${If} $R0 != "tag"
  ${AndIf} $R0 != "face"
    StrCpy $R0 "branch"
  ${EndIf}
  WriteRegStr SHCTX "Software\Classes\${FILECLASS}\DefaultIcon" "" '"$INSTDIR\board-$R0.ico",0'
  Pop $R0
  WriteRegStr SHCTX "Software\Classes\${FILECLASS}\shell" "" "open"
  WriteRegStr SHCTX "Software\Classes\${FILECLASS}\shell\open" "" `${COMMANDTEXT}`
  WriteRegStr SHCTX "Software\Classes\${FILECLASS}\shell\open\command" "" `${COMMAND}`
  WriteRegStr SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "${FILECLASS}" ""
  Push $R0
  Push $R1
  Push $R2
  ReadRegStr $R0 HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.${EXT}\UserChoice" "ProgId"
  ReadRegStr $R1 HKCU "Software\Classes\.${EXT}" ""
  ReadRegStr $R2 HKLM "Software\Classes\.${EXT}" ""
  ${If} $R0 == ""
  ${AndIf} $R1 == ""
  ${AndIf} $R2 == ""
    WriteRegStr SHCTX "Software\Classes\.${EXT}" "" "${FILECLASS}"
    WriteRegStr SHCTX "Software\Classes\.${EXT}" "${FILECLASS}.fallback" "$INSTDIR"
  ${EndIf}
  Pop $R2
  Pop $R1
  Pop $R0
  ClearErrors
  !insertmacro UPDATEFILEASSOC
!macroend

!macroundef APP_UNASSOCIATE
!macro APP_UNASSOCIATE EXT FILECLASS
  Push $R0
  Push $R1
  ReadRegStr $R0 SHCTX "Software\Classes\${FILECLASS}\shell\open\command" ""
  ${If} $R0 == '$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\"'
    ReadRegStr $R1 SHCTX "Software\Classes\.${EXT}" "${FILECLASS}.fallback"
    ${If} $R1 == "$INSTDIR"
      ReadRegStr $R0 SHCTX "Software\Classes\.${EXT}" ""
      ${If} $R0 == "${FILECLASS}"
        DeleteRegValue SHCTX "Software\Classes\.${EXT}" ""
      ${EndIf}
      DeleteRegValue SHCTX "Software\Classes\.${EXT}" "${FILECLASS}.fallback"
    ${EndIf}
    DeleteRegValue SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "${FILECLASS}"
    DeleteRegKey /ifempty SHCTX "Software\Classes\.${EXT}\OpenWithProgids"
    DeleteRegKey /ifempty SHCTX "Software\Classes\.${EXT}"
    DeleteRegKey SHCTX "Software\Classes\${FILECLASS}"
    !insertmacro UPDATEFILEASSOC
  ${EndIf}
  Pop $R1
  Pop $R0
  ClearErrors
!macroend
