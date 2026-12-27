import assert from 'node:assert/strict';

// Retain the last rendered image for readback only during these pixel tests.
export async function preview({game, gpu, call, script, load, result, expected, ticks}) {
    const options = game === 'transforms' ? 'width=256&height=256&view=albedo' :
        game === 'surface' ? 'demo=1&width=384&height=216' : 'width=192&height=120';
    await load(804, 580, '?'+options+'&detail-px=2.25&ticks='+ticks+'&stride=1');
    const end = await result();
    assert.equal(end.renderer, gpu ? 'webgpu' : 'wasm-rt');
    assert.ok(end.result.endsWith(expected), end);
    assert.equal(+end.frames, ticks);
    if (game === 'transforms') {
        const [detail,average] = await script(`(async () => {
            const c = document.querySelector('${gpu ? "#world" : "#tenon-game"}');
            const image = new Image();
            image.src = c.toDataURL();
            await image.decode();
            const ctx = new OffscreenCanvas(256,256).getContext('2d');
            ctx.drawImage(image,0,0);
            return [68,132].map(x => {
                const data = ctx.getImageData(x,100,56,56).data;
                const red = Array.from(data).filter((v,i)=>i%4===0);
                return [Math.min(...red),Math.max(...red)];
            });
        })()`);
        assert.ok(detail[1]-detail[0]>120);
        assert.ok(average[0]>176 && average[1]<184 && average[1]-average[0]<2);
        console.log(game,end.renderer,detail,average);
        return;
    }
    const data = await script(`(async () => {
        const canvas = document.querySelector('${gpu && game!=='surface' ? "#world" : "canvas"}');
        const image = new Image();
        image.src = canvas.toDataURL();
        await image.decode();
        const ctx = new OffscreenCanvas(192,120).getContext('2d');
        ctx.drawImage(image, 0, 0, 192, 120);
        const buf = ctx.getImageData(0,0,192,120).data;
        let holes = 0;
        for (let i=0;i<buf.length;i+=4) holes += +(buf[i+1] <= buf[i]);
        const samples = [[54,60],[138,60],[96,60],[114,94],[96,87],[14,25],[110,62]].map(([x,y])=>{
            const n=4*(192*y+x);
            return [...buf.slice(n,n+3)];
        });
        return {holes,samples};
    })()`);
    if (game === 'layers') {
        const [r,g,b]=data.samples[6];
        assert.ok(r>25 && g>r+10 && b>r+10 && Math.abs(g-b)<9, JSON.stringify(data));
    } else if (game === 'terrain') {
        assert.equal(data.holes, 0);
    } else if (game === 'surface') {
        assert.ok(data.samples[5][0] > data.samples[5][2]+65, JSON.stringify(data));
        if (!gpu) assert.ok(data.samples[3][2] > data.samples[3][0]+50, JSON.stringify(data));
    } else {
        const [smoke,fire,wall,streak,empty] = data.samples;
        assert.ok(smoke[1]>175 && fire[0]>210, JSON.stringify(data));
        assert.ok(Math.min(...streak.slice(0,2))>180, JSON.stringify(data));
        assert.ok(Math.max(...wall,...empty)<16, JSON.stringify(data));
    }
    console.log(game,end.renderer,end.frames,data);
}
