import assert from 'node:assert/strict';

/** A large scene can leave a high water mark after a jump in page detail
 * or resolution. Exercise the actual host dispatch with a recording device. */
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
    /** Reclaim geometry and texture capacity, even if the source revision
     * is unchanged. The data must be uploaded into the new buffers. */
    await frame([...params,geometry[0],[20000,4100]],true,3);
    assert.equal(stats().texture,compact.texture);
    assert.equal(stats().scene,compact.scene);
    assert.equal(stats().film,high.film);
    verify();
    /** Reprojection still needs the previous image, even at phase zero. */
    await frame(params,false,0,0,1);
    assert.equal(stats().film,high.film);
    await frame(params);
    assert.equal(stats().total,compact.total);
    verify();
}

export function qualityBudget(adaptive) {
    const quality = adaptive(2256,'device',true);
    assert.equal(quality.current,960);
    for(const ms of [12,12,238,16,27,28]) assert.equal(quality.sample(ms,true),false);
    for(let i=0;i<12;i++) assert.equal(quality.sample(100,false),false);
    for(let i=0;i<90;i++) quality.sample(110,true);
    assert.equal(quality.current,564);
    for(let i=0;i<110;i++) quality.sample(9,true);
    assert.equal(quality.current,1280);
    const emulated = adaptive(1920,'fallback',false);
    assert.equal(emulated.current,160);
    for(let i=0;i<16;i++) emulated.sample(600,true);
    assert.equal(emulated.current,128);
    assert.equal(adaptive(1920,'wasm',false).current,192);
}

export function textureDeltas(changes) {
    const memory = new ArrayBuffer(1000);
    const plan = new Uint32Array(memory,4,4);
    plan.set([32,2,9,96]);
    const ranges = new Uint32Array(memory,32,6);
    ranges.set([0,0,32,32,64,64]);
    const writes=[],copies=[];
    const old = {}, dest = {};
    const device={queue:{writeBuffer:(b,to,buf,src,n)=>writes.push([to,src,n])}};
    const encoder={copyBufferToBuffer:(prev,from,next,to,n)=>{
        assert.equal(prev,old);
        assert.equal(next,dest);
        copies.push([from,to,n]);
    }};
    function apply(rev=9,fresh=true) {
        const delta=changes(memory,4,rev,96,128);
        return delta.apply(device,encoder,100,dest,fresh&&delta.retain?old:null,fresh);
    }
    assert.deepEqual(apply(),{textureWritten:32,textureCopied:96});
    assert.deepEqual(writes.splice(0),[[32,132,32]]);
    assert.deepEqual(copies.splice(0),[[0,0,32],[32,64,64]]);
    assert.deepEqual(apply(9,false),{textureWritten:96,textureCopied:0});
    assert.deepEqual(writes.splice(0),[[32,132,96]]);
    assert.deepEqual(apply(8),{textureWritten:128,textureCopied:0});
    assert.deepEqual(writes.splice(0),[[0,100,128]]);
    assert.deepEqual(copies,[]);
    assert.equal(changes(memory,4,9,96,128<<20).retain,false);
    ranges[5]=68;
    assert.throws(()=>apply(),/texture span/);
}

export async function motionBudget(memory,ptr,packet,frame,params,geometry,stats) {
    const edits = new Uint32Array(memory,ptr+124,7);
    new Uint32Array(memory,3600,4).set([48,48,16,16]);
    edits.set([3600,1,0,0,3608,1,packet[17]]);
    packet[17]++;
    await frame([...params,[4144,48],[12304,16]]);
    assert.equal(stats().written,params[0][1]+64);
    /** A different base revision requires the complete scene. */
    packet[17]++;
    await frame([...params,...geometry]);
    edits.fill(0);
}
