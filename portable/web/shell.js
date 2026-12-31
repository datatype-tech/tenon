/** Keep the canvas, panel and key bindings usable on a touchscreen or a keyboard. */
export function shell(canvas, query, english, inspector) {
    fullscreen(canvas);
    const el = id => document.getElementById(id);
    const form = el('display'), options = el('options');
    const close = () => {
        form.hidden = true;
        options.setAttribute('aria-expanded', 'false');
    };
    const tools=el('tools'), header=tools.closest('header');
    /** Menus open below a vertically centered title bar. Reserve exactly the
     * remaining viewport height instead of assuming a fixed header offset. */
    const fit = () => {
        const bottom = header.getBoundingClientRect().bottom;
        header.style.setProperty('--panel-room', Math.max(0, innerHeight-bottom-4)+'px');
    };
    window.addEventListener('resize',fit);
    new ResizeObserver(fit).observe(header);
    function expand(show) {
        tools.setAttribute('aria-expanded',String(show));
        if (!show) {
            close();
            if (!el('library').hidden) el('tapes').click();
        }
    }
    tools.onclick = () => expand(tools.getAttribute('aria-expanded')!=='true');
    const full = () => !!document.fullscreenElement || document.documentElement.classList.contains('tenon-full');
    for (const name of ['fullscreenchange','tenonviewchange']) document.addEventListener(name,()=>{
        expand(false);
        el('fullscreen').setAttribute('aria-pressed',String(full()));
        fit();
    });
    document.addEventListener('pointerdown',e=>{
        if (full() && !header.contains(e.target)) expand(false);
    });
    if (english) {
        document.documentElement.lang = 'en';
        canvas.setAttribute('aria-label','Game');
        el('tenon-channel').setAttribute('aria-label','Debug view');
        document.querySelector('#controls').setAttribute('aria-label','Game options');
        document.querySelector('#tenon-player .touch').setAttribute('aria-label','Touch controls');
        document.querySelector('#status span').textContent = 'Loading game…';
        document.querySelector('#status progress').setAttribute('aria-label','Loading progress');
        document.querySelectorAll('[data-en]').forEach(el => { el.textContent = el.dataset.en; });
        document.querySelectorAll('#tenon-player .hints span').forEach((el, i) => {
            el.textContent = ['Move', 'Actions', 'Confirm', 'Settings'][i];
        });
        const titles = {tools:'Game menu', tapes:'Replays', pause:'Pause or resume (P)', audio:'Mute',
            options:'Display options', fullscreen:'Fullscreen'};
        for (const [id,title] of Object.entries(titles)) {
            el(id).title = title;
            el(id).setAttribute('aria-label', title);
        }
    }
    el('retry').onclick = () => location.reload();
    options.onclick = () => {
        if (!form.hidden) return close();
        if (!el('library').hidden) el('tapes').click();
        options.setAttribute('aria-expanded','true');
        fit();
        form.hidden = false;
        const {width,height} = canvas;
        const resolution = form.elements.width;
        resolution.replaceChildren();
        const auto = !query.has('width') && !query.has('height');
        resolution.add(new Option(english ? 'Automatic' : '跟随窗口', 'auto', false, auto));
        for (const w of [...new Set([width,480,640,800,960,1280,1600,1920,2560,3840])].sort((a,b) => a-b)) {
            const h = Math.round(w * height / width);
            if (h < 90 || h > 2160) continue;
            resolution.add(new Option(w + ' × ' + h, w, false, !auto && w === width));
        }
        form.elements.renderer.value = ({webgpu:'gpu',wasm:'software'})[query.get('renderer')] ||
            query.get('renderer') || 'auto';
        form.elements.lang.value = english ? 'en' : 'zh';
        form.elements.fx.value = canvas.dataset.effects || '1';
        resolution.focus({preventScroll:true});
    };
    form.onsubmit = event => {
        event.preventDefault();
        const url = new URL(location.href);
        for (const [key,value] of new FormData(form)) url.searchParams.set(key, value);
        if (form.elements.width.value==='auto') {
            url.searchParams.delete('width');
            url.searchParams.delete('height');
        } else {
            url.searchParams.set('height', Math.round(form.elements.width.value * canvas.height / canvas.width));
        }
        location.assign(url);
    };
    for (const type of ['pointerdown','focusin']) document.addEventListener(type, event => {
        if (!form.hidden && !form.contains(event.target) && !options.contains(event.target)) close();
    });
    el('stats').onclick = () => { close(); inspector.toggle(); };
    document.addEventListener('keydown', event => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
        if (el('studio').open) return;
        if (event.code === 'F3') {
            event.preventDefault();
            if (!event.repeat) el('stats').click();
        } else if (event.code === 'F6' || event.code === 'F7') {
            event.preventDefault();
            if (event.repeat) return;
            if (el('inspector').hidden && (window.parent===window || new URLSearchParams(location.search).get('editor')!=='1')) el('stats').click();
            el(event.code === 'F7' ? 'frame' : 'freeze').click();
        } else if (event.code === 'Escape' && !form.hidden) {
            event.stopImmediatePropagation();
            close();
            canvas.focus({preventScroll:true});
        }
    },true);
}

