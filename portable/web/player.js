import {mount} from './theme.js';
import {shell, loadModule} from './shell.js';
import {photography} from './photo.js';
import {inspect} from './inspector.js';
import {editor} from './text.js';
import {pad} from './pad.js';
import {graphics} from './gpu.js';
import {video} from './video.js';
import {controls} from './controls.js';
import {library} from './replays.js';
import {wasi, audio, storage} from './host.js';

const canvas = document.querySelector('#tenon-game');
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

const limit = number('ticks', 1, 1296000, 0);
const stride = limit ? number('stride', 1, 120, 1) : 0;
const weather = ['off', 'clear', 'sunset', 'cloudy', 'rain', 'storm', 'snow', 'fog'];
const log = ['', '', ''];
let engine, stack, steps, lag = 0, previous, ticks = 0, frames = 0, image;

let restoring = false;
const memory = () => engine.memory;
const monitor = inspect(canvas, () => engine, english, enabled('debug'));
const studio = photography(canvas, () => engine, english);
const mixer = audio(memory);
const files = storage(memory, () => document.querySelector('#tenon-title').textContent, saved => menu.notice(saved));
const menu = library(files, english, canvas);
const {sample, attach} = controls(canvas, mixer.enable);
const gpu = graphics(memory, canvas, query.get('renderer') || 'auto',monitor,fail);
const display = video(canvas,gpu,query,limit,()=>engine,english);
const host = {
    ...editor(memory, canvas, english),
    pad: pad(memory, attach),
    open(title, ptr, count) {
        const bytes = new Uint8Array(memory().buffer, title);
        const game = new TextDecoder().decode(bytes.subarray(0, bytes.indexOf(0)));
        mount(canvas,game);
        const opts = new Int32Array(memory().buffer, ptr, count);
        // Size the HUD for fullscreen, even when the phone starts in portrait.
        const longSide = Math.max(innerWidth, innerHeight);
        const shortSide = Math.min(innerWidth, innerHeight);
        const fit = Math.min(longSide, shortSide * 16 / 9) * (devicePixelRatio || 1);
        const width = number('width', 160, 3840, Math.max(800, Math.min(2560, Math.ceil(fit / 16) * 16)));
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
            replay ? 0 : (enabled('record') ? 1 : 2), +replay, +persist, number('fx', 0, 2, opts[14] === 2 ? 2 : 1),
            +offline, +offline, layout, +silent, +resume, resume ? number('resume-tick', 1, 21600000, 0) : 0,
            query.has('detail-px') ? Math.round(detail*1000000) : opts[21], ...display.init(width,game,opts)]);
        canvas.dataset.effects = opts[14];
        canvas.dataset.rays = opts[22];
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
        gpu.report(engine);
        panel.hidden = true;
        studio.ready(true);
        canvas.dataset.frames = ++frames;
        canvas.dataset.ticks = ticks;
    },
    ...gpu.api,
    fetchSave: files.fetchSave,
    storeSave: files.storeSave,
    pcm: mixer.pcm,
    queued: mixer.queued,
    drain: mixer.drain,
    wave: mixer.wave,
};

function finish(code) {
    if (code) throw new Error(log[2].trim() || 'Game exit ' + code);
    monitor.finish();
    studio.ready(false);
    canvas.dataset.result = log[1].trim();
    canvas.dataset.state = 'complete';
    menu.end(!limit);
}
function fail(err) {
    studio.ready(false);
    console.error(err);
    canvas.dataset.state = 'error';
    panel.hidden = false;
    panel.querySelector('progress').hidden = true;
    document.querySelector('#retry').hidden = false;
    status.textContent = location.protocol === 'file:' && !document.querySelector('script[src^="data:"]') ?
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
    if (canvas.dataset.state !== 'running') return;
    if (gpu.busy(limit && ticks >= limit)) return requestAnimationFrame(frame);
    if (document.hidden || studio.active() || monitor.skip()) {
        previous = undefined;
        return requestAnimationFrame(frame);
    }
    if (restoring) steps = 0;
    else if (monitor.stepping() && (!limit || ticks < limit)) { steps = 1; lag = 0; previous = undefined; }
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
        const before = frames, start = performance.now();
        engine.asyncify_start_rewind(stack);
        run();
        if (frames > before) monitor.sample(frames, ticks, start);
    } catch (error) { fail(error); }
}
document.addEventListener('visibilitychange', () => { previous = undefined; lag = 0; });

async function start() {
    shell(canvas, query, english, monitor);
    if (!(detail >= 0 && detail <= 64)) throw new Error('Invalid detail-px (0 to 64)');
    const imports = {tenon: host, wasi_snapshot_preview1: wasi(memory, (fd, text) => {
        log[fd] = (log[fd] + text).slice(-4096);
        if (text.trim()) (fd === 2 ? console.error : console.log)(text.trimEnd());
    })};
    const wasm = await loadModule(imports);
    engine = wasm.instance.exports;
    const ready = gpu.prepare(engine,display.refresh);
    if (limit || (query.get('renderer') || 'auto') !== 'auto') await ready;
    else ready.catch(fail);
    if (canvas.dataset.state === 'error') return;
    stack = engine.tenon_stack();
    canvas.dataset.state = 'running';
    canvas.focus({preventScroll: true});
    run();
}
start().catch(fail);
