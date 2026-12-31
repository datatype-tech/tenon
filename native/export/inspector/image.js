/** The visible PNG is the resolved frame. Auxiliary samples live on the
 * original film grid, reduced only for very large images. */
async function viewport(onPick, nameOf) {
    const data = $('layers'), frame = $('frame'), img = $('preview');
    const width = +data.dataset.w, height = +data.dataset.h;
    const buttons = Array.from($('channels').children);
    const canvas = $('buffer'), outline = $('outline'), pin = $('pin');
    const help = '点击画面选择实体';
    const readout = $('coords');
    function status() {
        const resolution = img.naturalWidth+' × '+img.naturalHeight;
        $('extent').textContent = width===img.naturalWidth && height===img.naturalHeight ?
            resolution : resolution+' · 采样 '+width+' × '+height;
        frame.style.setProperty('--ratio', img.naturalWidth / img.naturalHeight);
    }
    img.addEventListener('load',status);
    img.src = 'data:image/png;base64,'+$('beauty').textContent;
    frame.style.setProperty('--ratio', snapshot.width/snapshot.height);
    for (const b of buttons) b.disabled=true;
    for (const c of [canvas,outline]) { c.width=width; c.height=height; }
    const ctx=canvas.getContext('2d'), lines=outline.getContext('2d');
    const raw=atob(data.textContent);
    const compressed=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++) compressed[i]=raw.charCodeAt(i);
    const stream=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate'));
    const bytes=await new Response(stream).arrayBuffer();
    if(bytes.byteLength!==width*height*20) throw new Error('bad sample count');
    const view=new DataView(bytes), u=new Uint8Array(bytes);
    const id=i=>view.getUint32(i*20,true);
    const z=i=>view.getFloat32(i*20+4,true);
    const direction=(i,k)=>view.getInt16(i*20+16+2*k,true)/16;
    const image=ctx.createImageData(width,height);
    const rgba=image.data;
    function channel(k) {
        if (k<0 || k>=buttons.length) return;
        buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(j===k)));
        img.hidden=!!k; canvas.hidden=!k;
        if(!k) return;
        let p=0;
        for (let i=0;i<width*height;i++) {
            const offset=i*20;
            let r=0,g=0,b=0;
            if (k===1) r=g=b=z(i)>0 ? 255/(1+z(i)*.2) : 0;
            if (k===2 && z(i)>0) { r=u[offset+8]; g=u[offset+9]; b=u[offset+10]; }
            if (k===3) {
                r=255*Math.pow(u[offset+12]/255,1/2.2);
                g=255*Math.pow(u[offset+13]/255,1/2.2);
                b=255*Math.pow(u[offset+14]/255,1/2.2);
            }
            if (k===4) r=g=b=u[offset+11];
            if (k===5) {r=128+4*direction(i,0); g=128+4*direction(i,1); b=80;}
            if (k===6) {
                const code=Math.imul(id(i),2654435761);
                r=(code>>16)&255; g=(code>>8)&255; b=code&255;
            }
            rgba[p++]=r; rgba[p++]=g; rgba[p++]=b; rgba[p++]=255;
        }
        ctx.putImageData(image,0,0);
    }
    const mask=lines.createImageData(width,height);
    function select(key,point) {
        pin.hidden=!point;
        if(point) {
            pin.style.left=(point.x+.5)*100/snapshot.width+'%';
            pin.style.top=(point.y+.5)*100/snapshot.height+'%';
        }
        lines.clearRect(0,0,width,height);
        if (!key) return;
        mask.data.fill(0);
        const step=Math.max(1,Math.round(width/720));
        for (let i=0;i<width*height;i++) {
            if (id(i)!==key) continue;
            const x=i%width,y=Math.floor(i/width);
            if (x>=step && x<width-step && y>=step && y<height-step && id(i-step)===key &&
                id(i+step)===key && id(i-width*step)===key && id(i+width*step)===key) continue;
            mask.data.set([122,251,218,250],4*i);
        }
        lines.putImageData(mask,0,0);
    }
    function locate(e) {
        const rect=frame.getBoundingClientRect();
        const pixel=(t,w)=>Math.max(0,Math.min(w-1,Math.floor(t*w)));
        const x=pixel((e.clientX-rect.left)/rect.width,width);
        const y=pixel((e.clientY-rect.top)/rect.height,height);
        const i=y*width+x;
        return {i, objectId:id(i), depth:z(i),x:pixel((x+.5)/width,snapshot.width),
            y:pixel((y+.5)/height,snapshot.height)};
    }
    frame.addEventListener('pointermove',e=>{
        const p=locate(e);
        readout.textContent=`${p.x}, ${p.y}  ·  ${nameOf(p.objectId)}  ·  Z ${format(p.depth)}`;
    });
    frame.addEventListener('pointerleave',()=>readout.textContent=help);
    frame.addEventListener('click',e=>{
        const p=locate(e), i=p.i, n=20*i;
        p.normal=[8,9,10].map(j=>p.depth>0 ? 2*u[n+j]/255-1 : 0);
        p.roughness=u[n+11]/255;
        p.albedo=[12,13,14].map(j=>u[n+j]/255);
        p.motion=[direction(i,0),direction(i,1)];
        onPick(p);
    });
    buttons.forEach((b,k)=>{
        b.disabled=false;
        b.title=`${b.textContent}  [${k+1}]`;
        b.addEventListener('click',()=>channel(k));
    });
    document.addEventListener('keydown',e=>{
        if(!e.target.matches('input,select,textarea') && !e.ctrlKey && !e.metaKey && !e.altKey && /^[1-7]$/.test(e.key))
            channel(Number(e.key)-1);
    });
    readout.textContent=help;
    return select;
}
