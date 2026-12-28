import assert from 'node:assert/strict';

export async function lens({load,call,result,script,gpu,game}) {
    if (game==='glass') return glass({load,script,result,gpu});
    if (game==='penumbra') return penumbra({load,script,result,gpu});
    if (game==='beams') return shaft({load,script,result,gpu});
    for(const far of [false,true]) {
        await load(732,480,'?fx=2&width=320&ticks=2&demo='+Number(far));
        const data = await result();
        assert.equal(data.result,'DOF | drawn');
        assert.equal(data.renderer,gpu?'webgpu':'wasm-rt');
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
        assert.equal(data.renderer,gpu?'webgpu':'wasm-rt');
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

async function penumbra({load,script,result,gpu}) {
    for (const [aa,rays,ticks] of [['off',320,2],['ssaa4',320,2],['taa',320,8],['taa',96,4]]) {
        await load(732,480,'?width=320&height=180&rays='+rays+'&stride=1&no-audio=1&aa='+aa+
            '&ticks='+ticks,2);
        const data=await result();
        assert.equal(data.result,'Emitter | ready');
        assert.equal(data.renderer,gpu?'webgpu':'wasm-rt');
        const [columns,noise]=await script('('+((separate) => {
            const src=document.querySelector(separate?'#world':'#tenon-game');
            const ctx=new OffscreenCanvas(320,180).getContext('2d');
            ctx.drawImage(src,0,0);
            const pixels=ctx.getImageData(91,32,172,116).data;
            const values=Array(172).fill(0);
            for (let i=0; i<pixels.length; i+=4) values[(i/4)%172]+=pixels[i]/116;
            let noise=0;
            for(let x=14;x<55;++x) {
                let variance=0;
                for(let y=0;y<116;++y) variance+=(pixels[4*(y*172+x)]-values[x])**2;
                noise+=Math.sqrt(variance/116)/41;
            }
            return [values,noise];
        }).toString()+')('+(gpu||rays<320)+')');
        const jump=Math.max(...columns.slice(1).map((v,i)=>Math.abs(v-columns[i])));
        console.log(data.renderer,aa,rays,'largest penumbra step',jump,'noise',noise);
        if (aa==='taa') assert.ok(noise<(rays<320?10:3.5),noise);
        assert.ok(Math.max(...columns)-Math.min(...columns)>60);
        assert.ok(aa==='off'?jump>60:jump<10,jump);
    }
}

async function glass({load,script,result,gpu}) {
    for (const mode of ['chart','demo','intro']) {
        await load(720,540,'?width=320&rays=320&stride=1&no-audio=1&ticks=2&'+mode+'=1',1);
        const data=await result();
        assert.equal(data.result,'Glass | drawn');
        assert.equal(data.renderer,gpu?'webgpu':'wasm-rt');
        const [center,control,pane,neutral,thin,thick] = await script('('+((hardware) => {
            const src=document.querySelector(hardware?'#world':'canvas');
            const ctx=new OffscreenCanvas(320,180).getContext('2d');
            ctx.drawImage(src,0,0);
            return [[160,90],[115,90],[170,50],[160,124],[124,90],[196,90]].map(([x,y]) =>
                Array.from(ctx.getImageData(x,y,1,1).data).slice(0,3));
        }).toString()+')('+gpu+')');
        console.log(data.renderer,mode,center,control,pane,neutral,thin,thick);
        if (mode==='demo') {
            assert.ok(center[1]>200 && center[0]<3 && control[0]>200);
        } else if (mode==='intro') {
            assert.ok(center[2]>center[1]+25 && center[1]>center[0]+35 && control[0]>160);
        } else {
            assert.ok(thin[0]>thick[0]+32 && thin[1]>thick[1]+15);
            assert.ok(Math.abs(thin[0]-thick[1])<=1 && thin[2]===thick[2]);
            assert.ok(pane[2]>215 && pane[0]>100 && pane[0]<145 && neutral.every(n=>n>215));
        }
    }
}
