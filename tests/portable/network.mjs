import {writeFile} from 'node:fs/promises';
import {browser} from './chrome.mjs';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';

const started=performance.now(),timestamp=()=>Math.round(performance.now()-started);
const gpu=process.env.TENON_TEST_RENDERER==='gpu';
await browser(gpu, async({call,script,errors})=>{
    for (const name of ['Page','Runtime','Log']) await call(name+'.enable');
    const url=process.argv[2]+'?width=240&rays=96&fx=0&demo=1&no-audio=1&watch=yard&renderer='+
        (gpu?'gpu':'software');
    await call('Page.navigate',{url});
    let last='',log='',phase='',attempts=0,running=false;
    while (attempts<900) {
        await wait(80);
        assert.deepEqual(errors,[]);
        const [state,text]=await script("[{...document.querySelector('#tenon-game')?.dataset},"+
            "document.getElementById('script-values')?.textContent]");
        if (state.state==='error') throw Error(await script("document.body.innerText"));
        const current=state.preparing||state.state||'loading';
        if (current!==phase) {
            phase=current;
            console.log('Web client',phase,timestamp(),'ms');
        }
        if (!running) {
            if (timestamp()>120000) throw Error('Startup timeout in '+phase);
            if (state.state!=='running') continue;
            running=true;
            if (process.argv[3]) await writeFile(process.argv[3],String(timestamp()));
        }
        attempts++;
        if (!text) continue;
        const fields=Object.fromEntries(text.split('\n').slice(1).map(x=>x.trim().split(/\s+/)));
        const {players,ack,linked,error}=fields;
        assert.equal(+error,0,text);
        log=state.renderer+' '+text;
        if (last!==players) {
            console.log(state.renderer, players, 'peers', ack, 'ack',timestamp(),'ms');
            last=players;
        }
        if (+players<2 || +ack<3 || +linked!==1 || !(+state.frames>2)) continue;
        if (!(+fields.tags>=1&&+fields.contact>0)) continue;
        assert.equal(+fields.committed,+fields.tickServer-7,text);
        assert(+fields.applied>+fields.committed&&+fields.applied<=+fields.tickServer,text);
        if (gpu) {
            assert.equal(state.renderer,'webgpu');
            if (!(+state.completed>1)) continue;
        } else assert.equal(state.renderer,'wasm-rt');
        console.log(state.renderer,'Signal Yard | playing |',players,'players |',ack,'ack | 1 linked | 0 error');
        return;
    }
    throw Error('Signal Yard timed out '+log);
});
