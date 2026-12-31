/** These controls apply to the next world frame. The UI always uses the
 * output pixel size, even if only a fraction of camera rays are requested. */
export function video(canvas, gpu, query, limit, instance, english, workers) {
    const form = document.getElementById('display');
    const {aa, filter, rays, anisotropy} = form.elements;
    const gain = form.elements['filter-strength'];
    const strength = document.getElementById('strength');
    const info = document.getElementById('sampling');
    const pick = (zh, en) => english ? en : zh;
    const fields = [aa,filter,gain,rays,anisotropy];
    /** An editor run always starts with the current project's defaults.
     * Shared player URLs must not carry settings between unrelated projects. */
    const persist = !limit && query.get('editor') !== '1';
    let key;
    function update(width) {
        const auto = gpu.rays(width,limit,rays.value==='auto');
        const budget = rays.value === 'native' ? width : (+rays.value || auto);
        const samples = Math.min(width,budget);
        strength.textContent = gain.value + '%';
        gain.disabled = filter.value === 'off';
        const label = canvas.dataset.renderer === 'webgpu' ? 'WebGPU' : 'Wasm';
        info.textContent = label + ' · ' + samples + ' px';
        Object.assign(canvas.dataset,{rays:samples, aa:aa.value, filter:filter.value, strength:gain.value,
            anisotropy:anisotropy.value});
        return [samples,aa.selectedIndex,filter.selectedIndex,+gain.value,+anisotropy.value];
    }
    function init(width,game,options,effects) {
        key = 'tenon:video:' + location.pathname + ':' + game;
        let saved = {};
        if (persist) try { saved = JSON.parse(localStorage.getItem(key)) || {}; } catch {}
        const mode = aa.options[options[23]]?.value || (limit ? 'off' : effects===2 ? 'taa' : 'fxaa');
        const sampling = options[22] < 0 ? 'native' : options[22] ? String(options[22]) : 'auto';
        const defaults = [mode,filter.options[options[24]].value,String(options[25]),sampling,String(options[26])];
        const values = fields.map((el,i) => query.get(el.name) ?? saved[el.name] ?? defaults[i]);
        for (const n of [Number(sampling),Number(values[3])]) {
            if (Number.isInteger(n) && n >= 96 && n <= 3840 && ![...rays.options].some(o=>o.value===String(n)))
                rays.add(new Option(n + ' px', n));
        }
        for (let i=0;i<fields.length;i++) {
            const el=fields[i], value=String(values[i]);
            const ok = el===gain ? /^\d{1,3}$/.test(value) && +value<=100 :
                [...el.options].some(o=>o.value===value);
            if (!ok && query.has(el.name)) throw new Error('Invalid ' + el.name);
            el.value = ok ? value : defaults[i];
        }
        return update(width);
    }
    function refresh() {
        if (!key || canvas.dataset.state !== 'running' || workers?.defer(refresh)) return;
        if (!instance().tenon_video(...update(canvas.width))) throw new Error('Invalid video options');
    }
    function change() {
        refresh();
        if (!persist) return;
        const settings = Object.fromEntries(fields.map(el=>[el.name,el.value]));
        try { localStorage.setItem(key,JSON.stringify(settings)); } catch {}
        /** Explicit link overrides should reflect edits after a reload too. */
        if (location.protocol !== 'file:') {
            const url = new URL(location.href);
            for (const [k,v] of Object.entries(settings))
                if (url.searchParams.has(k)) url.searchParams.set(k,v);
            if (url.href!==location.href) history.replaceState(null,'',url);
        }
    }
    fields.forEach(el=>el.addEventListener('input',change));
    document.addEventListener('keydown',e=>{
        if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing || document.getElementById('studio').open) return;
        if (!['F4','F5'].includes(e.code)) return;
        e.preventDefault();
        if (e.repeat) return;
        const el = e.code==='F4'?aa:filter;
        el.selectedIndex = (el.selectedIndex+1)%el.options.length;
        change();
        const out = document.querySelector('#tenon-toast');
        out.textContent = (el===aa ? pick('抗锯齿','AA') : pick('滤镜','Filter')) + ' · ' + el.selectedOptions[0].text;
        out.hidden = false;
        const message = out.textContent;
        setTimeout(()=>{ if (out.textContent===message) out.hidden=true; },1400);
    });
    return {init,refresh};
}
