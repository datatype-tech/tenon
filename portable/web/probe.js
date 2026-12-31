/** Inspect the latest submitted scene. The same CPU BVH feeds Wasm and
 * WebGPU, so one ray suffices, even with the frame debugger paused. */
export function probe(canvas,engine,english,reveal) {
    const id = key => document.getElementById(key);
    const select = id('tenon-channel'), pick = id('tenon-pick'), out = id('tenon-hit');
    const mark = id('tenon-mark'), pending = id('tenon-pending');
    let active = false, latest, submitted;
    function aim(on) {
        active = on;
        pick.setAttribute('aria-pressed',String(on));
        canvas.classList.toggle('tenon-picking',on);
    }
    function apply() {
        if (!engine().tenon_channel(select.selectedIndex)) throw new Error('Invalid view');
        canvas.dataset.view = select.value;
        pending.hidden = submitted===select.value || id('freeze').getAttribute('aria-pressed')!=='true';
    }
    select.onchange = apply;
    pick.onclick = () => aim(!active);
    document.addEventListener('keydown',e=>{
        if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing || id('studio').open) return;
        if (e.code==='Escape' && active) {
            e.preventDefault();
            e.stopImmediatePropagation();
            aim(false);
        }
        if (e.code!=='F9' || select.disabled) return;
        e.preventDefault();
        if (e.repeat) return;
        reveal();
        select.selectedIndex = (select.selectedIndex+1)%select.options.length;
        apply();
    },true);
    canvas.addEventListener('pointerdown',e=>{
        if (!active || e.button!==0) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        aim(false);
        const rect = canvas.getBoundingClientRect();
        const x = Math.floor((e.clientX-rect.left)*canvas.width/rect.width);
        const y = Math.floor((e.clientY-rect.top)*canvas.height/rect.height);
        const ptr = engine().tenon_probe(x,y);
        if (!ptr) {
            latest = undefined;
            out.hidden = false;
            out.textContent = english?'Scene changed. Try after the next frame.':'场景已切换，请在下一帧重试。';
            return;
        }
        mark.style.left = (x+.5)*100/canvas.width+'%';
        mark.style.top = (y+.5)*100/canvas.height+'%';
        mark.hidden = false;
        const read = Array.from(new Float32Array(engine().memory.buffer,ptr,26));
        const [triangle,material,depth] = read;
        const point = {frame:+canvas.dataset.frames,tick:+canvas.dataset.ticks,view:submitted,x,y};
        const prefix = '#'+point.frame+' · '+x+', '+y+' · ';
        out.hidden = false;
        if (triangle<0) {
            latest = {...point,hit:false};
            out.textContent = prefix+(english?'No hit':'未命中');
            return;
        }
        latest = {...point,hit:true,triangle,material,depth,position:read.slice(3,6),
            normal:read.slice(6,9),albedo:read.slice(9,12),roughness:read[12],metallic:read[13],
            object:read[16],opacity:read[17],uv0:read.slice(18,20),uv1:read.slice(20,22),
            emission:read.slice(22,25),ao:read[25]};
        const triple = v => v.map(x=>x.toFixed(3)).join(' ');
        out.textContent = prefix+(english?'Tri ':'面 ')+triangle+(english?' · Mat ':' · 材质 ')+material+
            '\nZ '+depth.toFixed(4)+'   R '+read[12].toFixed(2)+'   M '+read[13].toFixed(2)+
            '\n'+(english?'Object ':'物体 ')+latest.object+'   AO '+latest.ao.toFixed(2)+
            '   α '+latest.opacity.toFixed(2)+'\nP '+triple(latest.position)+'\nN '+triple(latest.normal)+
            '\nRGB '+triple(latest.albedo)+'\n'+(english?'Emission ':'自发光 ')+triple(latest.emission)+
            '\nUV 0  '+triple(latest.uv0)+'\nUV 1  '+triple(latest.uv1);
    },true);
    return {
        init(view) {
            select.value = view ?? 'beauty';
            apply();
            select.disabled = false;
        },
        scene() {
            pick.disabled = false;
            mark.hidden = pending.hidden = true;
            submitted = select.value;
            canvas.dataset.retainedTriangles = engine().tenon_retained();
            return {view:submitted,triangles:engine().tenon_triangles(),nodes:engine().tenon_nodes(),
                retainedTriangles:+canvas.dataset.retainedTriangles,
                depth:engine().tenon_tree_depth(),leaf:engine().tenon_leaf_size()};
        },
        last() {return latest;},
        cancel() {aim(false); mark.hidden = true;},
        finish() {
            aim(false);
            select.disabled = pick.disabled = mark.hidden = pending.hidden = true;
        }
    };
}
