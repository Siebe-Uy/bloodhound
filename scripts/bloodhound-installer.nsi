; Per-user NSIS installer for Bloodhound Browser (Windows x86_64)
; Installs to %LOCALAPPDATA%\Programs\Bloodhound (no UAC required, enables in-app self-updates).

!include "LogicLib.nsh"

!define APP_NAME "Bloodhound"
!ifndef APP_VERSION
  !define APP_VERSION "0.1.0"
!endif
!ifndef SOURCE_DIR
  !define SOURCE_DIR "..\build\dist\staging\Bloodhound"
!endif
!ifndef OUT_FILE
  !define OUT_FILE "..\build\dist\Bloodhound-${APP_VERSION}-windows-x86_64-setup.exe"
!endif

Name "${APP_NAME} ${APP_VERSION}"
OutFile "${OUT_FILE}"
InstallDir "$LOCALAPPDATA\Programs\Bloodhound"
RequestExecutionLevel user
SetCompressor /SOLID lzma

Page directory
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles

Section "Install"
  SetOutPath "$INSTDIR"
  File /r "${SOURCE_DIR}\*.*"

  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateDirectory "$SMPROGRAMS\${APP_NAME}"
  ${If} ${FileExists} "$INSTDIR\bloodhound.exe"
    CreateShortcut "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk" "$INSTDIR\bloodhound.exe"
    CreateShortcut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\bloodhound.exe"
  ${Else}
    CreateShortcut "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk" "$INSTDIR\firefox.exe" '--override "$INSTDIR\override.ini"'
    CreateShortcut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\firefox.exe" '--override "$INSTDIR\override.ini"'
  ${EndIf}

  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "InstallLocation" "$INSTDIR"
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\${APP_NAME}.lnk"
  RMDir /r "$SMPROGRAMS\${APP_NAME}"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}"
SectionEnd
