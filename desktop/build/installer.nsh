; App identity and uninstall registration are owned by electron-builder.
; Keep model weights and conversations outside $INSTDIR.
;
; Updates swap two folders. The new version is unpacked to a hidden place while Servus is still
; open (--prepare), and the restart only renames folders, which takes seconds. Until that moment
; the installed version stays complete, so an interrupted update cannot break it.
; Nothing is ever put beside the program: people also install it on the desktop.
!include "WordFunc.nsh"
!insertmacro VersionCompare
; Written by config.cjs: how many files and kilobytes a complete copy has.
!include "payload.nsh"

!ifndef BUILD_UNINSTALLER
  Var stageDir
  Var oldDir
!endif
!define STAGE_HOME "$LOCALAPPDATA\Programs\.servus"
!define NEXT_DIR "$stageDir\next"
!define NEXT_MARK "${NEXT_DIR}\update-complete.txt"

; Folders can only be renamed within one disk. A small test folder shows whether the hidden place
; is on the disk of the installed version; otherwise a hidden folder beside it has to do.
!macro findStage
  StrCpy $stageDir "${STAGE_HOME}"
  CreateDirectory "$stageDir\test"
  RMDir "$INSTDIR\update-test"
  ClearErrors
  Rename "$stageDir\test" "$INSTDIR\update-test"
  ${If} ${Errors}
    RMDir "$stageDir\test"
    RMDir "$stageDir"
    StrCpy $stageDir "$INSTDIR.update"
    CreateDirectory "$stageDir"
  ${EndIf}
  RMDir "$INSTDIR\update-test"
  SetFileAttributes "$stageDir" HIDDEN
!macroend

; The window of update-window.cs. It closes when Servus is open again, or when this installer ends.
!macro showWindow
  StrCpy $R8 "close"
  ${If} ${isForceRun}
    StrCpy $R8 "reopen"
  ${EndIf}
  SetOutPath $TEMP
  ClearErrors
  File "/oname=$TEMP\servus-update.exe" "${BUILD_RESOURCES_DIR}\update-window.exe"
  ${IfNot} ${Errors}
    System::Call "kernel32::GetCurrentProcessId() i .R6"
    Exec '"$TEMP\servus-update.exe" $R6 $R8'
  ${EndIf}
!macroend

; Is a complete copy of this version waiting? $R7 becomes "yes" or "no".
!macro findPrepared
  StrCpy $R7 "no"
  ${If} ${FileExists} "${NEXT_MARK}"
    ClearErrors
    FileOpen $R8 "${NEXT_MARK}" r
    FileRead $R8 $R6
    FileClose $R8
    ${If} $R6 == "${VERSION}"
      StrCpy $R7 "yes"
    ${EndIf}
  ${EndIf}
!macroend

; Unpack this version to the hidden place. $R7: "yes", "no" (incomplete, for example a full
; disk) or "blocked" (no second folder is allowed anywhere).
!macro prepareNext
  StrCpy $R7 "no"
  RMDir /r "${NEXT_DIR}"
  ClearErrors
  CreateDirectory "${NEXT_DIR}"
  ${If} ${Errors}
    StrCpy $R7 "blocked"
  ${Else}
    InitPluginsDir
    SetCompress off
    File "/oname=$PLUGINSDIR\next.7z" "${APP_64}"
    !ifdef COMPRESS
      SetCompress "${COMPRESS}"
    !else
      SetCompress auto
    !endif
    SetOutPath "${NEXT_DIR}"
    Nsis7z::Extract "$PLUGINSDIR\next.7z"
    File "/oname=${UNINSTALL_FILENAME}" "${UNINSTALLER_OUT_FILE}"
    !ifdef UNINSTALLER_ICON
      File "/oname=uninstallerIcon.ico" "${UNINSTALLER_ICON}"
    !endif
    SetOutPath $TEMP
    Delete "$PLUGINSDIR\next.7z"
    ${GetSize} "${NEXT_DIR}" "/S=0K" $R4 $R5 $R6
    ${If} $R4 >= ${PAYLOAD_KB}
    ${AndIf} $R5 >= ${PAYLOAD_FILES}
      ClearErrors
      FileOpen $R8 "${NEXT_MARK}" w
      FileWrite $R8 "${VERSION}"
      FileClose $R8
      ${IfNot} ${Errors}
        StrCpy $R7 "yes"
      ${EndIf}
    ${EndIf}
    ${If} $R7 != "yes"
      RMDir /r "${NEXT_DIR}"
    ${EndIf}
  ${EndIf}
