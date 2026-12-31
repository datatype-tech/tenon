/** Keep the current requester selected when its image changes, including across an idle frame. */
import assert from 'node:assert/strict'

export async function testTileUsers(script) {
    const names = [0,1], map = (id,requests,extraRequests=0) => ({
        id,material:id+7,slot:0,width:257,height:131,runs:'1r21x1l',requests,extraRequests
    })
    const show = maps => script('TenonTiles.show('+JSON.stringify({frame:5,tileCoverage:{maps}})+')')
    const text = () => script('el("tile-requests").innerText')
    const selected = () => script('el("tile-image").value')
    await show([map(0,[[3,0,7,300]]),map(1,[])])
    assert.match(await text(),/材质 3 · 反照率 ← 材质 7/)
    await script('el("tile-request-list").firstElementChild.click()')
    assert.equal(await selected(),'0')
    assert.match(await text(),/正在跟随/)
    await show([map(0,[]),map(1,[[3,0,8,810]])])
    assert.equal(await selected(),'1')
    assert.match(await text(),/810 px/)
    assert.equal(await script('el("tile-request-list").firstElementChild.getAttribute("aria-pressed")'),'true')
    await show(names.map(id=>map(id,[])))
    assert.match(await text(),/本帧未记录/)
    await show([map(0,[[3,0,7,312]]),map(1,[[3,1,8,800]])])
    assert.equal(await selected(),'0')
    await script('el("tile-unpin").click()')
    assert(await script('el("tile-tracking").hidden'))
    await show([map(0,Array.from({length:8},(_,i)=>[i,2,1,8192]),7)])
    assert.match(await text(),/15 个通道/)
    for (const bad of [[[1,1,1,0]],[[0,0,256,4]],[[1,5,0,2]],[[1,0,1,4],[1,0,1,2]],
        [[0,'<b>',0,1]],[[1,1,1,8193]],['x'],null,undefined]){
        await show([map(0,bad)])
        assert(await script('el("tile-requests").hidden'))
        assert(!await script('el("tile-info").hidden'))
    }
    await show([map(0,[[3,0,7,1]],2)])
    assert(await script('el("tile-requests").hidden'))
}
