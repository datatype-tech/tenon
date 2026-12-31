import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';

/** Wait for the new document's frames and track device setup separately from playback. */
export function loader({call,script,errors},url,renderer,effects) {
    return async function load(width,height,query,fx=effects) {
        const started = Date.now();
        const mode = query.includes('renderer=') ? '' : '&renderer='+renderer;
        const target = url + query + mode + (fx===null ? '' : '&fx=' + fx);
        await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600});
        const {loaderId,errorText} = await call('Page.navigate',{url:target});
        assert.ok(!errorText,errorText);
        let state,phase,committed=false;
        for (let i=0;i<1200;++i) {
            await wait(50);
            if (!committed) {
                const frame=(await call('Page.getFrameTree')).frameTree.frame;
                if (frame.loaderId!==loaderId) continue;
                committed = true;
            }
            state = await script(`(() => {
                const d=document.querySelector("canvas")?.dataset;
                return d && [d.frames,d.state,d.preparing,d.renderer,d.adapter,d.completed];
            })()`);
            assert.deepEqual(errors,[]);
            const next=state?.[2] || state?.[1];
            const ready=+state?.[0]>=2;
            if (process.env.TENON_BROWSER_TIMES && (next!==phase || ready))
                console.log('load',Date.now()-started,next,state,query);
            if (ready) return;
            phase=next;
        }
        throw Error('Game did not present two frames '+JSON.stringify({target,committed,state}));
    };
}
