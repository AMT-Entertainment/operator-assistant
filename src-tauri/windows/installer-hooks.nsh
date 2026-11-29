; NSIS hooks for Mexpol AI.
;
; The local Node core is shipped as a Tauri sidecar named mexpol-core.exe.
; On reinstall it can still be running, or Windows can keep a handle on it,
; which makes NSIS report "error opening file for writing" and leaves the
; installed app without a usable core (endless loading screen). Close both
; processes before files are copied and force the sidecar to be replaced.

!macro MEXPOL_STOP_RUNNING_APP
  DetailPrint "Closing any running Mexpol AI processes..."
  nsExec::ExecToStack 'taskkill /F /IM "operator-assistant.exe" /T'
  Pop $0
  Pop $1
  nsExec::ExecToStack 'taskkill /F /IM "Mexpol AI.exe" /T'
  Pop $0
  Pop $1
  nsExec::ExecToStack 'taskkill /F /IM "mexpol-core.exe" /T'
  Pop $0
  Pop $1
  Sleep 2000
!macroend

!macro MEXPOL_ADD_FIREWALL_RULE
  DetailPrint "Allowing the local core through Windows Firewall..."
  nsExec::ExecToStack 'netsh advfirewall firewall add rule name="Mexpol AI Local Core" dir=in action=allow protocol=TCP localport=3000 profile=domain,private'
  Pop $0
  Pop $1
  DetailPrint "Windows Firewall rule result: $0"
!macroend

!macro NSIS_HOOK_PREINSTALL
  SetOverwrite on
  !insertmacro MEXPOL_STOP_RUNNING_APP
  DetailPrint "Replacing the local core runtime..."
  Delete "$INSTDIR\mexpol-core.exe"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro MEXPOL_ADD_FIREWALL_RULE
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro MEXPOL_STOP_RUNNING_APP
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DetailPrint "Removing the Mexpol AI Windows Firewall rule..."
  nsExec::ExecToStack 'netsh advfirewall firewall delete rule name="Mexpol AI Local Core"'
  Pop $0
  Pop $1
  DetailPrint "Windows Firewall cleanup result: $0"
!macroend
