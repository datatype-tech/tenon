import {meridian} from './meridian.mjs';
import {debug} from './debug.mjs';
import {lens} from './lens.mjs';
import {book} from './book.mjs';
import {restore} from './restore.mjs';
import {radio} from "./radio.mjs";
import {exercise} from './control.mjs';
import assert from 'node:assert/strict';
import {preview} from './preview.mjs';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';

const [root, game, output] = process.argv.slice(2);
const renderer = process.env.TENON_TEST_RENDERER || 'software';
const effects = process.env.TENON_TEST_FX || (renderer==='gpu'?'2':'1');
const gpu = renderer === 'gpu';
const stride = gpu ? (game === 'starter' ? 60 : 120) : 30;
const cases = {
    meridian: [840, 'Meridian | 840 ticks | 3/3 seals | solved'],
    beams: [2, 'Shaft | drawn'],
    defocus: [2, 'DOF | drawn'],
    showcase: [1620, 'Showcase | gallery | 1620 ticks | 9 / 9'],
    surface: [12, 'Pool | 12 ticks'],
    layers: [2, 'Layers | drawn'],
    particles: [2, 'Puffs | 2 frames'],
    terrain: [6, 'Paged hill | 6 frames'],
    starter: [120, 'First light | 120 ticks'],
    voyage: [1440, 'Voyage | won | gates 5/5 | race ticks 485'],
    crossing: [1440, 'Ember Crossing | won | tick 681 | hp 4 | seals 6/6 | enemies 6/6 | score 1618']
};
const [ticks, expected] = cases[game];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tenon-browser-'));
// Exercise the CLI's actual loopback allowlist, MIME types and file layout.
const serve = fileURLToPath(new URL('../../portable/serve.py', import.meta.url));
const server = spawn('python3',['-B',serve,root,'--port','0'], {stdio:['ignore','pipe','ignore']});
const url = await new Promise((resolve,reject) => {
    server.once('error', reject);
    server.once('exit', () => reject(new Error('Preview failed')));
    server.stdout.once('data', d => resolve(String(d).trim().split(/\s+/).pop()));
});
process.on('exit', () => server.kill());
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\/$/);
assert.equal((await fetch(url+'game.wasm',{method:'HEAD'})).headers.get('Content-Type'),'application/wasm');
assert.equal((await fetch(url+'bid.mod')).status,404);
// GPU tests run inside Chrome's own ANGLE/Vulkan loader. The Linux CPU
// negative test deliberately sets invalid system ICD paths in the parent.
const env = {...process.env};
for (const key of ['VK_INSTANCE_LAYERS','VK_DRIVER_FILES','VK_ICD_FILENAMES']) delete env[key];
const child = spawn(process.env.CHROME || 'google-chrome', [
    '--headless', ...(gpu ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] :
        ['--disable-gpu']), '--disable-background-networking', '--no-proxy-server',
    '--remote-debugging-port=0', '--user-data-dir=' + profile, '--disable-dev-shm-usage',
    ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), 'about:blank'
], {stdio: 'ignore', env});
let socket;
try {
    const port = path.join(profile, 'DevToolsActivePort');
    for (let i=0; i<150 && !fs.existsSync(port); ++i) await wait(50);
    const address = 'http://127.0.0.1:' + fs.readFileSync(port, 'utf8').split('\n')[0];
    const tab = (await (await fetch(address + '/json/list')).json()).find(t => t.type === 'page');
    socket = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    const pending = new Map(), errors = [];
    let id = 0;
    socket.onmessage = event => {
        const msg = JSON.parse(event.data);
        if (msg.id) {
            pending.get(msg.id)(msg);
            pending.delete(msg.id);
        } else if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.text);
        else if (msg.method === 'Log.entryAdded' && msg.params.entry.text.includes('GL_INVALID'))
            errors.push(msg.params.entry.text);
        else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error')
            errors.push(msg.params.args[0].description || msg.params.args[0].value);
    };
    const call = (method, params={}) => new Promise((resolve, reject) => {
        pending.set(++id, msg => msg.error ? reject(msg.error) : resolve(msg.result));
        socket.send(JSON.stringify({method, params, id}));
    });
    async function script(expression) {
        const r = await call('Runtime.evaluate', {expression, awaitPromise:true, returnByValue:true, userGesture:true});
        if (r.exceptionDetails) throw r.exceptionDetails;
        return r.result.value;
    }
    async function load(width, height, query) {
        await call('Emulation.setDeviceMetricsOverride', {width,height,deviceScaleFactor:1,mobile:width<600});
        await call('Page.navigate', {url:url + query + "&renderer=" + renderer + "&fx=" + effects});
        for (let i=0;i<300;++i) {
            await wait(50);
            const d = await script('document.querySelector("canvas")?.dataset.frames');
            assert.deepEqual(errors, []);
            if (+d >= 2) return;
        }
        throw new Error('Game did not present two frames');
    }
    async function result() {
        for (let i=0;i<(gpu?1600:800);++i) {
            const d = await script('({...document.querySelector("canvas").dataset})');
            assert.deepEqual(errors, []);
            if (d.state === 'complete') return d;
            await wait(60);
        }
        throw new Error('Game did not stop at the requested tick');
    }
    async function capture(suffix) {
        if (!output) return;
        const shot = await call('Page.captureScreenshot', {format:'png'});
        fs.writeFileSync(path.join(output,'browser-'+game+'-'+suffix+'.png'), Buffer.from(shot.data,'base64'));
    }
    await call('Page.enable');
    await call('Runtime.enable');
    await call('Log.enable');
    if (game==='defocus' || game==='beams') {
        await lens({load,call,result,script,gpu,game});
    } else if (game==='meridian') {
        await meridian({script,call,load,result,capture,expected,ticks,gpu,output});
    } else if (game==='showcase') {
        await book({script,call,load,result,capture,expected,ticks,gpu});
    } else if (['terrain','particles','surface','layers'].includes(game)) {
        await preview({game, gpu, call, script, load, result, expected, ticks});
    } else {
        await load(1180,760,'?demo=1&intro=1&record=1&save=1&ticks='+ticks+'&stride='+stride);
        const demo = await result();
        console.log('Demo', game, demo);
        assert.equal(demo.result, expected);
        assert.equal(+demo.ticks, ticks);
        assert.equal(+demo.frames, ticks/stride);
        assert.equal(demo.renderer, gpu ? 'webgl2' : 'software');
        if (!gpu || game !== "starter") assert.ok(await script(`new Set(new Uint32Array(document.querySelector('canvas').getContext('2d')
            .getImageData(0,0,400,250).data.buffer)).size > 64`));
        await capture(gpu ? 'gl-finish' : 'finish');
        const tape = await script('localStorage.getItem(Object.keys(localStorage).find(k => k.endsWith("replay.tnr")))');
        assert.ok(tape?.startsWith('TENON 2 60 INTRO'));
        if (process.env.TENON_TEST_TAPE) assert.equal(tape, fs.readFileSync(process.env.TENON_TEST_TAPE, 'utf8'));
        if (game !== 'starter') {
            const best = await script('JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.endsWith(".json"))))');
            assert.deepEqual(best, {version:1, data:{best:game === 'voyage' ? 485 : 1618}});
        }
        await restore({script, load, result, capture, ticks, tape, expected});
        if (game !== 'starter') {
            await load(820,600,'?demo=1&intro=1&audio=1&layout=stereo&width=240&ticks=180&stride=60');
            await result();
            const wave = await script(`(async () => {
                const link = document.querySelector('#wave');
                const response = await fetch(link.href);
                const bytes = await response.arrayBuffer(), view = new DataView(bytes);
                const samples = new Int16Array(bytes, 44);
                let energy = 0;
                for (const x of samples) energy += Math.abs(x);
                return [link.hidden, +link.dataset.bytes, bytes.byteLength, view.getUint32(0),
                    view.getUint16(22,true), view.getUint32(24,true), view.getUint32(40,true), energy > 100000];
            })()`);
            const n = 180 * 800 * 4;
            assert.deepEqual(wave,[false, n+44, n+44, 0x52494646, 2, 48000, n, true]);
            console.log('WAV', game, n);
        }
        if (gpu) {
            await load(1180,760,'?ticks=4&fx=1');
            await result();
            await capture('gl-title');
        }
        if (!gpu) {
            await load(960,640,'?replay=1&width=320&ticks='+ticks+'&stride=60');
            const replay = await result();
            assert.equal(replay.result, expected);
            console.log('Replay', replay);
            await load(390,844,'?width=640&ticks=80');
            assert.equal(await script('document.documentElement.scrollWidth'),390);
            assert.ok(await script('document.querySelector(".touch").offsetHeight>0'));
            await capture('phone');
            for (const type of ['keyDown','keyUp'])
                await call('Input.dispatchKeyEvent',{type,code:'Enter',key:'Enter',windowsVirtualKeyCode:13});
            const rect = await script(`(() => {
                const r = document.querySelector('.primary').getBoundingClientRect();
                return [r.x+r.width/2, r.y+r.height/2];
            })()`);
            for (const type of ['mousePressed','mouseReleased'])
                await call('Input.dispatchMouseEvent',{type, x:rect[0], y:rect[1],button:'left',clickCount:1});
            const live = await result();
            console.log('Input', game, live);
            assert.equal(+live.ticks, 80);
            if (game !== 'starter') assert.match(live.result, /running/);
            await capture('playing');
            await exercise({load,call,script,result,game});
        }
        if (game === 'starter') await debug({load,script,call,capture,result});
        if (game === "voyage") await radio({load,script,call,result,capture});
    }
    assert.deepEqual(errors, []);
} finally {
    socket?.close();
    child.kill('SIGTERM');
    server.kill();
    if (child.exitCode === null && child.signalCode === null) await new Promise(r => child.once('exit',r));
    fs.rmSync(profile, {force:true, recursive:true, maxRetries:3});
}
