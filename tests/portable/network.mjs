import {browser} from './chrome.mjs';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';

const gpu=process.env.TENON_TEST_RENDERER==='gpu';
await browser(gpu, async({call,script,errors})=>{
    for (const name of ['Page','Runtime','Log']) await call(name+'.enable');
    const url=process.argv[2]+'?width=240&rays=96&fx=0&demo=1&no-audio=1&watch=yard&renderer='+
        (gpu?'gpu':'software');
    await call('Page.navigate',{url});
    let last='',log='';
    for (let i=0;i<900;i++) {
        await wait(80);
        assert.deepEqual(errors,[]);
        const [state,text]=await script("[{...document.querySelector('#tenon-game')?.dataset},"+
            "document.getElementById('script-values')?.textContent]");
        if (state.state==='error') throw Error(await script("document.body.innerText"));
        if (!text) continue;
        const fields=Object.fromEntries(text.split('\n').slice(1).map(x=>x.trim().split(/\s+/)));
        const {players,ack,linked,error}=fields;
        assert.equal(+error,0,text);
        log=state.renderer+' '+text;
        if (last!==players) {
            console.log(state.renderer, players, 'peers', ack, 'ack');
            last=players;
        }
        if (+players<2 || +ack<3 || +linked!==1 || !(+state.frames>2)) continue;
        if (gpu) {
            assert.equal(state.renderer,'webgpu');
            if (!(+state.completed>1)) continue;
        } else assert.equal(state.renderer,'wasm-rt');
        console.log(state.renderer,'Signal Yard | playing |',players,'players |',ack,'ack | 1 linked | 0 error');
        return;
    }
    throw Error('Signal Yard timed out '+log);
});
