package main

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"syscall"
	"unsafe"
)

/** Use the language of the Windows user rather than the console code page. */
func locale() string {
	id, _, _ := syscall.NewLazyDLL("kernel32.dll").NewProc("GetUserDefaultUILanguage").Call()
	if id&1023 == 4 {
		return "zh"
	}
	return "en"
}

/** Start a local app window when available, otherwise respect the user's default browser. */
func browse(url string) bool {
	for _, key := range []string{"ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"} {
		base := os.Getenv(key)
		if !absolute(base) {
			continue
		}
		for _, app := range []string{"Microsoft/Edge/Application/msedge.exe", "Google/Chrome/Application/chrome.exe"} {
			if launch(filepath.Join(base, app), "--app="+url, "--window-size=1080,742") {
				return true
			}
		}
	}
	return launch("rundll32.exe", "url.dll,FileProtocolHandler", url)
}

/** Names and offsets follow the IFileOpenDialog prefix defined by shobjidl.h. */
type fileDialog struct {
	table *struct {
		_                      [2]uintptr
		release, show          uintptr
		_                      [5]uintptr
		setOptions, getOptions uintptr
		_                      [6]uintptr
		setTitle               uintptr
		_                      [2]uintptr
		getResult              uintptr
	}
}

type shellItem struct {
	table *struct {
		_              [2]uintptr
		release        uintptr
		_              [2]uintptr
		getDisplayName uintptr
	}
}

/** Retrieve the file-system path as UTF-16. The shell owns the allocation until CoTaskMemFree. */
func (item *shellItem) folder(ole *syscall.LazyDLL) result {
	const fileSystemPath = 0x80058000
	var text *uint16
	hr, _, _ := syscall.SyscallN(item.table.getDisplayName, uintptr(unsafe.Pointer(item)),
		fileSystemPath, uintptr(unsafe.Pointer(&text)))
	if int32(hr) < 0 || text == nil {
		return result{Code: "picker"}
	}
	defer ole.NewProc("CoTaskMemFree").Call(uintptr(unsafe.Pointer(text)))
	size, _, _ := syscall.NewLazyDLL("kernel32.dll").NewProc("lstrlenW").Call(uintptr(unsafe.Pointer(text)))
	if size < 3 || size >= 32768 {
		return result{Code: "picker"}
	}
	path := syscall.UTF16ToString(unsafe.Slice(text, size))
	if !absolute(path) {
		return result{Code: "picker"}
	}
	return result{Code: "picked", Detail: path}
}

/** Use the modern folder dialog so typed paths, navigation and Unicode names agree. */
func directory(_ context.Context, lang string) result {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	ole := syscall.NewLazyDLL("ole32.dll")
	failed := result{Code: "picker"}
	hr, _, _ := ole.NewProc("CoInitializeEx").Call(0, 2)
	if int32(hr) < 0 {
		return failed
	}
	defer ole.NewProc("CoUninitialize").Call()
	clsid := syscall.GUID{Data1: 0xdc1c5a9c, Data2: 0xe88a, Data3: 0x4dde,
		Data4: [8]byte{0xa5, 0xa1, 0x60, 0xf8, 0x2a, 0x20, 0xae, 0xf7}}
	iid := syscall.GUID{Data1: 0xd57c7288, Data2: 0xd4ad, Data3: 0x4768,
		Data4: [8]byte{0xbe, 0x02, 0x9d, 0x96, 0x95, 0x32, 0xd9, 0x60}}
	var dialog *fileDialog
	hr, _, _ = ole.NewProc("CoCreateInstance").Call(uintptr(unsafe.Pointer(&clsid)), 0, 1,
		uintptr(unsafe.Pointer(&iid)), uintptr(unsafe.Pointer(&dialog)))
	if int32(hr) < 0 || dialog == nil {
		return failed
	}
	api := dialog.table
	defer syscall.SyscallN(api.release, uintptr(unsafe.Pointer(dialog)))
	var flags uint32
	hr, _, _ = syscall.SyscallN(api.getOptions, uintptr(unsafe.Pointer(dialog)), uintptr(unsafe.Pointer(&flags)))
	if int32(hr) < 0 {
		return failed
	}
	const pickFolders, filesystem, noChange, mustExist, noRecent = 0x20, 0x40, 8, 0x800, 0x2000000
	flags |= pickFolders | filesystem | noChange | mustExist | noRecent
	hr, _, _ = syscall.SyscallN(api.setOptions, uintptr(unsafe.Pointer(dialog)), uintptr(flags))
	if int32(hr) < 0 {
		return failed
	}
	title := "Choose folder"
	if lang == "zh" {
		title = "选择目录"
	}
	caption, _ := syscall.UTF16PtrFromString(title)
	syscall.SyscallN(api.setTitle, uintptr(unsafe.Pointer(dialog)), uintptr(unsafe.Pointer(caption)))
	hr, _, _ = syscall.SyscallN(api.show, uintptr(unsafe.Pointer(dialog)), 0)
	if uint32(hr) == 0x800704c7 {
		return result{Code: "cancelled"}
	}
	if int32(hr) < 0 {
		return failed
	}
	var item *shellItem
	hr, _, _ = syscall.SyscallN(api.getResult, uintptr(unsafe.Pointer(dialog)), uintptr(unsafe.Pointer(&item)))
	if int32(hr) < 0 || item == nil {
		return failed
	}
	defer syscall.SyscallN(item.table.release, uintptr(unsafe.Pointer(item)))
	return item.folder(ole)
}
