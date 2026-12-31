import assert from 'node:assert/strict';

/** Observe the exported memory only from the test harness. There is no debug
 * hook in the shipped page. A regression that pins every old scene exceeds
 * half a gigabyte by the third loop at this detail level. */
export async function lifetime({call,script,load,result}) {
    const init=() => {
        for (const key of ["instantiate","instantiateStreaming"]) {
            const create=WebAssembly[key];
            if (create) WebAssembly[key]=async function(...args) {
                const wasm=await create.apply(WebAssembly,args);
                if (wasm.instance?.exports.tenon_stack) window.testHeap=wasm.instance.exports.memory;
                return wasm;
            };
        }
    };
    const {identifier}=await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+init.toString()+')()'});
    try {
        await load(780,530,'?demo=1&ticks=4860&width=160&height=90&fx=0&stride=120&no-audio=1');
        const run=await result();
        assert.match(run.result,/gallery .* 9 \/ 9$/);
        assert.equal(+run.frames,41);
        const bytes=await script('window.testHeap.buffer.byteLength');
        console.log('WebAssembly heap after 27 scenes',bytes);
        assert.ok(bytes>0 && bytes<=192*1024*1024,bytes);
    } finally {
        await call('Page.removeScriptToEvaluateOnNewDocument',{identifier});
    }
}
