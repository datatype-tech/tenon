import assert from 'node:assert/strict';

export async function lens({load,call,result,script,gpu,game}) {
    if (gpu) await call('Page.addScriptToEvaluateOnNewDocument', {source:
        'const acquire = HTMLCanvasElement.prototype.getContext;' +
        'HTMLCanvasElement.prototype.getContext = function(kind,opts){return acquire.call(this,kind,' +
        'kind==="webgl2"?{...opts,preserveDrawingBuffer:true}:opts);};'
    });
    if (game==='beams') return shaft({load,script,result,gpu});
    for(const far of [false,true]) {
        await load(732,480,'?fx=2&width=320&ticks=2&demo='+Number(far));
        const data = await result();
        assert.equal(data.result,'DOF | drawn');
        assert.equal(data.renderer,gpu?'webgl2':'software');
        const contrast = await script('('+((hardware) => {
            const src = document.querySelector(hardware?'#world':'canvas');
            const ctx = new OffscreenCanvas(320,180).getContext('2d');
            ctx.drawImage(src,0,0);
            return [38,192].map(x => {
                const pixels=ctx.getImageData(x,60,90,60).data;
                let s=0,t=0;
                for (let i=1;i<pixels.length;i+=4) {
                    s+=pixels[i]; t+=pixels[i]*pixels[i];
                }
                return Math.sqrt(t/5400-(s/5400)**2);
            });
        }).toString()+')('+gpu+')');
        console.log('Focal plane',far?'far':'near',contrast);
        assert.ok(contrast[+far]>75 && contrast[+!far]<45);
    }
    await load(732,480,'?fx=2&width=320&ticks=2&intro=1');
    assert.equal((await result()).result,'DOF | drawn');
    const tint=await script('('+((hardware) => {
        const src=document.querySelector(hardware?'#world':'canvas');
        const ctx=new OffscreenCanvas(320,180).getContext('2d');
        ctx.drawImage(src,0,0);
        const p=ctx.getImageData(38,60,90,60).data;
        let red=0,diff=0;
        for(let i=0;i<p.length;i+=4) {
            red+=p[i]; diff+=Math.abs(p[i]-p[i+2]);
        }
        return [red/5400,diff/5400];
    }).toString()+')('+gpu+')');
    console.log('Graded chart',tint);
    assert.ok(tint[0]>35 && tint[1]<1.5);
}

async function shaft({load,result,script,gpu}) {
    const frames = [];
    for (const lit of [false,true]) {
        await load(732,480,'?fx=2&width=320&ticks=2&demo='+Number(lit));
        const data = await result();
        assert.equal(data.result,'Shaft | drawn');
        assert.equal(data.renderer,gpu?'webgl2':'software');
        frames.push(await script('('+((hardware) => {
            const src = document.querySelector(hardware?'#world':'canvas');
            const ctx = new OffscreenCanvas(320,180).getContext('2d');
            ctx.drawImage(src,0,0);
            return [105,160,212].map(x => {
                const pixels=ctx.getImageData(x-4,87,8,6).data;
                let s=0;
                for (let i=0;i<pixels.length;i+=4) s+=pixels[i];
                return s/48;
            });
        }).toString()+')('+gpu+')'));
    }
    const [plain,lit]=frames;
    console.log('Light scatter',gpu,plain,lit);
    assert.ok(lit[0]-plain[0]>12 && lit[2]-plain[2]>12 && Math.abs(lit[1]-plain[1])<1);
}
