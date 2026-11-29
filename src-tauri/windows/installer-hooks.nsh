; NSIS hooks for Mexpol AI.
;
; The NSIS .exe is the only supported Windows installer. The local Node core
; is shipped as a Tauri sidecar named mexpol-core.exe. After several install,
; update and uninstall cycles it can still be running, Windows can keep a
; handle on it, or an older MSI registration can still be present. Any of
; those can produce "error opening file for writing" and leave the installed
; app without a usable core (endless loading screen). These hooks close the
; app, remove stale MSI registrations, force replacement of the sidecar and
; keep exactly one local-core firewall rule.

Var MexpolMsiIndex
Var MexpolMsiKey
Var MexpolMsiDisplayName
Var MexpolMsiPublisher
Var MexpolMsiUninstallString
Var MexpolMsiProbe

!macro MEXPOL_KILL_PROCESS NAME
  DetailPrint "Closing ${NAME}..."
  nsExec::ExecToStack 'taskkill /F /IM "${NAME}" /T'
  Pop $0
  Pop $1
!macroend

!macro MEXPOL_STOP_RUNNING_APP
  DetailPrint "Closing any running Mexpol AI processes..."
  !insertmacro MEXPOL_KILL_PROCESS "operator-assistant.exe"
  !insertmacro MEXPOL_KILL_PROCESS "Mexpol AI.exe"
  !insertmacro MEXPOL_KILL_PROCESS "mexpol-core.exe"

  ; Give Windows a moment to release file handles, then repeat once. This
  ; matters after repeated updates where a previous sidecar is still locked.
  Sleep 1500
  !insertmacro MEXPOL_KILL_PROCESS "operator-assistant.exe"
  !insertmacro MEXPOL_KILL_PROCESS "Mexpol AI.exe"
  !insertmacro MEXPOL_KILL_PROCESS "mexpol-core.exe"
  Sleep 1000
!macroend

!macro MEXPOL_REMOVE_STALE_MSI ROOT TAG
  StrCpy $MexpolMsiIndex 0
  mexpol_msi_loop_${TAG}:
    EnumRegKey $MexpolMsiKey ${ROOT} "Software\Microsoft\Windows\CurrentVersion\Uninstall" $MexpolMsiIndex
    StrCmp $MexpolMsiKey "" mexpol_msi_done_${TAG}
    IntOp $MexpolMsiIndex $MexpolMsiIndex + 1

    ReadRegStr $MexpolMsiDisplayName ${ROOT} "Software\Microsoft\Windows\CurrentVersion\Uninstall\$MexpolMsiKey" "DisplayName"
    StrCmp $MexpolMsiDisplayName "Mexpol AI" 0 mexpol_msi_loop_${TAG}

    ReadRegStr $MexpolMsiPublisher ${ROOT} "Software\Microsoft\Windows\CurrentVersion\Uninstall\$MexpolMsiKey" "Publisher"
    StrCmp $MexpolMsiPublisher "mexpol" 0 mexpol_msi_loop_${TAG}

    ReadRegStr $MexpolMsiUninstallString ${ROOT} "Software\Microsoft\Windows\CurrentVersion\Uninstall\$MexpolMsiKey" "UninstallString"
    StrCmp $MexpolMsiUninstallString "" mexpol_msi_loop_${TAG}

    ; MSI uninstall keys are GUIDs. Never touch a normal NSIS uninstall key.
    StrCpy $MexpolMsiProbe $MexpolMsiKey 1
    StrCmp $MexpolMsiProbe "{" 0 mexpol_msi_loop_${TAG}

    DetailPrint "Removing leftover Mexpol AI MSI registration $MexpolMsiKey..."
    nsExec::ExecToStack 'msiexec.exe /x $MexpolMsiKey /quiet /norestart'
    Pop $0
    Pop $1
    Goto mexpol_msi_loop_${TAG}
  mexpol_msi_done_${TAG}:
!macroend

!macro MEXPOL_REMOVE_STALE_MSI_REGISTRATIONS TAG
  !insertmacro MEXPOL_REMOVE_STALE_MSI HKLM ${TAG}_hklm
  !insertmacro MEXPOL_REMOVE_STALE_MSI HKCU ${TAG}_hkcu
!macroend

!macro MEXPOL_REMOVE_FIREWALL_RULE
  DetailPrint "Removing any old Mexpol AI firewall rules..."
  nsExec::ExecToStack 'netsh advfirewall firewall delete rule name="Mexpol AI Local Core"'
  Pop $0
  Pop $1
  DetailPrint "Windows Firewall cleanup result: $0"
!macroend

!macro MEXPOL_ADD_FIREWALL_RULE
  !insertmacro MEXPOL_REMOVE_FIREWALL_RULE
  DetailPrint "Allowing the local core through Windows Firewall..."
  nsExec::ExecToStack 'netsh advfirewall firewall add rule name="Mexpol AI Local Core" dir=in action=allow protocol=TCP localport=3000 profile=domain,private'
  Pop $0
  Pop $1
  DetailPrint "Windows Firewall rule result: $0"
!macroend

!macro NSIS_HOOK_PREINSTALL
  SetOverwrite on

  ; Tauri's reinstall page already offers to remove a detected WiX/MSI
  ; installation. This silently catches duplicate or older MSI registrations
  ; left behind by repeated installs/uninstalls.
  !insertmacro MEXPOL_STOP_RUNNING_APP
  !insertmacro MEXPOL_REMOVE_STALE_MSI_REGISTRATIONS install

  ; An MSI uninstall can remove the directory while this installer is running.
  CreateDirectory "$INSTDIR"

  DetailPrint "Replacing the local core runtime..."
  Delete "$INSTDIR\mexpol-core.exe"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro MEXPOL_ADD_FIREWALL_RULE
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro MEXPOL_STOP_RUNNING_APP
  !insertmacro MEXPOL_REMOVE_FIREWALL_RULE
  !insertmacro MEXPOL_REMOVE_STALE_MSI_REGISTRATIONS uninstall
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  !insertmacro MEXPOL_REMOVE_FIREWALL_RULE
!macroend
