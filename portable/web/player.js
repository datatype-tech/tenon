import {editor} from './text.js';
import {pad} from './pad.js';
import {graphics} from './gpu.js';
import {controls} from './controls.js';
import {library} from './replays.js';
import {wasi, audio, storage} from './host.js';

const canvas = document.querySelector('canvas');
const panel = document.querySelector('#status');
const status = panel.querySelector('span');
const ctx = canvas.getContext('2d', {alpha: true});
const query = new URLSearchParams(location.search);
const english = query.get('lang') === 'en';
const enabled = key => ['1', 'true', ''].includes(query.get(key));
function number(key, min, max, fallback) {
    const value = Number(query.get(key));
    return query.has(key) && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}
const speed = Number.parseFloat(query.get('wind'));
const wind = speed>=0 && speed<=85 && speed===Number(query.get('wind')) ? Math.round(speed*1000000) : -1;
const detail = Number(query.get('detail-px'));
if (!(detail >= 0 && detail <= 64)) throw new Error('Invalid detail-px (0 to 64)');
const limit = number('ticks', 1, 1296000, 0);
const stride = limit ? number('stride', 1, 120, 1) : 0;
const weather = ['off', 'clear', 'sunset', 'cloudy', 'rain', 'storm', 'snow', 'fog'];
const log = ['', '', ''];
let engine, stack, steps, lag = 0, previous, ticks = 0, frames = 0, image;

let restoring = false;
const memory = () => engine.memory;
const mixer = audio(memory);
const files = storage(memory, () => document.querySelector('h1').textContent, saved => menu.notice(saved));
const menu = library(files, english, canvas);
const {sample, attach} = controls(canvas, mixer.enable);
const host = {
    ...editor(memory, canvas, english),
    pad: pad(memory, attach),
    open(title, ptr, count) {
        const bytes = new Uint8Array(memory().buffer, title);
        const game = new TextDecoder().decode(bytes.subarray(0, bytes.indexOf(0)));
        document.querySelector('h1').textContent = game;
        document.title = game + ' · Tenon';
        const opts = new Int32Array(memory().buffer, ptr, count);
        const width = number('width', 160, 3840, matchMedia('(pointer: coarse)').matches ? 640 : 800);
        const height = number('height', 90, 2160, Math.round(width * 9 / 16));
        const replay = enabled('replay'), resume = !replay && enabled('resume');
        const demo = enabled('demo') && !replay, intro = enabled('intro'), hide = enabled('no-hud');
        const persist = query.has('save') ? enabled('save') : !demo && !replay;
        const offline = limit > 0 && enabled('audio');
        const silent = enabled('no-audio');
        const layout = new Map([['headphones', 0], ['stereo', 2], ['5.1', 6], ['7.1', 8]])
            .get(query.get('layout')) ?? 0;
        if (enabled('audio') && (!limit || silent || limit * 1600 * (layout || 2) + 68 > 96 * 1024 * 1024))
            throw new Error(english ? 'Audio export requires ticks within the 96 MiB limit and enabled audio.'
                : '音频导出需要开启音频并指定 ticks，上限为 96 MiB。');
        document.querySelector('#audio').disabled = silent || offline;
        menu.start(replay);
        opts.set([width, height, +demo, query.has('lang') ? +english : -1, +hide, +intro, wind,
            weather.indexOf(query.get('weather')), number('lod', 0, 2, 2), +enabled('mute'),
            +(enabled('settings') && !demo && !intro && !hide && !replay && !resume),
            replay ? 0 : (enabled('record') ? 1 : 2), +replay, +persist, number('fx', 0, 2, 1),
            +offline, +offline, layout, +silent, +resume, resume ? number('resume-tick', 1, 21600000, 0) : 0,
            Math.round(detail*1000000)]);
        canvas.width = width;
        canvas.height = height;
        document.documentElement.style.setProperty('--ratio', width / height);
        return 1;
    },
    next(ptr) {
        if (engine.asyncify_get_state() === 2) {
            engine.asyncify_stop_rewind();
            if (restoring) {
                restoring = false;
                return 1;
            }
            sample(memory(), ptr);
            return steps;
        }
        const [state, done, total] = new Int32Array(memory().buffer, ptr, 3);
        restoring = state === -1;
        if (restoring) {
            status.textContent = (english ? 'Restoring game ' : '正在恢复进度 ') + Math.round(done * 100 / total) + '%';
            canvas.dataset.restored = done;
        }
        engine.asyncify_start_unwind(stack);
        return 0;
    },
    present(ptr) {
        mixer.drain();
        if (!image || image.data.buffer !== memory().buffer || image.data.byteOffset !== ptr) {
            const pixels = new Uint8ClampedArray(memory().buffer, ptr, canvas.width * canvas.height * 4);
            image = new ImageData(pixels, canvas.width, canvas.height);
        }
        ctx.putImageData(image, 0, 0);
        panel.hidden = true;
        canvas.dataset.frames = ++frames;
        canvas.dataset.ticks = ticks;
    },
    ...graphics(memory, canvas, query.get('renderer') || 'auto'),
    fetchSave: files.fetchSave,
    storeSave: files.storeSave,
    pcm: mixer.pcm,
    queued: mixer.queued,
    drain: mixer.drain,
    wave: mixer.wave,
};

