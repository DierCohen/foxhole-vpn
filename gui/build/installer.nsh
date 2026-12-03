; Foxhole's own steps in its Windows installer (electron-builder includes build/installer.nsh).

; Uninstalling, not updating (an update runs the old version's uninstaller with --updated): what whole-system mode left
; goes (Windows' DNS rule above all: no DNS while it's in), and the network helper with its tasks, by Foxhole's own Node
; (src/helper.ts winUninstall, its "uninstall-cleanup"), through the helper's task (no prompt), or Windows' admin prompt
; when there's something of that to remove. Before the files go: they're what runs it.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("ELECTRON_RUN_AS_NODE", "1").r0'
    nsExec::Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "$INSTDIR\resources\app\dist\cli.js" uninstall-cleanup'
    Pop $0
    System::Call 'Kernel32::SetEnvironmentVariable(t, p)i ("ELECTRON_RUN_AS_NODE", 0).r0'
  ${endIf}
!macroend
