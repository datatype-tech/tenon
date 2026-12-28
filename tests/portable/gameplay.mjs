import {browser} from './chrome.mjs';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

const local=fileURLToPath(new URL('../../portable/serve.py',import.meta.url));
const server=spawn('python3',['-B',local,process.argv[2],'--port','0'],{stdio:['ignore','pipe','ignore']});
process.on('exit',()=>server.kill());
try {
    const base=await new Promise((resolve,reject)=>{
        server.once('exit',()=>reject(new Error('Preview failed')));
        server.stdout.once('data',data=>resolve(String(data).trim().split(/\s+/).pop()));
    });
    const gpu=process.env.TENON_TEST_RENDERER==="gpu";
    await browser(gpu,async({call,script,errors})=>{
        for(const name of ['Page','Runtime','Log']) await call(name+'.enable');
        const old={version:1,data:{hp:68}};
        const current={version:3,data:{health:68,level:'港口'},previous:old};
        for (const [word,expected] of [['upgraded',current],['restored',old]]) {
            const defaults=word==='upgraded';
            const override=defaults?'':'width=240&rays=128&aa=off&filter=off&anisotropy=1&';
            const target=base+'?'+override+'stride=1&ticks=2&fx=0&no-audio=1&renderer='+(gpu?'gpu':'software')+'&run='+word;
            await call('Page.navigate',{url:target});
            let done=false;
            for(let i=0;i<(gpu?1600:300);i++){
                await wait(50);
                assert.deepEqual(errors,[]);
                const d=await script('location.href==='+JSON.stringify(target)+'&&({...document.querySelector("canvas")?.dataset})');
                if(d?.state==='error') throw new Error(await script('document.body.innerText'));
                if(d?.state!=='complete') continue;
                if(gpu) assert.equal(d.renderer,'webgpu');
                const size=await script('((c)=>[c.width,c.height])(document.getElementById("tenon-game"))');
                assert.deepEqual([...size,d.rays,d.aa,d.filter,d.anisotropy,d.strength],defaults?
                    [320,180,'159','fxaa','mono','8','100']:[240,135,'128','off','off','1','100']);
                assert.equal(await script('document.querySelector(".touch .primary")?.title'), 'Jump high')
                assert.ok(d.result.includes('Adventure | '+word),d.result);
                const doc=await script('JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.endsWith("/saves/adventure.json"))))');
                assert.deepEqual(doc,expected);
                console.log(d.renderer,d.result);
                done=true;
                break;
            }
            assert.ok(done,await script('document.body.innerText'));
        }
    });
} finally {server.kill();}
