; Installateur de Glow Bots, pour le compte Windows ouvert (pas besoin d'être administrateur).
; makensis -DVERSION=2.2.0 -DEXE=GlowBots.exe "-DSORTIE=Installer Glow Bots.exe" installe.nsi
; /S : sans fenêtre. /RELANCE : rouvre l'appli à la fin. /DISCRET : la rouvre seulement près de l'heure.
Unicode true
SetCompressor /SOLID lzma
!include MUI2.nsh
!include FileFunc.nsh
!include LogicLib.nsh
Name "Glow Bots"
OutFile "${SORTIE}"
InstallDir "$LOCALAPPDATA\Programs\Glow Bots"
RequestExecutionLevel user
BrandingText "Glow Bots ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1036 "ProductName" "Glow Bots"
VIAddVersionKey /LANG=1036 "FileDescription" "Installateur de Glow Bots"
VIAddVersionKey /LANG=1036 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1036 "LegalCopyright" "Glow Bots"
!define CLE "Software\Microsoft\Windows\CurrentVersion\Uninstall\Glow Bots"
!define MUI_ICON "../res/glow.ico"
!define MUI_UNICON "../res/glow.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "modern-wizard.bmp"
!define MUI_WELCOMEPAGE_TITLE "Bienvenue dans Glow Bots"
!define MUI_WELCOMEPAGE_TEXT "L'appli pour gérer tes bots, avec son île en haut de l'écran.$\r$\n$\r$\nClique sur Installer : c'est prêt en quelques secondes."
!define MUI_FINISHPAGE_TITLE "C'est prêt"
!define MUI_FINISHPAGE_RUN "$INSTDIR\Glow Bots.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Ouvrir Glow Bots"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "French"

; Demande à l'appli de se fermer, puis attend. En dernier recours, l'arrête : seulement celle de ce dossier.
!macro FERME
  StrCpy $R1 0
  ${Do}
    ClearErrors
    ${IfNot} ${FileExists} "$INSTDIR\Glow Bots.exe"
      ${Break}
    ${EndIf}
    FileOpen $R0 "$INSTDIR\Glow Bots.exe" a
    ${IfNot} ${Errors}
      FileClose $R0
      ${Break}
    ${EndIf}
    ${If} $R1 == 0
      FindWindow $R2 "GlowBotsFenetre"
      ${If} $R2 != 0
        System::Call 'user32::PostMessageW(p $R2, i 0x8004, p 0, p 0)'
      ${EndIf}
    ${EndIf}
    ; La 2.1 ouvrait l'île dans un deuxième programme, et ne connaît pas notre demande : on insiste.
    IntOp $R3 $R1 % 4
    ${If} $R1 >= 12
    ${AndIf} $R3 == 0
      nsExec::Exec 'taskkill /F /IM "Glow Bots.exe"'
      Pop $R3
    ${EndIf}
    IntOp $R1 $R1 + 1
    Sleep 250
  ${LoopUntil} $R1 > 40
!macroend

Section
  !insertmacro FERME
  SetOutPath "$INSTDIR"
  ClearErrors
  File "/oname=Glow Bots.exe" "${EXE}"
  ${If} ${Errors}
    MessageBox MB_ICONSTOP "Glow Bots est encore ouvert. Ferme-le (clic droit sur l'icône près de l'heure, Quitter), puis relance l'installateur." /SD IDOK
    Abort
  ${EndIf}
  WriteUninstaller "$INSTDIR\Desinstaller.exe"
  CreateShortcut "$SMPROGRAMS\Glow Bots.lnk" "$INSTDIR\Glow Bots.exe"
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/RELANCE" $R1
  ${If} ${Errors}
    CreateShortcut "$DESKTOP\Glow Bots.lnk" "$INSTDIR\Glow Bots.exe"
  ${EndIf}
  WriteRegStr HKCU "${CLE}" "DisplayName" "Glow Bots"
  WriteRegStr HKCU "${CLE}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${CLE}" "DisplayIcon" "$INSTDIR\Glow Bots.exe"
  WriteRegStr HKCU "${CLE}" "Publisher" "Glow Bots"
  WriteRegStr HKCU "${CLE}" "UninstallString" '"$INSTDIR\Desinstaller.exe"'
  WriteRegDWORD HKCU "${CLE}" "NoModify" 1
  WriteRegDWORD HKCU "${CLE}" "NoRepair" 1
SectionEnd

Function .onInstSuccess
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/RELANCE" $R1
  ${IfNot} ${Errors}
    ClearErrors
    ${GetOptions} $R0 "/DISCRET" $R1
    ${If} ${Errors}
      Exec '"$INSTDIR\Glow Bots.exe"'
    ${Else}
      Exec '"$INSTDIR\Glow Bots.exe" --discret'
    ${EndIf}
  ${EndIf}
FunctionEnd

Section "Uninstall"
  !insertmacro FERME
  Delete "$INSTDIR\Glow Bots.exe"
  Delete "$INSTDIR\Glow Bots - rapport.txt"
  Delete "$INSTDIR\Desinstaller.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\Glow Bots.lnk"
  Delete "$DESKTOP\Glow Bots.lnk"
  RMDir /r "$LOCALAPPDATA\Glow Bots\Navigateur"
  Delete "$LOCALAPPDATA\Glow Bots\*.*"
  RMDir "$LOCALAPPDATA\Glow Bots"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Glow Bots"
  DeleteRegKey HKCU "${CLE}"
SectionEnd
