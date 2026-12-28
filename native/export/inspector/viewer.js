const nodes=new Map(), objects=new Map(), children=new Map(), folded=new Set();
const tree=$('tree'), filter=$('filter'), details=$('details');
for(const entity of snapshot.entities) {
    nodes.set(entity.handle,entity);
    if(entity.objectId) objects.set(entity.objectId,entity);
    if(!children.has(entity.parent)) children.set(entity.parent,[]);
    children.get(entity.parent).push(entity);
}
let active, highlight, pixel;
const objectName=id=>objects.get(id)?.name || (id?'ID '+id:'背景');
const make=(type,label='')=>{
    const e=document.createElement(type);
    e.textContent=label;
    return e;
};
function fieldset(title,rows) {
    const section=make('section'), list=make('dl');
    section.append(make('h3',title),list);
    for(const [label,v] of rows) {
        const text=Array.isArray(v) ? v.map(format).join('  ') : typeof v==='number' ? format(v) : v;
        list.append(make('dt',label),make('dd',text));
    }
    details.append(section);
    return section;
}
function disclosure(parent,label,text) {
    const panel=make('details');
    panel.append(make('summary',label),make('pre',text));
    parent.append(panel);
}
function properties(entity,p) {
    details.replaceChildren();
    $('selection').textContent=entity ? 'ID '+entity.objectId : '—';
    if(entity) {
        const m=entity.world;
        const block=fieldset(entity.name,[
            ['类型',entity.kind],['句柄',entity.handle],['可见',entity.visible?'是':'否'],
            ['世界位置',[m[3],m[7],m[11]]]
        ]);
        const matrix=m=>[0,4,8].map(i=>m.slice(i,i+4).map(v=>format(v).padStart(6)).join(' ')).join('\n');
        disclosure(block,'变换矩阵','世界\n'+matrix(m)+'\n局部\n'+matrix(entity.local));
        if(entity.properties && Object.keys(entity.properties).length)
            disclosure(block,'自定义属性',JSON.stringify(entity.properties,null,2));
    }
    if(p) fieldset('像素 · '+p.x+', '+p.y,[
        ['对象',p.objectId||'背景'],['深度',p.depth],['法线',p.normal],['反照率',p.albedo],
        ['粗糙度',p.roughness],['运动 px',p.motion]
    ]);
    const material=snapshot.materialTable[entity?.material];
    if(material) fieldset('材质 #'+entity.material,[
        ['基色',material.color],['金属度',material.metallic],['粗糙度',material.roughness],
        ['吸收系数',material.absorption||[0,0,0]],['参考厚度',material.attenuationDistance||0],
        ['透射',material.transmission],['折射率',material.ior],['自发光',material.emission]
    ]);
    const c=snapshot.camera;
    fieldset('相机',[
        ['位置',c.eye],['目标',c.target],c.orthoHeight?['正交高度',c.orthoHeight]:['视角',format(c.fov)+'°'],
        ['焦平面',c.focus],['光圈半径',c.aperture]
    ]);
    fieldset('场景',[
        ['三角形',snapshot.triangles.toLocaleString()],['材质',snapshot.materials],['灯光',snapshot.lights],
        ['渲染网格',snapshot.width+' × '+snapshot.height]
    ]);
    details.scrollTop=0;
}
function icon(group) {
    const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg');
    svg.setAttribute('width','14'); svg.setAttribute('height','14'); svg.setAttribute('viewBox','0 0 16 16');
    const path=document.createElementNS(ns,'path');
    path.setAttribute('d',group?'M1.5 3.5h5l2 2h6v8h-13z':'M8 1 14 4.5V11.5L8 15 2 11.5V4.5L8 1M2 4.5 8 8l6-3.5M8 8v7');
    path.setAttribute('stroke','currentColor');path.setAttribute('fill','none');
    svg.append(path);
    return svg;
}
function refresh(scroll=false) {
    const query=filter.value.toLowerCase().trim();
    const fragment=document.createDocumentFragment();
    const match=e=>[e.name,e.kind,e.objectId].some(key=>String(key).toLowerCase().includes(query));
    const entries=query?snapshot.entities.filter(match):children.get(-1)||[];
    const stack=entries.map(e=>[e,0]).reverse();
    $('count').textContent=query?entries.length+' / '+nodes.size:nodes.size;
    let selected;
    while(stack.length) {
        const [e,indent]=stack.pop();
        const row=make('div');
        row.className='node'+(e.visible?'':' inactive');
        row.style.setProperty('--indent',Math.min(indent,6)*13+'px');
        const branch=children.get(e.handle);
        const closed=folded.has(e.handle), toggle=make('button',closed?'›':'⌄');
        toggle.disabled=!!query || !branch;
        toggle.setAttribute('aria-label',(closed?'展开 ':'折叠 ')+e.name);
        if(!toggle.disabled) toggle.setAttribute('aria-expanded',String(!closed));
        toggle.onclick=()=>{
            if(closed) folded.delete(e.handle); else folded.add(e.handle);
            refresh();
        };
        const name=make('button');
        name.title=e.name+' · '+e.kind+' #'+e.objectId;
        name.append(icon(e.kind==='group'),make('span',e.name));
        name.onclick=()=>choose(e,null,false);
        name.setAttribute('aria-pressed',String(e===active));
        if(e===active) { row.classList.add('active'); selected=row; }
        row.append(toggle,name);
        fragment.append(row);
        if(!query && branch && !closed)
            for(let i=branch.length-1;i>=0;i--) stack.push([branch[i],indent+1]);
    }
    if(!entries.length) fragment.append(make('p','没有匹配的实体'));
    tree.replaceChildren(fragment);
    if(selected && scroll) tree.scrollTop=Math.max(0,selected.offsetTop-tree.offsetTop-tree.clientHeight*.4);
}
function choose(e,p,scroll) {
    active=e;pixel=p;
    if(scroll) {
        filter.value='';
        for(let parent=e?.parent;parent>=0;parent=nodes.get(parent)?.parent) folded.delete(parent);
    }
    refresh(scroll);
    properties(e,p);
    highlight?.(e?.objectId||p?.objectId,p);
    document.dispatchEvent(new CustomEvent('tenon-select',{detail:e?.handle??-1}));
}
document.addEventListener('tenon-focus',event=>{
    const e=nodes.get(event.detail);
    if(e) choose(e,null,true);
});
function pick(p) { choose(objects.get(p.objectId),p,true); }
filter.addEventListener('input',()=>refresh());
document.addEventListener('keydown',e=>{
    if(e.key==='/' && !e.target.matches('input,select,textarea') && !e.metaKey && !e.ctrlKey) {e.preventDefault();filter.focus();}
    if(e.key==='Escape') {filter.value='';filter.blur();choose(null,null,true);}
});
$('save').onclick=()=>{
    const blob=new Blob([JSON.stringify(snapshot,null,2)],{type:'application/json'});
    const link=make('a');
    link.download='tenon-scene.json';
    link.href=URL.createObjectURL(blob);
    link.click(); setTimeout(()=>URL.revokeObjectURL(link.href),1000);
};
$('backend').textContent=snapshot.backend.toUpperCase()+'  ·  '+snapshot.triangles.toLocaleString()+' tris';
timeline();
pick(snapshot.pick);
try {
    highlight=await viewport(pick,objectName);
    highlight(active?.objectId||pixel?.objectId,pixel);
    document.body.dataset.state='ready';
} catch(error) {
    $('coords').textContent='无法解压像素数据，请使用支持 DecompressionStream 的浏览器';
    document.body.dataset.state='error';
    console.error(error);
}
