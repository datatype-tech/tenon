const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const unit=a=>a.map(x=>x/Math.hypot(...a));
const cross=(a,b)=>a.map((_,i)=>a[(i+1)%3]*b[(i+2)%3]-a[(i+2)%3]*b[(i+1)%3]);
const sub=(a,b)=>a.map((x,i)=>x-b[i]);

// Project a local translation through the parent's affine transform. The
// perspective denominator varies along an axis pointing towards the camera.
function projection(camera,box,parent,position) {
    const f=unit(sub(camera.target,camera.eye)),r=unit(cross(f,camera.up)),u=cross(r,f);
    const world=[0,4,8].map(i=>dot(parent.slice(i,i+3),position)+parent[i+3]);
    const p=sub(world,camera.eye),depth=dot(p,f);
    if(!Number.isFinite(depth) || depth<1e-6) return;
    const flat=camera.orthoHeight>0;
    const scale=box.height/(flat?camera.orthoHeight:2*depth*Math.tan(camera.fov*Math.PI/360));
    const x=dot(p,r)*scale, y=-dot(p,u)*scale;
    const axis=i=>{
        const v=[parent[i],parent[i+4],parent[i+8]];
        const k=flat?0:dot(v,f)/depth;
        const dx=scale*dot(v,r)-x*k,dy=-scale*dot(v,u)-y*k;
        const rate=Math.hypot(dx,dy);
        if(rate<.025*scale*Math.hypot(...v) || rate<1e-6) return;
        return {x:dx/rate,y:dy/rate,rate,k};
    };
    return {x:box.width/2+x,y:box.height/2+y,dirs:[0,1,2].map(axis)};
}

export function axes(doc,camera,preview) {
    const svg=(tag,attributes={})=>{
        const item=doc.createElementNS('http://www.w3.org/2000/svg',tag);
        for(const [k,v] of Object.entries(attributes)) item.setAttribute(k,v);
        return item;
    };
    const frame=doc.getElementById('frame'),label=doc.getElementById('coords');
    const overlay=svg('svg',{id:'axes'}),pivot=svg('g');
    const handles=['#ff796e','#75edac','#73baff'].map((color,i)=>{
        const g=svg('g',{class:'axis',tabindex:-1,'data-axis':'XYZ'[i],color});
        const title=svg('title');
        title.textContent='拖动 '+'XYZ'[i]+' 轴 · Shift 对齐 0.1 · Esc 取消';
        const line=svg('path',{d:'M0 0 H60',stroke:'currentColor','stroke-width':2.5});
        const hit=svg('path',{d:'M10 0 H69',stroke:'transparent','stroke-width':16});
        const head=svg('path',{d:'M51 -5 L64 0 51 5Z',fill:'currentColor'});
        const text=svg('text',{fill:'currentColor','text-anchor':'middle',y:4});
        text.textContent='XYZ'[i];
        g.append(title,hit,line,head,text);
        g.onpointerdown=e=>start(e,i);
        g.onclick=e=>e.stopPropagation();
        pivot.append(g);
        return {g,text};
    });
    pivot.append(svg('circle',{r:4,fill:'white',stroke:'#141518','stroke-width':1.5}));
    overlay.append(pivot);
    frame.append(overlay);
    let inputs,parent,drag,origin,enabled=true;
    function draw() {
        origin=enabled && inputs && projection(camera,frame.getBoundingClientRect(),parent,inputs.map(n=>n.valueAsNumber));
        pivot.style.display=origin?'':'none';
        if(!origin)return;
        pivot.setAttribute('transform','translate('+origin.x+' '+origin.y+')');
        handles.forEach(({g,text},i)=>{
            const dir=origin.dirs[i];
            g.style.display=dir?'':'none';
            if(!dir) return;
            const angle=Math.atan2(dir.y,dir.x)*180/Math.PI;
            g.setAttribute('transform','rotate('+angle+')');
            text.setAttribute('transform','translate(74 0) rotate('+(-angle)+')');
        });
    }
    function start(e,i) {
        if(drag || e.button!==0 || !origin?.dirs[i]) return;
        e.preventDefault();e.stopPropagation();
        const g=handles[i].g;
        g.focus({preventScroll:true});
        g.setPointerCapture(e.pointerId);
        drag={pointer:e.pointerId,x:e.clientX,y:e.clientY,i,g,dir:origin.dirs[i],base:inputs[i].valueAsNumber};
        g.classList.add('active');
    }
    function write(value) {
        const input=inputs[drag.i];
        input.value=value;
        input.dispatchEvent(new doc.defaultView.Event('input'));
    }
    overlay.onpointermove=e=>{
        if(!drag || e.pointerId!==drag.pointer) return;
        e.stopPropagation();
        const {dir,x,y,i,base}=drag;
        const travel=(e.clientX-x)*dir.x+(e.clientY-y)*dir.y;
        const denom=dir.rate-travel*dir.k;
        if(denom<dir.rate*.03) return;
        const value=base+travel/denom;
        write(e.shiftKey?Math.round(value*10)/10:+value.toFixed(5));
        label.textContent='XYZ'[i]+'  '+inputs[i].value+'   ·   Shift 吸附 0.1   ·   Esc 取消';
    };
    function finish(accept) {
        if(!drag) return;
        const {g,i,base}=drag;
        if(!accept) write(base);
        g.classList.remove('active');
        drag=undefined;
        // Keep capture until pointerup, even after Escape, so the eventual
        // click cannot fall through and select a different mesh.
        label.textContent='点击画面选择实体';
        if(accept && inputs[i].valueAsNumber!==base) preview();
    }
    overlay.onpointerup=e=>{if(e.pointerId===drag?.pointer) finish(true);};
    overlay.onlostpointercapture=overlay.onpointercancel=e=>{if(e.pointerId===drag?.pointer) finish(false);};
    function cancel(e) {
        if(e.key==='Escape' && drag) {e.preventDefault();e.stopImmediatePropagation();finish(false);}
    }
    doc.addEventListener('keydown',cancel,true);
    const observer=new doc.defaultView.ResizeObserver(draw);
    observer.observe(frame);
    function destroy() {
        observer.disconnect();overlay.remove();
        doc.removeEventListener('keydown',cancel,true);
        doc.defaultView.removeEventListener('pagehide',destroy);
    }
    doc.defaultView.addEventListener('pagehide',destroy,{once:true});
    draw();
    return {
        destroy,
        visible(value) {enabled=value;draw();},
        reset() {finish(false);inputs=null;draw();},
        bind(panel,matrix) {
            const list=Array.from(panel.querySelectorAll('input[name^="pos."]'));
            if(list.length!==3 || !matrix) return;
            inputs=list;parent=matrix;
            for(const input of inputs)input.addEventListener('input',draw);
            draw();
        }
    };
}
