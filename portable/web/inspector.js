import {residency,tileCoverage,regionStats} from './stream.js';
import {probe} from './probe.js';
import {cadence} from './clock.js';

/** CPU time includes submission. When available, query the device timeline
 * separately and match each asynchronous result to its own submission. */
export function inspect(canvas, engine, english, visible, streaming) {
    const el = id => document.getElementById(id);
    const panel = el('inspector');
    const history = [], capacity = 240;
    const query = new URLSearchParams(location.search);
    const breakpoint=query.has('break'), watching=query.has('watch');
    const scriptMode=breakpoint?2:watching?1:0;
    const rule=new TextEncoder().encode(query.get(breakpoint?'break':'watch')||'');
    const scripts=[];
    const output=document.createElement('pre');
    output.id='script-values';
    output.hidden=true;
    const waiting=document.createElement('p');
    waiting.id='script-pending';
    waiting.hidden=true;
    waiting.textContent=english?'Waiting for GPU frame…':'等待 GPU 画面…';
    el('counters').after(output,waiting);
    const rate=cadence();
    function settle(completed=false) {
        if (completed && !frozen && !document.hidden) rate.complete(canvas.dataset.renderer,performance.now());
        if (output.hidden) return;
        const d=canvas.dataset;
        waiting.hidden=!(frozen && d.renderer==='webgpu' && +(d.completed||0)<+d.submitted);
    }
    function checkpoint(key,ptr) {
        if (key===-1) {
            if (scriptMode && (breakpoint&&watching || rule.length>256 || !rule.length || rule.includes(0)))
                throw Error('Use a single script checkpoint with 1 to 256 UTF-8 bytes');
            return scriptMode;
        }
        if (key>=0) return rule[key]||0;
        const bytes=new Uint8Array(engine().memory.buffer,ptr);
        const text=new TextDecoder().decode(bytes.slice(0,bytes.indexOf(0)));
        const sample=JSON.parse(text);
        sample.frame=(+canvas.dataset.frames||0)+1;
        scripts.push(sample);
        if (scripts.length>capacity) scripts.shift();
        const locationText=sample.file+(sample.line?':'+sample.line:'');
        output.textContent=(sample.break?'● ':'')+sample.point+'  #'+sample.tick+'  '+locationText+'\n'+
            Object.entries(sample.values).map(([k,v])=>k+'  '+(typeof v==='number'?+v.toPrecision(7):JSON.stringify(v))).join('\n');
        output.hidden=false;
        canvas.dataset.scriptTick=sample.tick;
        console.log('TENON_SCRIPT '+text);
        if (key!==-3) return 0;
        /** An embedded Editor already shows samples and has its own controls. */
        if(window.parent===window||query.get('editor')!=='1')toggle(true);
        freeze(true);
        return 1;
    }
    let buffers;
    let frozen = false, next = false, last, refresh = 0, done = false;
    const lens = probe(canvas,engine,english,()=>toggle(true));
    function freeze(on) {
        frozen = on;
        rate.reset();
        settle();
        next = false;
        last = undefined;
        el('freeze').textContent = on ? (english ? 'Resume' : '继续') : (english ? 'Freeze' : '冻结');
        el('freeze').setAttribute('aria-pressed', String(on));
        if (on) render();
    }
    function toggle(on = panel.hidden) {
        panel.hidden = !on;
        el('stats').setAttribute('aria-pressed', String(on));
        if (!on) { freeze(false); lens.cancel(); }
        else render();
        canvas.focus({preventScroll:true});
    }
    function render() {
        if (panel.hidden || !history.length) return;
        const samples = history.slice(-90);
        const recent = samples.slice(-30);
        const cost = recent.reduce((acc,s) => acc + s.cpu, 0) / recent.length;
        const point = samples.at(-1);
        const fps = Math.min(999,rate.fps());
        el('fps').textContent = done ? (english?'Complete':'已完成') : frozen ? (english?'Frozen':'已冻结') :
            (fps ? fps.toFixed(fps<10?1:0) : '–') + ' FPS';
        el('cost').textContent = 'CPU ' + cost.toFixed(1) + ' ms';
        const peak = Math.max(46, ...samples.map(s => s.ms));
        const y = ms => (31 - 30 * ms / peak).toFixed(1);
        const target = panel.querySelector('line');
        target.setAttribute('y1',y(1000/60));
        target.setAttribute('y2',y(1000/60));
        el('history').setAttribute('points', samples.map(({ms}, i) =>
            (180 * i / Math.max(1,samples.length-1)).toFixed(1) + ',' + y(ms)).join(' '));
        el('backend').textContent = [point.renderer==='webgpu' ? 'WebGPU' :
            (point.workers>1 ? 'Wasm RT × '+point.workers : 'Wasm RT'),
            canvas.width + '×' + canvas.height,(point.bytes/1048576).toFixed(0) + ' MiB'].join(' · ');
        el('sampling-mode').textContent = (english ? 'Samples ' : '采样 ') + point.rays + ' px · ' +
            point.aa.toUpperCase() + (point.filter==='off' ? '' : ' · '+point.filter);
        el('tenon-count').textContent = (english ? 'Triangles ' : '三角形 ')+point.scene.triangles+
            (english?' · Reused ':' · 复用 ')+point.scene.retainedTriangles+' · BVH '+point.scene.nodes;
        const film = point.film;
        el('sampling-progress').textContent = film ? (english ? 'World ' : '场景 ') +
            film.width+'×'+film.height+' · '+(film.tracking ?
            film.motion==='surface' ? (english ? 'objects' : '物件重投影') :
            film.motion==='mixed' ? (english ? 'scene + camera' : '物件与相机重投影') :
            (english ? 'camera' : '相机重投影') :
            film.cached ? (english ? 'cached' : '已缓存') :
            film.coverage+'/'+film.passes) : '';
        const b = point.buffers;
        el('tenon-storage').textContent = b ?
            (english ? 'Buffers ' : '缓冲 ')+(b.total/1048576).toFixed(1)+' MiB'+
            (english ? ' · Write ' : ' · 写入 ')+Math.ceil(b.written/1024)+' KiB' : '';
        const gpu = recent.filter(s=>s.gpu).at(-1)?.gpu;
        el('device-time').textContent = gpu && point.renderer==='webgpu' ?
            (english ? 'Trace ' : '光追 ')+gpu.trace.toFixed(1)+
            (gpu.estimate ? (english ? ' · Fill ' : ' · 重建 ')+gpu.estimate.toFixed(1) : '')+
            (english ? ' · Post ' : ' · 后期 ')+
            gpu.resolve.toFixed(1)+' ms' : '';
        el('counters').textContent = 'Frame ' + point.frame + '   Tick ' + point.tick;
        if (point.deferred) el('counters').textContent +=
            (english ? ' · Ticks without drawing ' : ' · 未绘制步数 ') + point.deferred;
        if (point.regions) el('counters').textContent += regionStats(point.regions,english);
        if (point.mips) {
            const m=point.mips;
            el('counters').textContent += ' · Mips '+Math.ceil(m.bytes/1024)+' / '+
                Math.ceil(m.budget/1024)+' KiB · '+m.pending+' pending'+(m.failed?' · '+m.failed+' failed':'');
            if (m.tableBytes) el('counters').textContent += ' · Tiles '+m.tiles+
                ' / '+m.tilePending+' pending / '+m.tileLimited+' limited'+
                (m.feedbackBytes?' / '+m.sampled+' sampled / '+m.prioritized+' prioritized':'');
        }
        if (point.pages) {
            const p = point.pages;
            el('counters').textContent += ' · Pages ' + p.resident + '/' + p.count +
                ' · ' + Math.ceil(p.bytes / 1024) + ' KiB · ' + p.pending + ' pending';
            if (p.blocks) el('counters').textContent += ' · ' + p.blocks.cached + ' blocks · ' +
                Math.ceil(p.blocks.received/1024) + ' KiB ↓ · ' + p.blocks.pending + ' active' +
                (p.blocks.failed ? ' · ' + p.blocks.failed + (english ? ' failed' : ' 次失败') : '');
        }
        el('trace').disabled = false;
    }
    el('freeze').onclick = () => freeze(!frozen);
    el('frame').onclick = () => { freeze(true); next = true; };
    el('dismiss').onclick = () => toggle(false);
    el('trace').disabled = true;
    el('trace').onclick = () => {
        const data = {version:1, game:document.querySelector('#tenon-title').textContent,
            width:canvas.width, height:canvas.height, probe:lens.last(), samples:history, ...(scripts.length?{scripts}:{})};
        const url = URL.createObjectURL(new Blob([JSON.stringify(data)], {type:'application/json'}));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'tenon-frames.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url),5000);
    };
    panel.hidden = !visible;
    el('stats').setAttribute('aria-pressed', String(visible));
    document.addEventListener('visibilitychange', () => { last = undefined; rate.reset(); });
    return {
        toggle, checkpoint, settle, init:lens.init,
        measuring() { return !panel.hidden; },
        storage(value) { buffers = value; },
        timing(serial,trace,resolve,estimate) {
            const sample = history.findLast(s=>s.submitted===serial && s.renderer==='webgpu');
            if (sample) sample.gpu = {trace,resolve,estimate};
            if (frozen || done) render();
        },
        frozen() { return frozen; },
        skip() { return frozen && !next; },
        stepping() { const step = next; next = false; return step; },
        sample(frame, tick, start, deferred) {
            settle(canvas.dataset.renderer!=='webgpu');
            if (done) return;
            const now = performance.now(), cpu = now - start;
            const ms = last === undefined ? cpu : now - last;
            last = now;
            const metric = engine().tenon_page_metric;
            const {pages,regions,mips}=residency(metric,streaming);
            if (mips?.tableBytes && !panel.hidden) mips.coverage=tileCoverage(engine());
            const d = canvas.dataset;
            const film = d.film ? {anisotropy:+d.anisotropy,width:+d.film,height:+d.rows,coverage:+d.coverage,
                motion:d.motion,passes:+d.passes,cached:!!+d.cached,tracking:!!+d.tracking} : undefined;
            history.push({frame, scene:lens.scene(), film, pages, regions, mips, deferred,
                workers:+d.workers||1, workerPasses:+d.workerPasses||0, photoPasses:+d.photoPasses||0,
                buffers:d.renderer==='webgpu' ? buffers : undefined, submitted:+d.submitted||0, tick, time:now, ms, cpu, renderer:canvas.dataset.renderer,
                bytes:engine().memory.buffer.byteLength,rays:+canvas.dataset.rays,
                aa:canvas.dataset.aa, filter:canvas.dataset.filter, completed:+canvas.dataset.completed || 0});
            buffers = undefined;
            if (history.length > capacity) history.shift();
            if (!panel.hidden && (now > refresh || frozen || history.length === 1)) {
                render();
                refresh = now + 180;
            }
        },
        finish() {
            done = true;
            lens.finish();
            el('frame').disabled = el('freeze').disabled = true;
            render();
        }
    };
}
