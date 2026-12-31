import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';

/** Exercise the play button, the keyboard and a standard-layout Gamepad
 * through the browser host, then inspect commands recorded by Bid. */
export async function exercise({load, call, script, result, game}) {
    await load(900,600,'?width=256&rays=128&ticks=125&record=1&wind=7.625');
    await script(`(() => {
        const base = AudioBufferSourceNode.prototype.start;
        window.scheduled = 0;
        AudioBufferSourceNode.prototype.start = function(...args) {
            if (this.buffer?.sampleRate===48000 && this.buffer.numberOfChannels===2)
                window.scheduled += this.buffer.length;
            return base.apply(this,args);
        };
        const state = {axes:[.63,0,0,-.8], buttons:[]};
        Object.defineProperty(navigator, 'getGamepads', {value: () => [state]});
        document.querySelector('canvas').focus();
    })()`);
    const key = (code,type) => call('Input.dispatchKeyEvent', {type, code});
    for (const type of ['keyDown','keyUp']) await key('Enter',type);
    await wait(260);
    await key('KeyI','keyDown');
    for (const type of ['keyDown','keyUp']) await key('KeyW',type);
    await wait(150);
    await key('KeyI','keyUp');
    await result();
    const tape = await script('localStorage.getItem(Object.keys(localStorage).find(k => k.endsWith("replay.tnr")))');
    const [header, profile, ...runs] = tape.trim().split('\n');
    assert.equal(header,'TENON 4 60');
    assert.equal(JSON.parse(profile).wind,7.625);
    const inputs = runs.map(line => Math.floor(Number(line)/256)%16646400);
    /** A partial horizontal deflection must survive the dead zone. Negative
     * right-stick Y is up. Holding I produces full aim and W jumps once. */
    assert.ok(inputs.some(n => n%255>170 && n%255<230 && Math.floor(n/255)%255>170 &&
        Math.floor(n/255)%255<250), inputs);
    assert.ok(inputs.some(n => Math.floor(n/65025)%2 && Math.floor(n/255)%255 === 254), inputs);
    if (game !== 'starter') assert.ok(await script('window.scheduled') > 1024);
}
