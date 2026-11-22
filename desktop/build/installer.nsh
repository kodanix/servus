; App identity and uninstall registration are owned by electron-builder.
; Keep model weights and conversations outside $INSTDIR.
!include "WordFunc.nsh"
!insertmacro VersionCompare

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
!macroend

!macro customUnInstall
  ; Intentionally preserve local models, projects, backups and conversations.
  ; Users can inspect/remove their data explicitly from Servus before uninstalling.
!macroend
