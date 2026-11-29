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
  nsExec::ExecToStack 'taskkill /F /IM "Mexpol AI.exe" /T'
  Pop $0
  nsExec::ExecToStack 'taskkill /F /IM "mexpol-core.exe" /T'
  Pop $0
  Sleep 2000
!macroend

!macro NSIS_HOOK_PREINSTALL
  SetOverwrite on
  !insertmacro MEXPOL_STOP_RUNNING_APP
  DetailPrint "Replacing the local core runtime..."
  Delete "$INSTDIR\mexpol-core.exe"
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro MEXPOL_STOP_RUNNING_APP
!macroend
