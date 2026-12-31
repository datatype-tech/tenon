import assert from 'node:assert/strict';

/** Drive the time picker and then take control with identical deterministic
 * commands. Neither restoring nor making a new recording should shift a tick. */
export async function restore({script, load, result, capture, ticks, tape, expected}) {
    const point = ticks / 2;
    const slider = await script(`(() => {
        document.querySelector('#tapes').click();
        const seek = document.querySelector('#seek');
        const initial = +seek.value;
        seek.value = ${point};
        seek.dispatchEvent(new Event('input'));
        return [initial, +seek.max, +seek.value, document.querySelector('#continue').offsetHeight > 0,
            seek.getAttribute('aria-valuetext')];
    })()`);
    assert.deepEqual(slider, [ticks, ticks, point, true, ticks === 120 ? '0:01.00 / 0:02.00' : '0:12.00 / 0:24.00']);
    await capture('takeover');
    await load(864, 618, '?resume=1&resume-tick=' + point + '&demo=1&record=1&ticks=' +
        (ticks-point) + '&stride=' + Math.min(120,point/2) + '&width=256&rays=160');
    const branch = await result();
    assert.equal(branch.result, expected);
    assert.equal(+branch.ticks, ticks - point);
    assert.equal(+branch.restored, point);
    assert.equal(await script('localStorage.getItem(Object.keys(localStorage).find(k => k.endsWith("replay.tnr")))'), tape);
    console.log('Resumed', branch);
}