function finish(code) {
    if (code) throw new Error(log[2].trim() || 'Game exit ' + code);
    canvas.dataset.result = log[1].trim();
    canvas.dataset.state = 'complete';
    menu.end(!limit);
}
function fail(err) {
    console.error(err);
    canvas.dataset.state = 'error';
    panel.hidden = false;
    panel.querySelector('i').hidden = true;
    status.textContent = location.protocol === 'file:' ?
        (english ? 'Open this game through an HTTP server.' : '请通过本地 HTTP 服务打开游戏。') :
        (english ? 'Could not start game. ' : '游戏运行失败。') + err.message;
}

// Let the Bid main loop suspend at its event pump. No busy waiting, worker
// requirement, cross-origin isolation or remote dependency is necessary.
function run() {
    const code = engine.__main_void(0, 0);
    if (engine.asyncify_get_state() !== 1) return finish(code);
    engine.asyncify_stop_unwind();
    requestAnimationFrame(frame);
}
function frame(now) {
    if (document.hidden) {
        previous = undefined;
        return requestAnimationFrame(frame);
    }
    if (restoring) steps = 0;
    else if (limit) steps = Math.min(stride, limit - ticks);
    else {
        lag += previous === undefined ? 1 : Math.min(8, Math.max(0, now - previous) * .06);
        previous = now;
        steps = Math.floor(lag);
        if (!steps) return requestAnimationFrame(frame);
        lag -= steps;
    }
    ticks += steps;
    try {
        engine.asyncify_start_rewind(stack);
        run();
    } catch (error) { fail(error); }
}
document.addEventListener('visibilitychange', () => { previous = undefined; lag = 0; });

async function start() {
    if (english) {
        document.documentElement.lang = 'en';
        canvas.setAttribute('aria-label','Game');
        document.querySelector('nav').setAttribute('aria-label','Game options');
        document.querySelector('.touch').setAttribute('aria-label','Touch controls');
        status.textContent = 'Loading game…';
        document.querySelectorAll('.hints span').forEach((el, i) => {
            el.textContent = ['Move', 'Actions', 'Confirm', 'Settings'][i];
        });
        document.querySelectorAll('nav button').forEach((el, i) => {
            el.title = ['Replays', 'Pause or resume (P)', 'Mute', 'Fullscreen'][i];
            el.setAttribute('aria-label', el.title);
        });
    }
    const response = await fetch(new URL('./game.wasm', import.meta.url));
    if (!response.ok) throw new Error('game.wasm · HTTP ' + response.status);
    const imports = {tenon: host, wasi_snapshot_preview1: wasi(memory, (fd, text) => {
        log[fd] = (log[fd] + text).slice(-4096);
        if (text.trim()) (fd === 2 ? console.error : console.log)(text.trimEnd());
    })};
    const wasm = response.headers.get('Content-Type')?.startsWith('application/wasm')
        ? await WebAssembly.instantiateStreaming(response, imports)
        : await WebAssembly.instantiate(await response.arrayBuffer(), imports);
    engine = wasm.instance.exports;
    stack = engine.tenon_stack();
    canvas.dataset.state = 'running';
    canvas.focus({preventScroll: true});
    run();
}
start().catch(fail);
