import assert from 'node:assert/strict';

export async function radio({load, script, call, result, capture}) {
    await load(892, 595, '?width=320&rays=112&record=1&ticks=60&stride=1',1);
    await script("document.querySelector('canvas').focus()");
    async function key(code) {
        for (const type of ['keyDown','keyUp'])
            await call('Input.dispatchKeyEvent', {type, code});
        await script(`new Promise(resolve => {
            const d = document.querySelector('canvas').dataset;
            const start = +d.frames;
            const next = () => +d.frames > start || d.state === 'complete'
                ? resolve() : requestAnimationFrame(next);
            requestAnimationFrame(next);
        })`);
    }
    /** Wrap upward to the radio, reveal, ask for a forecast, choose sunset. */
    for (const code of ['ArrowUp','Enter','Enter','Enter','Enter','ArrowDown','Enter'])
        await key(code);
    const data = await result();
    assert.match(data.result,/Voyage \| running \| gates 0\/5 \| race ticks [1-9]/);
    const tape = await script('localStorage.getItem(Object.keys(localStorage).find(k => k.endsWith("replay.tnr")))');
    const rows = tape.trim().split('\n');
    assert.match(rows[0],/^TENON [34] 60$/);
    const runs = rows.slice(rows[0].startsWith('TENON 4') ? 2 : 1);
    assert.deepEqual(runs.map(x => Number(x)%256).filter(Boolean), [64,65,67,65,68]);
    await load(892,595,'?resume=1&resume-tick=60&ticks=2&width=480&rays=240');
    const resumed = await result();
    assert.equal(+resumed.restored,60);
    assert.equal(+resumed.result.split(' ').at(-1),+data.result.split(' ').at(-1)+2);
    await capture('radio-sunset');
    console.log('Radio',data.result,resumed.result);
}
