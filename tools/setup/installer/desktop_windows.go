package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"unsafe"
)

const editorFile = "Editor/TenonEditor.exe"

var kernel = syscall.NewLazyDLL("kernel32.dll")

func quiet(cmd *exec.Cmd) { cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true} }

/** Keep the console subsystem available for CLI use while letting the game
 * show its own Win32 window when started from the graphical launcher. */
func gameWindow(cmd *exec.Cmd) {
	const createNoWindow = 0x08000000
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: createNoWindow}
}

func defaultPath() string {
	root := os.Getenv("LOCALAPPDATA")
	if root == "" {
		home, _ := os.UserHomeDir()
		root = filepath.Join(home, "AppData", "Local")
	}
	return filepath.Join(root, "Programs", "Tenon")
}

func locale() string {
	id, _, _ := kernel.NewProc("GetUserDefaultUILanguage").Call()
	if id&1023 == 4 {
		return "zh"
	}
	return "en"
}

func places() []string {
	home, _ := os.UserHomeDir()
	out := []string{home}
	mask, _, _ := kernel.NewProc("GetLogicalDrives").Call()
	for i := 0; i < 26; i++ {
		if mask&(1<<i) != 0 {
			out = append(out, string(rune('A'+i))+":\\")
		}
	}
	return out
}

func capacity(path string) (int64, error) {
	name, err := syscall.UTF16PtrFromString(path)
	if err != nil {
		return 0, err
	}
	var free uint64
	ok, _, err := kernel.NewProc("GetDiskFreeSpaceExW").Call(uintptr(unsafe.Pointer(name)),
		uintptr(unsafe.Pointer(&free)), 0, 0)
	if ok == 0 {
		return 0, err
	}
	return int64(free), nil
}

func openFolder(folder string) error { return launch("explorer.exe", folder) }

func browse(url string) error {
	for _, base := range []string{"ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"} {
		root := os.Getenv(base)
		if root == "" {
			continue
		}
		for _, path := range []string{"Microsoft/Edge/Application/msedge.exe", "Google/Chrome/Application/chrome.exe"} {
			if launch(filepath.Join(root, path), "--app="+url, "--window-size=1180,800") == nil {
				return nil
			}
		}
	}
	return launch("rundll32.exe", "url.dll,FileProtocolHandler", url)
}

/** User paths are environment values, never interpolated into PowerShell source. */
func shortcut(dest string) error {
	const script = `$ErrorActionPreference='Stop'
$menu=[Environment]::GetFolderPath('Programs')
$name=Join-Path $menu 'Tenon Editor.lnk'
if(Test-Path -LiteralPath $name){exit 1}
$link=(New-Object -ComObject WScript.Shell).CreateShortcut($name)
$link.TargetPath=$env:TENON_EDITOR_APP
$link.WorkingDirectory=Split-Path -LiteralPath $env:TENON_EDITOR_APP
$link.Save()`
	return menuScript(dest, script)
}

/** Ignore unrelated, redirected and user-customized links in the current user's start menu. */
func removeShortcut(dest string) error {
	const script = `$ErrorActionPreference='Stop'
$menu=[Environment]::GetFolderPath('Programs')
$name=Join-Path $menu 'Tenon Editor.lnk'
if(!(Test-Path -LiteralPath $name -PathType Leaf)){exit 0}
$item=Get-Item -LiteralPath $name -Force
if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){exit 0}
$link=(New-Object -ComObject WScript.Shell).CreateShortcut($name)
if($link.TargetPath -ne $env:TENON_EDITOR_APP -or $link.Arguments -or $link.Description){exit 0}
if($link.WorkingDirectory -ne (Split-Path -LiteralPath $env:TENON_EDITOR_APP)){exit 0}
if($link.IconLocation -ne ',0' -and $link.IconLocation -and $link.IconLocation -ne ($env:TENON_EDITOR_APP+',0')){exit 0}
if($link.Hotkey -and $link.Hotkey -ne 'None'){exit 0}
Remove-Item -LiteralPath $name`
	return menuScript(dest, script)
}

func menuScript(dest, script string) error {
	cmd := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script)
	cmd.Env = append(os.Environ(), "TENON_EDITOR_APP="+filepath.Join(dest, editorFile))
	quiet(cmd)
	return cmd.Run()
}
