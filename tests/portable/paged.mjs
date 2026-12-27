import assert from 'node:assert/strict';

export async function paged({load, result, script, expected, gpu, ticks}) {
    await load(800,500,'?width=240&rays=128&stride=1&ticks='+ticks+'&debug=1&no-audio=1',1);
    const end = await result();
    assert.equal(end.renderer, gpu ? 'webgpu' : 'wasm-rt');
    assert.ok(end.result.endsWith(expected), JSON.stringify(end));
    assert.equal(+end.frames,ticks);
    const info = await script(`(async () => {
        const image = new Image();
        image.src = document.querySelector('#world').toDataURL();
        await image.decode();
        const ctx = new OffscreenCanvas(128,72).getContext('2d');
        ctx.drawImage(image,0,0,128,72);
        const data = ctx.getImageData(0,0,128,72).data;
        let different = 0;
        for (let y=0;y<72;y++) for (let x=1;x<128;x++) {
            const i = y*512 + x*4;
            if (Math.abs(data[i] - data[y*512]) > 15) different++;
        }
        let blob;
        const create = URL.createObjectURL, click = HTMLAnchorElement.prototype.click;
        URL.createObjectURL = data => { blob = data; return create(data); };
        HTMLAnchorElement.prototype.click = () => {};
        document.getElementById('trace').click();
        HTMLAnchorElement.prototype.click = click;
        URL.createObjectURL = create;
        const trace = JSON.parse(await blob.text());
        return {different, counters:document.getElementById('counters').textContent,
            pages:trace.samples.map(s=>s.pages)};
    })()`);
    assert.ok(info.different>128*72/10,JSON.stringify(info));
    assert.match(info.counters,/Pages 6\/525/);
    assert.deepEqual(info.pages.map(p=>p.reads),[2,3,4,4,5,6]);
    assert.ok(info.pages.every(p=>p.bytes>0 && p.bytes<=p.budget && p.evicted===0));
    assert.equal(info.pages[3].pending,0);
    console.log(end.renderer,info.counters,info.different);
}