/** Count real decoded bytes. Keep streaming compilation and avoid a second copy
 * of packed assets. A compressed response's Content-Length is not its decoded size. */
export async function loadModule(imports,file='./game.wasm') {
    const packed = document.getElementById('tenon-wasm');
    if (packed) {
        const text = packed.textContent;
        packed.remove();
        const padding = text.endsWith('==') ? 2 : (text.endsWith('=') ? 1 : 0);
        const bytes = new Uint8Array(text.length / 4 * 3 - padding);
        for (let i = 0; i < text.length; i += 65536) {
            const chunk = atob(text.slice(i, i + 65536));
            for (let j = 0; j < chunk.length; ++j) bytes[i * .75 + j] = chunk.charCodeAt(j);
        }
        return WebAssembly.instantiate(bytes, imports);
    }
    const response = await fetch(new URL(file, import.meta.url));
    if (!response.ok) throw new Error('game.wasm · HTTP ' + response.status);
    const bar = document.querySelector('#status progress');
    const size = Number(response.headers.get('Content-Length'));
    const streaming = response.headers.get('Content-Type')?.startsWith('application/wasm');
    let stream = response, total = 0;
    if (size && !response.headers.has('Content-Encoding') && response.body && window.TransformStream) {
        const tapped = response.body.pipeThrough(new TransformStream({
            transform(chunk, controller) {
                total += chunk.byteLength;
                bar.value = Math.min(1, total / size);
                controller.enqueue(chunk);
            }
        }));
        stream = new Response(tapped, {headers: response.headers});
    }
    return streaming && WebAssembly.instantiateStreaming
        ? WebAssembly.instantiateStreaming(stream, imports)
        : WebAssembly.instantiate(await stream.arrayBuffer(), imports);
}

function fullscreen(canvas) {
    const full = document.querySelector('#fullscreen');
    /** Some embedded and mobile browsers deny fullscreen even during a
     * user gesture. Keep the player usable at the full viewport size. */
    const root = document.documentElement;
    const theater = () => root.classList.contains('tenon-full');
    function fit(enabled) {
        root.classList.toggle('tenon-full',enabled);
        document.dispatchEvent(new Event('tenonviewchange'));
    }
    full.onclick = async () => {
        if (theater()) fit(false);
        else if (document.fullscreenElement) await document.exitFullscreen().catch(()=>{});
        else if (!document.fullscreenEnabled) fit(true);
        else try { await root.requestFullscreen(); } catch { fit(true); }
        canvas.focus({preventScroll: true});
    };
    window.addEventListener('keydown', e => {
        if (theater() && e.code==='Escape' && !document.getElementById('studio').open &&
            document.getElementById('display').hidden && document.getElementById('library').hidden) {
            e.preventDefault();
            e.stopImmediatePropagation();
            fit(false);
        }
    },true);
}
