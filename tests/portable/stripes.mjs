import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';

/** Reconfigure a stationary, cached game without navigating or resetting it. */
export async function stripes({load,script,gpu}) {
    await load(804,580,'?width=256&height=256&view=albedo&anisotropy=1&no-audio=1&rays=native&save=0');
    for (const value of [1,8,1]) {
        const start = await script(`(() => {
            const field=document.getElementById('display').elements.anisotropy;
            field.value='${value}';
            field.dispatchEvent(new Event("input"));
            return +document.getElementById("tenon-game").dataset.frames;
        })()`);
        let d;
        for (let i=0;i<600;i++) {
            await wait(50);
            d = await script('({...document.getElementById("tenon-game").dataset})');
            if (+d.frames>start+2 && (!gpu || +d.completed>start+1)) break;
        }
        assert.equal(d.renderer,gpu?'webgpu':'wasm-rt');
        assert.ok(+d.frames>start+2);
        assert.equal(+d.anisotropy,value);
        const samples=await script(`(async () => {
            const layer=document.getElementById('${gpu?'world':'tenon-game'}');
            const image = new Image();
            image.src=layer.toDataURL();
            await image.decode();
            const ctx=new OffscreenCanvas(256,256).getContext("2d");
            ctx.drawImage(image,0,0);
            const bytes=ctx.getImageData(72,122,112,12).data;
            return [0,1].map(i=>{
                const data=Array.from(bytes).filter((_,j)=>j%4===i);
                return [Math.min(...data),Math.max(...data)];
            });
        })()`);
        const [[a,b],[c,e]]=samples;
        assert.ok(c>176 && e<184 && e-c<2,JSON.stringify(samples));
        assert.ok(value===1 ? b-a<2 : b-a>245,JSON.stringify(samples));
        console.log(d.renderer,value,samples);
    }
}
