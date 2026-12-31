package main

import "testing"

/** The display quote, byte check and receipt must agree even at the one-byte boundary. */
func TestDiskBudget(t *testing.T) {
	_, m, o := testKit(t, nil)
	q := o.estimate(m)
	if q.Error != "" || q.Required != q.Size+16<<20 {
		t.Fatalf("expected a 16 MiB reserve, got %+v", q)
	}
	for _, free := range []int64{0, q.Size, q.Required - 1, q.Required, q.Required + 1} {
		q.Free = free
		if (q.checkSpace() == noSpace) != (free < q.Required) {
			t.Fatalf("free %d required %d", free, q.Required)
		}
	}
	p := transition{target: quote{Path: t.TempDir(), Size: 2000},
		info: upgradeSummary{Bytes: 1000, Recovery: 5000}, receipt: make([]byte, 123)}
	offer := p.offer(m)
	if offer.Required != 1123+diskReserve || offer.Size != 2000 {
		t.Fatalf("upgrade must reserve the new bytes and receipt exactly once, got %+v", offer)
	}
}
