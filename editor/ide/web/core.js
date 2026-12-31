import {icon,hydrate} from './icons.js'
import {tr} from './project-language.js'
export {icon,hydrate,tr}
export const $=id=>document.getElementById(id)
export function el(tag,cls='',text) {
    const node=document.createElement(tag)
    if(cls)node.className=cls
    if(text!==undefined)node.textContent=text
    return node
}
export const span=(text,cls='')=>el('span',cls,text)
export function btn(name,title,fn,label='',cls='square',size=16) {
    const node=el('button',cls)
    node.type='button';node.title=title;node.setAttribute('aria-label',title.split(' · ')[0])
    if(name)node.append(icon(name,size))
    if(label)node.append(span(label,'truncate'))
    if(fn)node.onclick=guard(fn)
    return node
}
export function input(placeholder,value='',type='text') {
    const field=el('input')
    field.type=type;field.autocomplete='off';field.spellcheck=false
    field.value=value;field.placeholder=placeholder;field.setAttribute('aria-label',placeholder)
    return field
}
export const join=(a,b)=>a?a+'/'+b:b
export const dir=path=>path?.includes('/')?path.slice(0,path.lastIndexOf('/')):''
export const base=path=>path?.split('/').at(-1)||''
export const ext=path=>base(path).split('.').at(-1).toLowerCase()
export const stem=path=>base(path).replace(/\.[^.]+$/,'')
export const within=(path,root)=>path===root||path.startsWith(root+'/')
export const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n))
export const timeout=ms=>new Promise(r=>setTimeout(r,ms))
export function bytes(n) {
    let i=0;while(n>=1024&&i<3){i++;n/=1024}
    return n.toFixed(i&&n<10?1:0)+' '+['B','KiB','MiB','GiB'][i]
}
export const time=ms=>new Date(ms).toLocaleString(tr('zh-CN','en-GB'),{hour12:false})
export const phone=()=>matchMedia('(max-width:900px)').matches
export const demo=!!globalThis.document?.querySelector('meta[name=tenon-sample]')
export const state={files:new Map(),tabs:[],tab:null,project:null,sources:{},sdk:{},scene:null,
    settings:{font:14,tabSize:4,wrap:false,signatures:true,autosave:false,check:true,preview:demo?(phone()?640:960):1280,viewport:'auto',output:'auto',rays:'project',playAA:'project',snap:0.1},
    layout:{side:'files',dock:'assets',folder:'assets',tool:'pointer',view:'grid'},
    logs:[],issues:[],graph:null,job:null,playing:false,asset:null,selected:null,inspecting:'auto'}
export const act={}
const events=new EventTarget()
export function emit(key,value){events.dispatchEvent(new CustomEvent(key,{detail:value}))}
export function on(key,fn){events.addEventListener(key,e=>fn(e.detail))}
export function guard(fn){return (...args)=>Promise.resolve().then(()=>fn(...args)).catch(fail)}
export function debounce(fn,ms=200) {
    let id
    const run=(...args)=>{clearTimeout(id);id=setTimeout(()=>fn(...args),ms)}
    run.cancel=()=>clearTimeout(id)
    return run
}
let hide
export function toast(text,type='') {
    const tip=$('toast')
    clearTimeout(hide)
    tip.hidden=false;tip.className='row '+type
    tip.replaceChildren(icon(type==='error'?'CircleAlert':'Info'),span(text))
    hide=setTimeout(()=>tip.hidden=true,type==='error'?6500:3000)
}
export function log(text,level='info',source='Tenon') {
    if(!text)return
    state.logs.push({time:new Date().toLocaleTimeString(tr('zh-CN','en-GB'),{hour12:false}),text:String(text).slice(-32768),level,source})
    if(state.logs.length>800)state.logs.shift()
    emit('log')
}
export function fail(error) {
    if(error.name==='AbortError')return
    const text=error.message||String(error)
    log(text,'error');toast(text,'error')
}
export async function request(path,data,signal) {
    if(demo)return (await import('./sample.js')).serve(path,data,signal)
    const options={signal}
    if(data!==undefined) {
        const binary=data instanceof Blob
        Object.assign(options,{method:'POST',headers:{'Content-Type':binary?'application/octet-stream':'application/json'},
            body:binary?data:JSON.stringify(data)})
    }
    const result=await fetch(path,options)
    let reply
    try {reply=await result.json()}catch {throw Error(tr('编辑器服务响应异常 · ','Unexpected editor response · ')+result.status)}
    if(!result.ok)throw Object.assign(Error(reply.error||tr('请求失败 · ','Request failed · ')+result.status),{status:result.status})
    return reply
}
export const api=(route,data,signal)=>request('api/'+route,data,signal)
/** Empty starter projects have no asset directory until the first authored file. */
export async function createAsset(data){
    if(data.path.startsWith('assets/')&&!file('assets')){
        try{await api('create',{path:'assets',folder:true})}
        catch(error){
            await act.refresh()
            if(file('assets')?.kind!=='dir')throw error
        }
    }
    return api('create',data)
}
export const query=(route,path,extra={})=>route+'?'+new URLSearchParams({path,...extra})
export function url(route,path,extra={}) {
    if(demo)return act.sampleURL?.(route,path,extra)||''
    return query('api/'+route,path,{v:state.files.get(path)?.stamp||'',...extra})
}
export function download(href,name) {
    const a=el('a')
    a.href=href;a.download=name;document.body.append(a);a.click();a.remove()
}
export function blob(data,name,mime='text/plain;charset=utf-8') {
    const href=URL.createObjectURL(new Blob([data],{type:mime}))
    download(href,name);setTimeout(()=>URL.revokeObjectURL(href),60000)
}
export const key=type=>'tenon.ide.1.'+(state.project?.id||'')+'.'+type
export function setting(type,value) {
    try {
        if(value===undefined)return JSON.parse(localStorage.getItem(key(type)))
        localStorage.setItem(key(type),JSON.stringify(value))
    } catch {}
}
export const tabFor=path=>state.tabs.find(t=>t.path===path)
/** Cache one immutable CodeMirror document per tab, without retaining prior undo snapshots. */
const texts=new WeakMap()
export function textOf(t){
    if(!t?.cm)return t?.text
    const doc=t.cm.doc,cached=texts.get(t)
    if(doc===cached?.doc)return cached.value
    const value=doc.toString()
    texts.set(t,{doc,value})
    return value
}
export const dirty=t=>t?.editable&&(!!t.fields?.size||textOf(t)!==t.saved)
export const modified=()=>state.tabs.filter(dirty)
export const file=path=>state.files.get(path)||(path?.startsWith('$sdk/')?{path,kind:ext(path)==='bid'?'script':'text',editable:false}:undefined)
export const label=path=>path?.startsWith('$sdk/')?'Tenon SDK · '+path.slice(5):path
export const source=path=>textOf(tabFor(path))??state.sources[path]??state.sdk[path]
export function blank(name,title,detail='') {
    const node=el('div','blank stack')
    node.append(icon(name,26),span(title,'sub'))
    if(detail)node.append(span(detail,'small muted'))
    return node
}
export const glyph={script:'Braces',scene:'Box',dir:'Folder',prefab:'Boxes',audio:'AudioLines',image:'Image',texture:'Image',
    video:'Film',font:'Type',text:'FileText',data:'Database',code:'CodeXml',effect:'Sparkles',terrain:'Map',physics:'Boxes',match:'Activity',rig:'Route',motion:'Activity',timeline:'Film',
    controls:'Gamepad2',hud:'LayoutTemplate',material:'SwatchBook',abilities:'Zap',behavior:'ListTree',logic:'GitFork',
    lantern:'Route',graphics:'Aperture',nav:'Route',config:'FileCog',
    world:'Layers',json:'FileJson',model:'Cuboid',player:'Gamepad2'}
