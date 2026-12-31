'use strict';
const TenonTiles = (() => {
    const get = id => document.getElementById('tile-'+id);
    const panel = document.getElementById('tiles'), canvas = get('grid');
    const image = get('image'), mip = get('mip'), info = get('info'), note = get('note');
    const slots = ['反照率','金属度与粗糙度','自发光','法线','环境遮蔽'];
    const states = {r:'已驻留', w:'等待读取', l:'预算受限', f:'读取失败', x:'未请求'};
    const palette = {r:'#7ad7d3',w:'#ffc66d',l:'#ae99fc',f:'#ff765c',x:'#353c49'};
    let maps=[], layers=[], codes='', index=0, cell=0, box;
    const integer = (x, max) => Number.isInteger(x) && x>=0 && x<=max;
    function valid(m) {
        return integer(m?.id,1279) && integer(m.material,255) && integer(m.slot,4) &&
            integer(m.width,8192) && integer(m.height,8192) && m.width && m.height &&
            Math.max(m.width,m.height)>64 && typeof m.runs==='string' && m.runs.length<8192;
    }
    /** Validate dimensions, row counts and the entire run stream before drawing. */
    function decode({width:w,height:h,runs}) {
        const levels = [];
        let total=0;
        while (w>64 || h>64) {
            const cols=Math.ceil(w/64), rows=Math.ceil(h/64);
            levels.push({w,h,cols,rows,start:total,count:cols*rows});
            total+=cols*rows;
            w=Math.ceil(w/2);
            h=Math.ceil(h/2);
        }
        const token=/([1-9]\d{0,4})([rwlfx])/y;
        let data='';
        while (token.lastIndex<runs.length) {
            const match=token.exec(runs);
            if (!match || +match[1]+data.length>total) return false;
            data+=match[2].repeat(+match[1]);
        }
        if (data.length!==total) return false;
        layers=levels;
        codes=data;
        return true;
    }
    function field(list,name,value,mark) {
        const dt=document.createElement('dt'), dd=document.createElement('dd');
        if (mark) {
            const swatch=document.createElement('span');
            swatch.className='swatch '+mark;
            dt.append(swatch);
        }
        dt.append(name);
        dd.textContent=value;
        list.append(dt,dd);
    }
    function pick(x,y) {
        const {cols,rows,w,h,start}=layers[index];
        x=Math.max(0,Math.min(cols-1,x));
        y=Math.max(0,Math.min(rows-1,y));
        cell=y*cols+x;
        const status=codes[start+cell], list=get('cell');
        const pw=Math.min(64,w-64*x), ph=Math.min(64,h-64*y);
        let parent=index, u=x, v=y;
        while (parent<layers.length) {
            const p=layers[parent];
            if (codes[p.start+v*p.cols+u]==='r') break;
            ++parent; u>>=1; v>>=1;
        }
        list.replaceChildren();
        get('picked').textContent='瓦片 ('+x+', '+y+')';
        field(list,'状态',states[status],status);
        field(list,'像素范围',pw+' × '+ph);
        field(list,'起点 UV',[(64*x/w).toFixed(3),(64*y/h).toFixed(3)].join(' / '));
        field(list,'采样来源','L'+parent+(parent===layers.length?' · 常驻层':parent===index?' · 本块':' · 父层'));
        canvas.setAttribute('aria-label','瓦片 ('+x+', '+y+')，'+states[status]+'，方向键移动');
        paint();
    }
    function paint() {
        if (panel.hidden || info.hidden || !layers.length) return;
        const {cols,rows,start,count}=layers[index];
        const ratio=window.devicePixelRatio || 1, w=canvas.clientWidth, h=canvas.clientHeight;
        if (!w || !h) return;
        canvas.width=Math.round(w*ratio);
        canvas.height=Math.round(h*ratio);
        const ctx=canvas.getContext('2d');
        ctx.scale(ratio,ratio);
        const tile=Math.min((w-18)/cols,(h-18)/rows);
        const left=(w-cols*tile)/2, top=(h-rows*tile)/2;
        const gap=tile>10 ? 2 : tile>5 ? 1 : 0;
        box={left,top,tile};
        for (let i=0;i<count;i++) {
            const x=left+i%cols*tile, y=top+Math.floor(i/cols)*tile;
            ctx.fillStyle=palette[codes[start+i]];
            ctx.fillRect(x+gap/2,y+gap/2,tile-gap,tile-gap);
        }
        const x=left+cell%cols*tile, y=top+Math.floor(cell/cols)*tile;
        ctx.lineWidth=tile>6?2:1;
        ctx.strokeStyle='#fff';
        ctx.strokeRect(x,y,tile,tile);
    }
    function select() {
        index=mip.selectedIndex;
        const {cols,rows,start,count}=layers[index], data=codes.slice(start,start+count);
        get('grid-size').textContent=cols+' × '+rows+' 格 · 共 '+count+' 块';
        const list=get('states');
        list.replaceChildren();
        for (const [key,title] of Object.entries(states))
            field(list,title,data.split(key).length-1,key);
        if (cell<0 || cell>=count) cell=Math.max(0,data.search(/[rwlf]/));
        pick(cell%cols,Math.floor(cell/cols));
    }
    function load() {
        note.textContent=note.dataset.omitted || '';
        const item=maps[image.selectedIndex];
        const ready=item && decode(item);
        TenonTileUsers.show(ready?item:null,slots);
        if (!ready) {
            info.hidden=mip.hidden=true;
            if (item || !note.textContent) note.textContent='没有完整的瓦片分布记录。';
            return;
        }
        info.hidden=mip.hidden=false;
        mip.replaceChildren();
        for (const [i,l] of layers.entries())
            mip.add(new Option('L'+i+'  ·  '+l.w+' × '+l.h,i));
        mip.selectedIndex=Math.min(index,layers.length-1);
        select();
    }
    function show(row) {
        const record=row.tileCoverage;
        panel.hidden=!Array.isArray(record?.maps);
        if (panel.hidden) return;
        const old=image.value;
        maps=record.maps.slice(0,128).filter(valid);
        image.replaceChildren();
        get('frame').textContent='#'+row.frame;
        for (const m of maps)
            image.add(new Option('材质 '+m.material+' · '+slots[m.slot]+' · 图 '+m.id,m.id));
        const active=TenonTileUsers.find(maps);
        if (active) image.value=String(active.id);
        else if (maps.some(m=>String(m.id)===old)) image.value=old;
        else {
            cell=-1;
            const missing=maps.find(m=>/[wlf]/.test(m.runs));
            if (missing) image.value=String(missing.id);
        }
        image.hidden=!maps.length;
        get('jump').disabled=!maps.some(m=>/[wlf]/.test(m.runs));
        note.dataset.omitted=integer(record.omitted,1280) && record.omitted ?
            '本帧有 '+record.omitted+' 张贴图超出记录容量，汇总计数仍包含这些贴图。' : '';
        load();
    }
    get('jump').onclick=()=>{
        const first=image.selectedIndex;
        const after=info.hidden ? 0 : layers[index].start+cell+1;
        /** Walk the current level, then coarser levels, then other images. */
        for (let i=0;i<=maps.length;i++) {
            const k=(first+i)%maps.length;
            if (!decode(maps[k])) continue;
            const from=i ? 0 : after;
            const next=codes.slice(from).search(/[wlf]/);
            if (next<0) continue;
            TenonTileUsers.reset();
            image.selectedIndex=k;
            const at=from+next;
            index=layers.findIndex(l=>at<l.start+l.count);
            cell=at-layers[index].start;
            load();
            return;
        }
        load();
    };
    image.onchange=()=>{TenonTileUsers.reset();cell=-1;load();};
    mip.onchange=()=>{cell=-1;select();};
    canvas.onpointerdown=e=>{
        if (!box) return;
        const rect=canvas.getBoundingClientRect();
        pick(Math.floor((e.clientX-rect.left-box.left)/box.tile),Math.floor((e.clientY-rect.top-box.top)/box.tile));
    };
    canvas.onkeydown=e=>{
        if (!layers.length) return;
        const {cols}=layers[index];
        const keys={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowDown:[0,1],ArrowUp:[0,-1]};
        if (!Object.hasOwn(keys,e.key)) return;
        e.preventDefault();
        pick(cell%cols+keys[e.key][0],Math.floor(cell/cols)+keys[e.key][1]);
    };
    new ResizeObserver(paint).observe(canvas);
    return {show};
})();
