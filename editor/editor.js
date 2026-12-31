import {catalog} from './prefab.js';
import {attach} from './tools.js';

const $=id=>document.getElementById(id);
const viewer=$('viewer'), pending=new Map(), form=$('add-form');
const css=await fetch('/panel.css').then(response=>response.text());
let state, tools, last, busy=false, message='';
const invalid=()=>[...pending.values()].some(group=>Object.values(group).some(
    value=>(Array.isArray(value)?value:[value]).some(v=>typeof v!=='string' && !Number.isFinite(v))));
function sync() {
    if(!state)return;
    $('title').textContent=state.level;
    document.title=state.level+' · Tenon';
    $('dirty').hidden=!state.dirty && !pending.size;
    document.body.classList.toggle('busy',busy);
    for(const b of document.querySelectorAll('header button,footer button')) b.disabled=busy;
    $('prefabs').disabled=busy || !!pending.size;
    $('undo').disabled=busy || (!pending.size && !state.undo);
    $('redo').disabled=busy || !!pending.size || !state.redo;
    $('save').disabled=busy || $('dirty').hidden || invalid();
    $('apply').disabled=busy || !pending.size || invalid();
    $('download').disabled=busy || invalid();
    $('status').textContent=message || (pending.size ? (invalid()?'请补全数值':'待预览 · '+pending.size+' 个实体') :
        state.dirty?'草稿未保存':'已与磁盘同步');
    document.body.dataset.revision=state.revision;
}
function failed(error) {
    document.body.classList.add('failed');
    message=error.message;
    $('status').textContent=message;
}
function change(name,key,base,value) {
    const patch=pending.get(name)||{};
    if(JSON.stringify(value)===JSON.stringify(base)) delete patch[key];
    else patch[key]=value;
    if(Object.keys(patch).length) pending.set(name,patch);
    else pending.delete(name);
    document.body.classList.remove('failed');
    message='';
    sync();
}
function selected(name) {last=name;}
function mount() {
    return new Promise((resolve,reject)=>{
        viewer.onload=()=>{
            try {
                const doc=viewer.contentDocument;
                if(!doc.getElementById('snapshot')) throw new Error('无法加载预览，请刷新页面。');
                tools=attach(viewer,css,{selected,last,change,pending,act,add,key,preview});
                resolve();
            } catch(error) {reject(error);}
        };
        viewer.src='/preview?v='+state.revision;
    });
}
async function post(action,changes) {
    const result=await fetch('/action',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action,changes,revision:state.revision})});
    const data=await result.json();
    if(!result.ok) throw new Error(data.error||'操作失败');
    state=data;
}
async function perform(action,extra,name) {
    if(busy) return;
    if(action==='reload' && (pending.size||state.dirty) &&
        !confirm('放弃当前草稿和撤销历史，重新载入磁盘文件？'))return;
    busy=true;
    document.body.classList.remove('failed');
    message=action==='photo'?'正在路径追踪…':action==='save'?'正在检查并保存…':'正在更新预览…';
    sync();
    let refresh=false;
    try {
        if(action==='undo' && pending.size) {
            pending.clear();tools.focus(last);refresh=true;
        } else {
            const changes=[...pending].map(([entity,fields])=>({op:'set',entity,fields}));
            if(extra && action!=='publish') changes.push(extra);
            if(changes.length && action!=='reload') {
                if(invalid()) throw new Error('请补全数值');
                await post('apply',changes);
                pending.clear();refresh=true;
                if(name) last=name;
            }
            if(action==='download') {
                const a=document.createElement('a');
                a.href='/draft';a.download=state.level;a.click();
            } else if(action!=='apply' && !(action==='refresh' && refresh)) {
                await post(action,action==='publish'?[extra]:undefined);
                if(action==='reload') pending.clear();
                if(action!=='save' && action!=='publish') refresh=true;
            }
        }
        message=action==='publish'?'已写入预制体库':action==='photo'?'路径追踪预览 · 每像素 4 次采样':'';
    } catch(error) {failed(error);}
    finally {
        /** An apply may have succeeded before a save hit an external edit. */
        if(refresh) try {await mount();} catch(error) {failed(error);}
        busy=false;sync();
    }
}
function preview() {if(pending.size && !invalid()) perform('apply');}
function act(patch,name) {return perform('apply',patch,name);}
function key(e) {
    if($('library').open) return;
    if(!e.ctrlKey && !e.metaKey) return;
    const k=e.key.toLowerCase();
    if(k==='z' && e.target.tagName==='INPUT')return;
    const cmd=k==='s'?'save':k==='enter'?'apply':k==='z'?(e.shiftKey?'redo':'undo'):null;
    if(cmd) {e.preventDefault();if(!$(cmd).disabled) perform(cmd);}
}
function add(parent='Game') {
    if(!tools || busy)return;
    const list=form.elements.parent;
    list.replaceChildren();
    for(const e of tools.declarations)list.append(new Option(e.name,e.name,false,e.name===parent));
    const input=form.elements.entityName;
    const kind=form.elements.kind, material=form.elements.material;
    kind.querySelector('[value=camera]').disabled=tools.declarations.some(e=>e.properties?.type==='camera');
    if(kind.selectedOptions[0]?.disabled) kind.value='box';
    const update=()=>{
        const group=tools.declarations.find(e=>e.name===list.value);
        /** Insertions append inside this group. Only declarations preceding its closing brace can be referenced. */
        const descendants=new Set([group.handle]);
        for(const e of tools.declarations) if(descendants.has(e.parent)) descendants.add(e.handle);
        material.replaceChildren(new Option('独立材质',''));
        const bound=Math.max(...descendants);
        for(const e of tools.declarations)
            if(e.properties?.type==='material' && e.handle<=bound) material.append(new Option(e.name,e.name));
        $('surface').hidden=material.length<2 ||
            !['box','bevel','sphere','cylinder','ring','plane','torus'].includes(kind.value);
    };
    const rename=()=>{input.value=tools.unique(kind.value+'_');update();};
    list.onchange=update;
    form.elements.kind.onchange=rename;
    rename();
    $('creation').showModal();
    input.select();
}
form.onsubmit=e=>{
    e.preventDefault();
    const name=form.elements.entityName.value;
    $('creation').close();
    const material=$('surface').hidden?'':form.elements.material.value;
    act({op:'add',kind:form.elements.kind.value,entity:form.elements.parent.value,name,material},name);
};
$('cancel').onclick=()=>$('creation').close();
$('add').onclick=()=>add();
$('prefabs').onclick=()=>catalog({tools,last,perform,state}).catch(failed);
$('assets').onclick=()=>window.open('/assets','_blank','noopener');
for(const name of ['undo','redo','refresh','photo','save','apply','reload','download'])
    $(name).onclick=()=>perform(name);
document.addEventListener('keydown',key);
window.addEventListener('beforeunload',e=>{
    if(pending.size || state?.dirty) {e.preventDefault();e.returnValue='';}
});
try {
    state=await fetch('/state').then(r=>r.json());
    await mount();sync();
} catch(error){failed(error);}
