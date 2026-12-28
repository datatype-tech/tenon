import {pixels} from './pixels.js';

// Borrow the frozen frame only while the Bid event pump is suspended.
// A slice never retains a view of Wasm memory across an allocation.
export function photography(game, runtime, english, workers, fail) {
    const el = id => document.getElementById(id);
    const dialog = el('studio'), image = el('exposure'), marker = el('target');
    const render = el('expose'), save = el('download'), meter = el('meter');
    const info = el('photoinfo'), message = el('photomsg'), button = el('photo');
    const t = (zh, en) => english ? en : zh;
    const ctx = image.getContext('2d');
    image.setAttribute('aria-label', t('光追照片', 'Ray-traced still'));
    meter.setAttribute('aria-label', t('渲染进度','Rendering progress'));
    let ptr = 0, handle, focus = 0, started, samples, ready = false;
    let generation = 0, repaint = 0, running = false;
    // Keep tracing independent of the frame rate of the live preview.
    // Yield to input between slices and paint only a few times per second.
    const queue = new MessageChannel();
    queue.port1.onmessage = e => { if (e.data === generation) draw(); };
    function release() {
        ++generation;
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
        meter.value = step;
        workers.flush();
        const seconds = ((performance.now() - started) / 1000).toFixed(1);
        info.textContent = image.width + ' × ' + image.height + '  ·  ' +
            (step < 1000 ? Math.floor(step/10) + '%' : samples + ' spp  ·  ' + seconds + ' s');
        if (step === 1000) {
            save.disabled = false;
            message.textContent = t('点击照片对焦，再按「重新拍摄」。', 'Click the image to focus, then choose Retake.');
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
        ctx.clearRect(0,0,image.width,image.height);
        message.textContent = t('游戏已冻结。按 Esc 可随时返回。','Game frozen. Press Esc to return at any time.');
        handle = requestAnimationFrame(() => {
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
        image.width = game.width;
        image.height = game.height;
        focus = 0;
        marker.hidden = true;
        dialog.showModal();
        expose();
    };
    dialog.oncancel = e => { e.preventDefault(); close(); };
    el('return').onclick = close;
    render.onclick = expose;
    image.onclick = e => {
        if (!ptr) return;
        const rect = image.getBoundingClientRect();
        const u = (e.clientX-rect.left)/rect.width, v = (e.clientY-rect.top)/rect.height;
        const z = runtime().tenon_photo_focus(Math.floor(u*image.width), Math.floor(v*image.height));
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
