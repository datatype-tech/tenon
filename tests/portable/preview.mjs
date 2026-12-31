import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/** Retain the last rendered image for readback only during these pixel tests. */
export async function preview({game, gpu, call, script, load, result, expected, ticks, output}) {
    const options = game === 'patterns' ? 'width=480&height=192&view=albedo&rays=480&aa=off&no-hud=1' :
        ['contact','gloss'].includes(game) ? 'width=320&height=180&rays=320&aa=taa&no-hud=1' :
        game === 'retained' ? 'width=256&height=144&view=albedo&rays=256&aa=off&no-hud=1&debug=1' :
        game === 'transforms' ? 'width=256&height=256&view=albedo' :
        game === 'surface' ? 'demo=1&width=384&height=216' : 'width=192&height=120';
    await load(804, 580, '?'+options+'&detail-px=2.25&ticks='+ticks+'&stride=1');
    const end = await result();
    assert.equal(end.renderer, gpu ? 'webgpu' : 'wasm-rt');
    assert.ok(end.result.endsWith(expected), end);
    assert.equal(+end.frames, ticks);
    if (game === 'retained') {
        const frames = await script(`(async () => {
            const make = URL.createObjectURL, click = HTMLAnchorElement.prototype.click;
            let blob;
            URL.createObjectURL = file => { blob=file; return make(file); };
            HTMLAnchorElement.prototype.click = () => {};
            document.getElementById('trace').click();
            URL.createObjectURL = make;
            HTMLAnchorElement.prototype.click = click;
            return JSON.parse(await blob.text()).samples;
        })()`);
        assert.deepEqual(frames.map(f=>f.scene.retainedTriangles),[0,25,13,25,25,13,25,24]);
        if (gpu) {
            const bytes=frames.map(f=>f.buffers.written);
            assert.ok(bytes[0]>bytes[2] && bytes[2]>bytes[1] && bytes[0]>bytes[7] && bytes[7]>bytes[1],bytes);
        }
    }
    if (['patterns','contact','gloss','retained'].includes(game)) {
        const data = await script("document.querySelector('"+(gpu?'#world':'#tenon-game')+"').toDataURL()");
        assert.match(data, /^data:image\/png;base64,/);
        fs.writeFileSync(path.join(output, end.renderer+'.png'), Buffer.from(data.split(',')[1],'base64'));
        if (game==='patterns') {
            await load(804,580,'?'+options.replace('albedo','roughness')+'&ticks='+ticks+'&stride=1');
            const next=await result();
            assert.equal(next.renderer,end.renderer);
            assert.equal(+next.frames,ticks);
            const layer=await script("document.querySelector('"+(gpu?'#world':'#tenon-game')+"').toDataURL()");
            fs.writeFileSync(path.join(output,end.renderer+'.rough.png'),Buffer.from(layer.split(',')[1],'base64'));
        }
        return;
    }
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
    } else if (['terrain','joins','spans'].includes(game)) {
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
    if (game === 'layers') await transmission({load,result,script,gpu});
}

async function transmission({load,result,script,gpu}) {
    await load(804,580,'?intro=1&no-audio=1&width=256&height=256&rays=256&aa=off&ticks=2&stride=1',2);
    const state=await result();
    assert.equal(state.renderer,gpu?'webgpu':'wasm-rt');
    const values=await script(`(() => {
        const ctx = new OffscreenCanvas(256,256).getContext('2d');
        ctx.drawImage(document.querySelector('${gpu ? "#world" : "#tenon-game"}'),0,0);
        return Array.from({length:7},(_,i)=>{
            const red=ctx.getImageData(51,Math.round(128+(i-3)*28.8),1,1).data[0]/255;
            return red**2/(1-red**2);
        });
    })()`);
    const range=values[0]-values[6];
    assert.ok(range>.2,values);
    const ratios=values.map(x=>(x-values[6])/range);
    const expected=[1,.75,.51,.49,.25,.375,0];
    assert.ok(ratios.every((x,i)=>Math.abs(x-expected[i])<.025),JSON.stringify(ratios));
    console.log(state.renderer,'transmission',ratios);
}