export const names={script:'Bid',scene:'TML',dir:tr('文件夹','Folder'),prefab:tr('预制体','Prefab'),audio:tr('音频','Audio'),image:tr('图像','Image'),texture:tr('纹理','Texture'),
    video:tr('视频','Video'),font:tr('字体','Font'),text:tr('文本','Text'),data:tr('数据','Data'),code:tr('源码','Code'),effect:tr('粒子系统',
        'Particle system'),terrain:tr('地形','Terrain'),physics:tr('物理资产','Physics asset'),match:tr('动作匹配','Motion matching'),rig:tr('骨骼控制',
        'Rig'),motion:tr('动画图','Animation graph'),timeline:tr('时间轴','Timeline'),controls:tr('操作设置','Controls'),hud:tr('游戏界面','Game UI'),
        lantern:tr('港灯路线','Beacon route'),material:tr('材质','Material'),abilities:tr('技能系统','Abilities'),behavior:tr('行为树','Behavior tree'),logic:tr('游戏逻辑','Game logic'),
        graphics:tr('画质设置','Graphics'),nav:tr('导航','Navigation'),config:tr('配置','Settings'),json:'JSON',
    world:tr('世界分区','World partition'),model:tr('3D 模型','3D model'),player:tr('试玩','Play')}
export const structuredKinds=['lantern','controls','hud','logic','behavior','abilities','graphics','material','match','rig','effect','physics','terrain','world']
export const typeOf=f=>f?.kind!=='dir'&&f?.path?.startsWith('assets/')&&f.path.endsWith('.tnfx')?'effect':
    f?.kind!=='dir'&&f?.path?.endsWith('.tnw')?'world':
    f?.kind!=='dir'&&f?.path?.startsWith('assets/')&&f.path.endsWith('.terrain.json')?'terrain':
    f?.kind!=='dir'&&f?.path?.startsWith('assets/')&&f.path.endsWith('.physics.json')?'physics':
    f?.kind!=='dir'&&f?.path?.startsWith('assets/')&&f.path.endsWith('.match.json')?'match':
    f?.kind!=='dir'&&f?.path?.startsWith('assets/')&&f.path.endsWith('.rig.json')?'rig':
    f?.kind!=='dir'&&f?.path?.startsWith('assets/')&&f.path.endsWith('.material.json')?'material':
    f?.kind!=='dir'&&f?.path==='assets/tenon.lantern.json'?'lantern':
    f?.kind!=='dir'&&f?.path==='assets/tenon.abilities.json'?'abilities':
    f?.kind!=='dir'&&f?.path==='assets/tenon.behavior.json'?'behavior':
    f?.kind!=='dir'&&f?.path==='assets/tenon.logic.json'?'logic':
    f?.kind!=='dir'&&f?.path==='assets/tenon.graphics.json'?'graphics':
    f?.kind!=='dir'&&f?.path==='assets/tenon.hud.json'?'hud':
    f?.kind!=='dir'&&f?.path==='assets/tenon.controls.json'?'controls':
    f?.kind!=='dir'&&f?.path?.endsWith('.film.json')?'timeline':ext(f?.path)==='gltf'?'model':f?.kind
export function fileIcon(f,size=16,open=false) {
    const kind=typeOf(f)
    const node=icon(kind==='dir'&&open?'FolderOpen':glyph[kind]||'File',size)
    node.classList.add('kind-'+kind)
    return node
}