!macroend

; Put the prepared folder in place of the installed one. $R7: "yes" or "no". On "no" the
; installed version is where it was.
!macro swapFolders
  StrCpy $R7 "no"
  SetOutPath $TEMP
  ; What an earlier update left there may still be in use, so this one gets a name of its own.
  StrCpy $oldDir "$stageDir\old"
  RMDir /r "$oldDir"
  ${If} ${FileExists} "$oldDir\*.*"
    System::Call "kernel32::GetTickCount() i .R6"
    StrCpy $oldDir "$stageDir\old$R6"
  ${EndIf}
  ${For} $R5 1 60
    ClearErrors
    Rename "$INSTDIR" "$oldDir"
    ${IfNot} ${Errors}
      ClearErrors
      Rename "${NEXT_DIR}" "$INSTDIR"
      ${If} ${Errors}
        Rename "$oldDir" "$INSTDIR"
      ${Else}
        StrCpy $R7 "yes"
      ${EndIf}
      ${Break}
    ${EndIf}
    ; Servus is asked to close before this. Whatever still runs from its folder after ten
    ; seconds was left behind and holds the files.
    ${If} $R5 == 20
      nsExec::Exec `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -C "Get-CimInstance -ClassName Win32_Process | ? {$$_.Path -and $$_.Path.StartsWith('$INSTDIR\', 'CurrentCultureIgnoreCase')} | % { Stop-Process -Id $$_.ProcessId -Force }"`
      Pop $R6
    ${EndIf}
    Sleep 500
  ${Next}
!macroend

!macro customInit
  ReadRegStr $R0 HKCU "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
  ${If} $R0 != ""
    ${VersionCompare} "$R0" "${VERSION}" $R1
    ${If} $R1 == 1
      MessageBox MB_OK|MB_ICONINFORMATION "A newer version of Servus ($R0) is already installed. This installer will not downgrade it." /SD IDOK
      SetErrorLevel 2
      Abort
    ${EndIf}
  ${EndIf}

  ${StdUtils.TestParameter} $R3 "prepare"
  ${If} ${Silent}
  ${AndIf} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    ${If} $R3 == "true"
      !insertmacro findStage
      !insertmacro findPrepared
      ${If} $R7 != "yes"
        !insertmacro prepareNext
      ${EndIf}
      ${If} $R7 == "yes"
        SetErrorLevel 0
      ${Else}
        SetErrorLevel 3
      ${EndIf}
      Quit
    ${EndIf}

    ${If} ${isUpdated}
      !insertmacro showWindow
      !insertmacro findStage
      !insertmacro findPrepared
      ${If} $R7 != "yes"
        ; Versions up to 0.25.0 do not prepare, and the download may have ended just now.
        !insertmacro prepareNext
      ${EndIf}
      ${If} $R7 != "blocked"
        ${If} $R7 == "yes"
          !insertmacro swapFolders
        ${EndIf}
        StrCpy $R2 $R7
        ${If} $R2 == "yes"
          Delete "$INSTDIR\update-complete.txt"
          WriteRegStr HKCU "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion" "${VERSION}"
        ${EndIf}
        ; After a failed update the installed version is still complete, so it opens again.
        ${If} ${isForceRun}
          ${StdUtils.ExecShellAsUser} $R1 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "open" "--updated"
        ${EndIf}
        ${If} $R2 == "yes"
          RMDir /r "$oldDir"
          RMDir "$stageDir"
          SetErrorLevel 0
        ${Else}
          SetErrorLevel 3
        ${EndIf}
        Quit
      ${EndIf}
      ; Only where a second folder is not allowed, the installer goes on the slow way.
    ${EndIf}
  ${EndIf}
!macroend

!macro customUnInstall
  ; Intentionally preserve local models, projects, backups and conversations.
  ; Users can inspect/remove their data explicitly from Servus before uninstalling.
  RMDir /r "${STAGE_HOME}"
  RMDir /r "$INSTDIR.update"
  RMDir /r "$INSTDIR.next"
  RMDir /r "$INSTDIR.old"
!macroend
