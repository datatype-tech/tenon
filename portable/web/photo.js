import {pixels} from './pixels.js';
import {sensor} from './sensor.js';

/** Borrow the frozen frame only while the Bid event pump is suspended.
 * A slice never retains a view of Wasm memory across an allocation. */
export function photography(game, runtime, english, workers, fail, gpu) {
    const el = id => document.getElementById(id);
    const dialog = el('studio'), image = el('exposure'), marker = el('target');
    const render = el('expose'), save = el('download'), meter = el('meter');
    const info = el('photoinfo'), message = el('photomsg'), button = el('photo');
    const t = (zh, en) => english ? en : zh;
    const ctx = image.getContext('2d'), paths = el('photo-path');
    const hint = t('GPU 后的数字为光线最大反弹次数。', 'The GPU number is the maximum bounce count.');
    paths.title = hint;
    const resolution = sensor(game,image,paths,english);
    let exposure, preferred;
    image.setAttribute('aria-label', t('光追照片', 'Ray-traced still'));
    meter.setAttribute('aria-label', t('渲染进度','Rendering progress'));
    let ptr = 0, handle, focus = 0, started, samples, ready = false;
    let generation = 0, repaint = 0, running = false;
    /** Keep tracing independent of the frame rate of the live preview.
     * Yield to input between slices and paint only a few times per second. */
    const queue = new MessageChannel();
    queue.port1.onmessage = e => { if (e.data === generation) draw(); };
    function release() {
        ++generation;
        exposure?.abort();
        exposure = null;
        cancelAnimationFrame(handle);
        if (ptr && !running) runtime().tenon_photo_end();
        ptr = 0;
    }
    function close() {
        release();
        dialog.close();
        game.focus({preventScroll:true});
    }
    async function draw() {
        if (!ptr || !dialog.open) return;
        const wasm = runtime();
        if (document.hidden) {
            handle = requestAnimationFrame(draw);
            return;
        }
        const end = performance.now() + 10;
        let step;
        do {
            const cap=workers.size();
            const n = cap ? wasm.tenon_photo_plan(cap * (step >= 950 ? 64 : 6)) : 0;
            if (n) {
                const seq=generation;
                running=true;
                try { step=await workers.photograph(n); }
                catch (e) { fail(e); return; }
                finally { running=false; }
                if (seq!==generation) {
                    wasm.tenon_photo_end();
                    workers.flush();
                    return;
                }
            } else step = wasm.tenon_photo_work(step >= 950 ? 32 : 1);
            if (step<0) { fail(Error('Invalid photo worker result')); return; }
        } while (step < 1000 && performance.now() < end);
        if (step < 1000) {
            queue.port2.postMessage(generation);
            if (performance.now() < repaint) return;
            repaint = performance.now() + 90;
        }
        pixels(ctx,wasm.memory.buffer,ptr,image.width,image.height);
        workers.flush();
        progress(step);
    }
    function progress(step) {
        meter.value = step;
        const seconds = ((performance.now() - started) / 1000).toFixed(1);
        info.textContent = image.width + ' × ' + image.height + '  ·  ' +
            (step < 1000 ? Math.floor(step/10) + '%' : samples + ' spp  ·  ' + seconds + ' s');
        if (step === 1000) {
            save.disabled = false;
            message.textContent = t('点击照片对焦，再按「重新拍摄」。', 'Click the image to focus, then choose Retake.');
        }
    }
    async function capture(shoot, bounces) {
        exposure = new AbortController();
        const {signal} = exposure;
        const options = {samples,ev:+el('ev').value,focus,iris:+el('iris').value,bounces};
        image.dataset.renderer = 'webgpu';
        image.dataset.bounces = bounces;
        try {
            await shoot(ctx,options,signal,progress);
        } catch (error) {
            if (signal.aborted) return;
            console.warn('Tenon camera:',error.message);
            exposure = null;
            paths.value = '0';
            paths.disabled = !gpu.lens();
            resolution.open();
            info.textContent = t('拍摄中断','Exposure interrupted');
            message.textContent = t('GPU 无法完成这次拍摄。可选择 CPU 后重新拍摄。',
                'GPU capture unavailable. Choose CPU and retake.');
        }
    }
    function expose() {
        if (running) { release(); workers.defer(expose); return; }
        if (!dialog.open) return;
        release();
        save.disabled = true;
        started = performance.now();
        repaint = 0;
        samples = +el('samples').value;
        info.textContent = t('准备中…', 'Preparing…');
        meter.value = 0;
        message.textContent = t('游戏已冻结。按 Esc 可随时返回。','Game frozen. Press Esc to return at any time.');
        const shoot = gpu.lens(), bounces = +paths.value;
        if (shoot) preferred = bounces;
        resolution.resize(shoot && bounces);
        handle = requestAnimationFrame(() => {
            if (shoot && bounces) { capture(shoot,bounces); return; }
            image.dataset.renderer = 'wasm-rt';
            delete image.dataset.bounces;
            ptr = runtime().tenon_photo_begin(samples, +el('ev').value, focus, +el('iris').value);
            if (!ptr) {
                info.textContent = t('无法渲染', 'Unavailable');
                message.textContent = t('请降低游戏分辨率，最多支持 207 万像素。',
                    'Lower the game resolution. This mode supports up to 2,073,600 pixels.');
                return;
            }
            draw();
        });
    }
    button.onclick = () => {
        if (!ready || dialog.open || document.querySelector('#tenon-input:not([hidden])')) return;
        if (workers.defer(button.onclick)) return;
        if (!el('display').hidden) el('options').click();
        if (!el('library').hidden) el('tapes').click();
        focus = 0;
        marker.hidden = true;
        paths.disabled = !gpu.lens();
        paths.value = paths.disabled ? '0' : String(preferred ?? 3);
        resolution.open();
        dialog.showModal();
        expose();
    };
    dialog.oncancel = e => { e.preventDefault(); close(); };
    el('return').onclick = close;
    render.onclick = expose;
    image.onclick = e => {
        if (!ptr && !exposure) return;
        const rect = image.getBoundingClientRect();
        const u = (e.clientX-rect.left)/rect.width, v = (e.clientY-rect.top)/rect.height;
        const z = runtime().tenon_photo_focus(Math.floor(u*game.width), Math.floor(v*game.height));
        if (!z) {
            message.textContent = t('请点选透视镜头内的物体。','Pick a surface in a perspective view.');
            return;
        }
        focus = z;
        if (+el('iris').value <= 0) el('iris').value = '0.025';
        marker.hidden = false;
        marker.style.left = u * 100 + '%';
        marker.style.top = v * 100 + '%';
        message.textContent = t('对焦距离 ', 'Focus distance ') + z.toFixed(3) +
            t('  ·  重新拍摄后生效', '  ·  Retake to apply');
    };
    el('refocus').onclick = () => {
        focus = 0;
        marker.hidden = true;
        message.textContent = t('已恢复场景焦点，重新拍摄后生效。','Scene focus restored. Retake to apply.');
    };
    save.onclick = () => image.toBlob(blob => {
        if (!blob) return;
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'tenon-' + game.dataset.ticks + '-' + samples + 'spp.png';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href),5000);
    });
    document.addEventListener('keydown', e => {
        if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
        if (dialog.open && e.code==='Escape') {
            e.preventDefault();
            close();
            return;
        }
        if (e.code!=='F8') return;
        e.preventDefault();
        if (!e.repeat) dialog.open ? close() : button.click();
    }, true);
    return {
        active: () => running || dialog.open,
        ready(value) { ready = value; button.disabled = !value; }
    };
}
