import {mount, complete} from './theme.js';
import {shell} from './shell.js';
import {team} from './workers.js';
import {pixels} from './pixels.js';
import {photography} from './photo.js';
import {inspect} from './inspector.js';
import {editor} from './text.js';
import {pad} from './pad.js';
import {requests} from './network.js';
import {graphics} from './gpu.js';
import {video} from './video.js';
import {viewport} from './viewport.js';
import {clock} from './clock.js';
import {controls} from './controls.js';
import {library} from './replays.js';
import {wasi, audio, storage} from './host.js';
import {qualify} from './qualify.js';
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
let engine, stack, steps, skip, ticks = 0, frames = 0;
let restoring = false, deferred = 0, frameStart = performance.now();
const memory = () => engine.memory;
const blocks = requests(memory);
const monitor = inspect(canvas, () => engine, english, enabled('debug'), blocks.stats);
const workers = team(canvas,query);
const mixer = audio(memory);
if (query.get('qualify')==='1') qualify(canvas,mixer,query);
const files = storage(memory, () => document.querySelector('#tenon-title').textContent, saved => menu.notice(saved));
const menu = library(files, english, canvas);
const {sample, attach, keep, remap, bind, rumble} = controls(canvas, mixer.enable, query.get('rumble')!=='0');
const gpu = graphics(memory, canvas, query.get('renderer') || 'auto',monitor,fail);
const studio = photography(canvas, () => engine, english, workers,fail,gpu);
const advance = clock(gpu,monitor,studio,keep,limit,stride);
const display = video(canvas,gpu,query,limit,()=>engine,english,workers);
const size = viewport(canvas,query,limit,number,()=>engine,display,remap);
const host = {
    ...blocks.imports,
    seconds: () => performance.now()*0.001,
    script(key,remaining,ptr) {
        const v=monitor.checkpoint(key,ptr);
        if (key!==-3 || !v) return v;
        ticks -= remaining; steps -= remaining; skip=false; return v;
    },
    ...editor(memory, canvas, english),
    pad: pad(memory, attach, bind), rumble,
    open(title, ptr, count) {
        const bytes = new Uint8Array(memory().buffer, title);
        const game = new TextDecoder().decode(bytes.slice(0, bytes.indexOf(0)));
        mount(canvas,game);
        const opts = new Int32Array(memory().buffer, ptr, count);
        const {width,height} = size.open(opts[0]);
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
        const effects = number('fx', 0, 2, opts[14] === 2 ? 2 : 1);
        opts.set([width, height, +demo, query.has('lang') ? +english : -1, +hide, +intro, wind,
            weather.indexOf(query.get('weather')), number('lod', 0, 2, 2), +enabled('mute'),
            +(enabled('settings') && !demo && !intro && !hide && !replay && !resume),
            replay ? 0 : (enabled('record') ? 1 : 2), +replay, +persist, effects,
            +offline, +offline, layout, +silent, +resume, resume ? number('resume-tick', 1, 21600000, 0) : 0,
            query.has('detail-px') ? Math.round(detail*1000000) : opts[21], ...display.init(width,game,opts,effects)]);
        canvas.dataset.effects = opts[14];
        canvas.dataset.rays = opts[22];
        return 1;
    },
    next(ptr) {
        if (engine.asyncify_get_state() === 2) {
            engine.asyncify_stop_rewind();
            if (restoring) {
                restoring = false;
                return 1;
            }
            sample(memory(), ptr, skip);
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
        pixels(ctx,memory().buffer,ptr,canvas.width,canvas.height);
        gpu.report(engine);
        panel.hidden = true;
        studio.ready(true);
        canvas.dataset.frames = ++frames;
        canvas.dataset.ticks = ticks;
        canvas.dataset.triangles = engine.tenon_triangles();
        // The runtime releases scene data when the final present returns.
        monitor.sample(frames, ticks, frameStart, deferred);
        deferred = 0;
    },
    ...gpu.api,
    fetchSave: files.fetchSave,
    storeSave: files.storeSave,
    pcm: mixer.pcm, queued: mixer.queued,
    drain: mixer.drain,
    wave: mixer.wave,
};
async function finish(code) {
    if (code) throw new Error(log[2].trim() || 'Game exit ' + code);
    monitor.finish();
    studio.ready(false);
    canvas.dataset.state = 'draining';
    blocks.finish();
    await gpu.finish();
    // The final canvas and recordings no longer depend on Wasm views.
    workers.close(); engine = null;
    if (canvas.dataset.state === 'error') return;
    menu.end(!limit);
    complete(canvas, log[1].trim());
}
function fail(err) {
    workers.close();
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
// Suspend the Bid main loop at its event pump.
function run() {
    const before=frames, code=engine.__main_void(0,0);
    if (frames>before && canvas.dataset.state==='running') gpu.cpu(performance.now()-frameStart);
    if (engine.asyncify_get_state() !== 1) return finish(code).catch(fail);
    engine.asyncify_stop_unwind();
    if (workers.resume(run,fail)) return;
    workers.flush(); requestAnimationFrame(frame);
}
function frame(now) {
    if (canvas.dataset.state !== 'running') return;
    // Fixed-step captures can wait for submitted I/O. Live input never waits.
    if (limit && blocks.busy()) return requestAnimationFrame(frame);
    const resize = !restoring && size.pending(now);
    const action = advance(now,ticks,restoring,resize);
    if (!action) return requestAnimationFrame(frame);
    ({steps,skip} = action);
    ticks += steps;
    try {
        const before = frames;
        frameStart = performance.now();
        if (resize && !skip) size.apply(now);
        engine.asyncify_start_rewind(stack);
        run();
        if (skip && frames===before) deferred += steps;
    } catch (error) { fail(error); }
}
async function start() {
    shell(canvas, query, english, monitor);
    if (!(detail >= 0 && detail <= 64)) throw new Error('Invalid detail-px (0 to 64)');
    const imports = {tenon: host, wasi_snapshot_preview1: wasi(memory, (fd, text) => {
        log[fd] = (log[fd] + text).slice(-4096);
        if (text.trim()) (fd === 2 ? console.error : console.log)(text.trimEnd());
    })};
    engine = await workers.load(imports);
    monitor.init(query.get('view'));
    const ready = gpu.prepare(engine,display.refresh);
    if (limit || workers.size() || (query.get('renderer') || 'auto') !== 'auto') await ready;
    else ready.catch(fail);
    if (canvas.dataset.state === 'error') return;
    stack = engine.tenon_stack();
    canvas.dataset.state = 'running';
    canvas.focus({preventScroll: true});
    run();
}
start().catch(fail);
