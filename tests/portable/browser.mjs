import {checkDevices} from './qualify.mjs';
import {browser} from './chrome.mjs';
import {gestures} from './orbit.mjs';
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
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';

const [root, game, output] = process.argv.slice(2);
const renderer = process.env.TENON_TEST_RENDERER || 'software';
const effects = process.env.TENON_TEST_FX || (renderer==='gpu'?'2':'1');
const gpu = renderer === 'gpu';
const stride = gpu ? (game === 'starter' ? 60 : 120) : 30;
const cases = {
    contact: [8, 'Contact | ready'], refine: [6, 'Settle | 6 ticks'],
    paged: [8, 'Marble | 8 frames'], velocity: [26, 'Shuttle | 26'],
    meridian: [840, 'Meridian | 840 ticks | 3/3 seals | solved'],
    beams: [2, 'Shaft | drawn'], retained: [8, 'Retained | 8 ticks'],
    penumbra: [8, 'Emitter | ready'], gloss: [8, 'Gloss | ready'],
    defocus: [2, 'DOF | drawn'], glass: [2, 'Glass | drawn'],
    showcase: [1620, 'Showcase | gallery | 1620 ticks | 9 / 9'],
    surface: [12, 'Pool | 12 ticks'],
    layers: [2, 'Layers | drawn'], patterns: [2, 'Gallery | 2 ticks | assets/Stage.tnm'],
    transforms: [2, 'Layers | drawn'],
    stripes: [2, 'Layers | drawn'],
    particles: [2, 'Puffs | 2 frames'],
    terrain: [6, 'Paged hill | 6 frames'], joins: [11, 'Paged hill | 11 frames'],
    starter: [120, 'First light | 120 ticks'],
    voyage: [1440, 'Voyage | won | gates 5/5 | race ticks 485'],
    crossing: [1440, 'Ember Crossing | won | tick 681 | hp 4 | seals 6/6 | enemies 6/6 | score 1618']
};
const [ticks, expected] = cases[game];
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
await browser(gpu, async ({call,script,errors}) => {
    async function load(width, height, query, fx = effects) {
        await call('Emulation.setDeviceMetricsOverride', {width,height,deviceScaleFactor:1,mobile:width<600});
        const mode=query.includes('renderer=') ? '' : '&renderer='+renderer;
        await call('Page.navigate', {url:url + query + mode + (fx===null ? "" : "&fx=" + fx)});
        for (let i=0;i<1200;++i) {
            await wait(50);
            const d = await script('document.querySelector("canvas")?.dataset.frames');
            assert.deepEqual(errors, []);
            if (+d >= 2) return;
        }
        throw new Error('Game did not present two frames');
    }
    async function result() {
        let latest, stamp=Date.now(), started=stamp;
        for (;;) {
            const d = await script('({...document.querySelector("canvas").dataset})');
            assert.deepEqual(errors, []);
            if (d.state === 'complete') {
                assert.equal(+(d.completed||0),+(d.submitted||0),'GPU work after game completion');
                return d;
            }
            const now=Date.now();
            if (latest?.ticks !== d.ticks) {
                if (process.env.TENON_BROWSER_TIMES)
                    console.log('frame', d.frames, d.ticks, now-started, now-stamp);
                stamp = now;
                latest = d;
            }
            if (now-stamp>75000 || now-started>300000)
                throw new Error('Game stalled ' + JSON.stringify({elapsed:now-started,idle:now-stamp, ...d}));
            await wait(60);
        }
    }
    async function capture(suffix) {
        if (!output) return;
        const shot = await call('Page.captureScreenshot', {format:'png'});
        fs.writeFileSync(path.join(output,'browser-'+game+'-'+suffix+'.png'), Buffer.from(shot.data,'base64'));
    }
    await call('Page.enable');
    await call('Runtime.enable');
    await call('Log.enable');
    if (['defocus','glass','beams','penumbra'].includes(game)) {
        await lens({load,call,result,script,gpu,game});
    } else if (game==='meridian') {
        await meridian({script,call,load,result,capture,expected,ticks,gpu,output});
        await gestures({call,script,load,result,capture});
    } else if (game==='showcase') {
        await book({script,call,load,result,capture,expected,ticks,gpu});
    } else if (game==='stripes') {
        const {stripes} = await import('./stripes.mjs');
        await stripes({load,script,gpu});
    } else if (game==='refine' || game==='velocity') {
        const suite = game==='refine' ? await import('./refine.mjs') : await import('./velocity.mjs');
        await suite.refinement({load,result,script,gpu,call});
        const {inspection} = await import('./probe.mjs');
        if (game==='refine') await inspection({load,call,script,capture});
    } else if (game==='paged') {
        const {paged} = await import('./paged.mjs');
        await paged({load,result,script,expected,gpu,ticks});
    } else if (['terrain','joins','particles','surface','layers','transforms','patterns','contact','gloss','retained'].includes(game)) {
        await preview({game, gpu, call, script, load, result, expected, ticks, output});
    } else {
        await load(1180,760,'?width=480&rays=240&demo=1&intro=1&record=1&save=1&ticks='+ticks+'&stride='+stride);
        const demo = await result();
        console.log('Demo', game, demo);
        assert.equal(demo.result, expected);
        assert.equal(+demo.ticks, ticks);
        assert.equal(+demo.frames, ticks/stride);
        assert.equal(demo.renderer, gpu ? 'webgpu' : 'wasm-rt');
        // Reduced ray budgets put the world on its own layer. Check the
        // composite so a visible HUD cannot hide an empty game surface.
        const colors = await script(`(() => {
            const world = document.querySelector('#world'), hud = document.querySelector('#tenon-game');
            const copy = document.createElement('canvas');
            copy.width=hud.width;
            copy.height=hud.height;
            const ctx=copy.getContext('2d');
            if (!world.hidden) ctx.drawImage(world,0,0,copy.width,copy.height);
            const count=()=>new Set(new Uint32Array(ctx.getImageData(0,0,copy.width,copy.height).data.buffer)).size;
            const n=count();
            ctx.drawImage(hud,0,0);
            return [n,count()];
        })()`);
        assert.ok(colors[1]>64 && (game==='starter' || colors[0]>64), colors);
        await capture(gpu ? 'gpu-finish' : 'finish');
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
            await load(1180,760,'?width=320&ticks=4&fx=1');
            await result();
            await capture('gpu-title');
        }
        if (!gpu) {
            await load(960,640,'?replay=1&width=320&ticks='+ticks+'&stride=60');
            const replay = await result();
            assert.equal(replay.result, expected);
            console.log('Replay', replay);
            await load(390,844,'?width=640&ticks=80&rays=144');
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
        if (!gpu && game==='starter') await checkDevices({call,script,load});
        if (game === "voyage") await radio({load,script,call,result,capture});
    }
});
server.kill();
