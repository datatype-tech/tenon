import assert from 'node:assert/strict';

// A large scene can leave a high water mark after a jump in page detail
// or resolution. Exercise the actual host dispatch with a recording device.
export async function storageBudget(packet,frame,stats,params,geometry) {
    const large = 8*1024*1024;
    await frame(params);
    const compact = stats(), initial = packet.slice();
    packet[7] = packet[11] = packet[12] = packet[13] = large;
    packet[17]++;
    await frame([...params,[4096,large],...geometry.slice(1),[20000,large]]);
    const high = stats();
    assert.ok(high.total>4*large && high.scene>large && high.texture===large && high.film>2*large);
    function verify() {
        const {scene,texture,film,written,total,used} = stats();
        assert.equal(scene+texture+film,total);
        assert.ok(total>=used && used>=written && written>0);
    }
    verify();
    packet.set(initial);
    await frame([...params,...geometry,[20000,4100]],false,1);
    assert.equal(stats().total,high.total);
    assert.equal(stats().used,compact.used);
    for (let i=1;i<59;i++) await frame(params,true,3);
    assert.equal(stats().total,high.total);
    assert.equal(stats().written,params[0][1]);
    // Reclaim geometry and texture capacity, even if the source revision
    // is unchanged. The data must be uploaded into the new buffers.
    await frame([...params,geometry[0],[20000,4100]],true,3);
    assert.equal(stats().texture,compact.texture);
    assert.equal(stats().scene,compact.scene);
    assert.equal(stats().film,high.film);
    verify();
    // Reprojection still needs the previous image, even at phase zero.
    await frame(params,false,0,0,1);
    assert.equal(stats().film,high.film);
    await frame(params);
    assert.equal(stats().total,compact.total);
    verify();
}
