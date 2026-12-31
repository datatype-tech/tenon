package main

import (
	"runtime"
	"syscall"
	"unicode/utf16"
	"unsafe"
)

/** OPENFILENAMEW. Keep the filename buffer in UTF-16, including spaces and non-Latin names. */
type openFileDialog struct {
	size                               uint32
	owner, instance                    uintptr
	filter, custom                     *uint16
	customSize, index                  uint32
	file                               *uint16
	length                             uint32
	fileTitle                          *uint16
	titleLength                        uint32
	directory, title                   *uint16
	flags                              uint32
	offset, extension                  uint16
	defaultExtension                   *uint16
	userData, hook, template, reserved uintptr
	reservedSize, extendedFlags        uint32
}

/** Use the system picker without changing the working directory or adding recent files. */
func nativeAdapter(language string) (string, string) {
	title := "Select a trusted Tenon DLSS adapter"
	if language == "zh" {
		title = "选择可信的 Tenon DLSS 适配器"
	}
	return pickLibrary(title, "Tenon DLSS (*.dll)", "*.dll")
}

/** The OS picker names a feature library. The caller checks every sibling NGX may use. */
func nativeRuntime(language string) (string, string) {
	title := "Select a library in a trusted NVIDIA DLSS folder"
	if language == "zh" {
		title = "在可信的 NVIDIA DLSS 目录中选择运行库"
	}
	return pickLibrary(title, "NVIDIA", "nvngx_dlss*.dll")
}

func pickLibrary(title, kind, pattern string) (string, string) {
	label, _ := syscall.UTF16PtrFromString(title)
	filter := utf16.Encode([]rune(kind + "\x00" + pattern + "\x00\x00"))
	file := make([]uint16, 32768)
	const explorer = 0x80000
	const keepDirectory = 0x8
	const pathExists = 0x800
	const fileExists = 0x1000
	const noRecent = 0x2000000
	const hideReadOnly = 0x4
	data := openFileDialog{file: &file[0], length: uint32(len(file)), title: label, filter: &filter[0], index: 1,
		flags: explorer | keepDirectory | pathExists | fileExists | noRecent | hideReadOnly}
	data.size = uint32(unsafe.Sizeof(data))
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	dialog := syscall.NewLazyDLL("comdlg32.dll")
	open := dialog.NewProc("GetOpenFileNameW")
	if open.Find() != nil {
		return "", "unavailable"
	}
	success, _, _ := open.Call(uintptr(unsafe.Pointer(&data)))
	if success == 0 {
		code, _, _ := dialog.NewProc("CommDlgExtendedError").Call()
		if code != 0 {
			return "", "unavailable"
		}
		return "", "cancelled"
	}
	runtime.KeepAlive(&data)
	return syscall.UTF16ToString(file), ""
}
