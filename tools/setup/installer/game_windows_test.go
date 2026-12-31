package main

import (
	"path/filepath"
	"testing"
)

/** The CUI player still owns a visible game window. Only its extra console
 * should disappear when launched from Setup or from the installed library.
 */
func TestWindowedGame(t *testing.T) {
	home := t.TempDir()
	t.Setenv("TENON_GAME_HOME", home)
	cmd, err := gameCommand(filepath.Join(home, "game.exe"), "meridian", "en")
	if err != nil {
		t.Fatal(err)
	}
	if cmd.SysProcAttr == nil || cmd.SysProcAttr.HideWindow ||
		cmd.SysProcAttr.CreationFlags&0x08000000 == 0 {
		t.Fatal("the launcher must create a visible game without an extra console")
	}
}
