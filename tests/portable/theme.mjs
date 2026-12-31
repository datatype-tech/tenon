import {browser} from './chrome.mjs';
import {previewServer} from './preview-server.mjs';
import {pathToFileURL} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';

const server = await previewServer(process.argv[2]);
try {
    const base = server.url;
    await browser(false,async({call,script,errors})=>{
        for (const name of ['Runtime','Page','Log']) await call(name+'.enable');
        await call('Page.addScriptToEvaluateOnNewDocument',{source:`
            window.finishes=[];
            document.addEventListener("tenon-complete",({detail:{game,canvas,result}})=>{
                finishes.push([game,canvas.id,canvas.dataset.state,result]);
            });
        `});
        for (const url of [base,pathToFileURL(process.argv[3]).href]) {
            const target=url+'?width=320&rays=128&renderer=software&ticks=2&no-audio=1';
            await call('Page.navigate',{url:target});
            for (let i=0;i<300;i++) {
                await wait(70);
                assert.deepEqual(errors,[]);
                if (await script('location.href==='+JSON.stringify(target)+
                    ' && document.getElementById("tenon-game")?.dataset.state==="complete"')) break;
            }
            assert.deepEqual(await script('window.finishes'),
                [['First light','tenon-game','complete','First light | 2 ticks']]);
            const page=await script(`(async()=>{
                const faces=await document.fonts.load("16px Demo","Atelier");
                return [document.title,document.querySelector('.imprint').title,faces[0]?.status,
                    document.getElementById('tenon-game').dataset.result,
                    performance.getEntriesByType('resource').some(e=>e.name.startsWith('file:'))];
            })()`);
            assert.deepEqual(page,['First light · Atelier','First light','loaded','First light | 2 ticks',false]);
        }
    });
} finally {
    server.close();
}
