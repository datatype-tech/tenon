import assert from 'node:assert/strict';
import {readings} from './refine.mjs';

export async function refinement({load,result,script,gpu}) {
    const args = '?demo=1&debug=1&no-audio=1&width=320&height=180&stride=1&aa=taa&ticks=26';
    for (const rays of [160,320]) {
        await load(960,540,args+'&rays='+rays,1);
        const end = await result();
        assert.equal(end.renderer,gpu?'webgpu':'wasm-rt');
        const trace = await readings(script);
        assert.equal(trace.length,26);
        const motion = trace.map(({film})=>film.motion);
        const expected = Array(26).fill('none').fill('surface',1,10).fill('mixed',19,24);
        assert.deepEqual(motion,expected);
        assert.ok(trace.every(s=>s.film.tracking===(s.film.motion!=='none')));
        if (rays===160)
            assert.deepEqual(trace.slice(10,19).map(s=>s.film.coverage),[1,2,3,4,4,1,2,1,2]);
        if (gpu) {
            const bytes = trace.map(s=>s.buffers.used);
            assert.ok(bytes[1]>bytes[0] && bytes[1]>bytes[10]);
        }
        console.log(end.renderer,rays,'surface and camera',trace.length);
    }
}
