import {act,api,state as S,setting,within,dir,join,stem,base,file,on} from './core.js'
import {ask,chooser,menu} from './dialogs.js'
import {encode,tracks,channels,grades,sections} from './timeline-format.js'
import {cameraKey,createLane,plus} from './timeline-keys.js'

const affinity=path=>'timeline:'+path
const films=path=>path.endsWith('.film.json')
export const scenes=()=>[...S.files.values()].filter(f=>f.kind==='scene'&&f.path.startsWith('assets/'))
export const isTimeline=(path,text)=>{
    if(!path.startsWith('assets/')||!path.endsWith('.json'))return false
    if(films(path))return true
    try{
        const g=JSON.parse(text)
        return g?.version===1&&typeof g.duration==='number'&&Object.keys(tracks).some(k=>Array.isArray(g[k]))
    }catch{return false}
}
export function bindScene(path){
    const match=file(setting(affinity(path)))
    if(match?.kind==='scene')return match.path
    const peer=path.replace(/(?:\.film)?\.json$/,'.tnm')
    if(file(peer)?.kind==='scene')return peer
    return file(S.scene?.path)?.kind==='scene'?S.scene.path:scenes()[0]?.path||''
}
export function saveBinding(view,path){
    view.path=path;setting(affinity(view.tab.path),path)
}
on('moved',({before,after})=>{
    const move=p=>within(p,before)?after+p.slice(before.length):p
    for(const {path} of S.files.values()){
        if(!path.endsWith('.json')||!path.startsWith('assets/'))continue
        const pinned=setting(affinity(path))
        if(!pinned&&!films(path))continue
        const scene=pinned||bindScene(path),to=move(path)
        if(to!==path)setting(affinity(path),null)
        if(scene&&(to!==path||scene!==move(scene)))setting(affinity(to),move(scene))
    }
})
export async function createFilm(folder='assets'){
    const path=bindScene('')
    if(!path)throw Error('请先在 assets 下创建关卡')
    const name=stem(path)
    const home=folder&&within(folder,'assets')?folder:dir(path)
    let value=join(home,name)+'.film.json'
    for(let i=2;file(value);i++)value=join(home,name+'-'+i)+'.film.json'
    const dest=await ask('新建时间轴',value,'镜头与过场保存为 .film.json，预览关卡 '+base(path),'创建',
        [home.length+1,home.length+1+name.length])
    if(!dest)return
    if(!dest.startsWith('assets/')||!films(dest))throw Error('请在 assets 下创建 .film.json 文件')
    const c=path===S.scene?.path?S.scene.model.camera:null
    const g={version:1,duration:6,bars:true,fade:0}
    if(c)g.camera=[cameraKey(c,0,true)]
    await api('create',{path:dest,text:encode(g),folder:false})
    setting(affinity(dest),path)
    await act.refresh()
    await act.open(dest,'visual')
}
export const sounds=view=>[...S.files.values()].filter(f=>f.path.startsWith(dir(view.tab.path)+'/')&&
    /\.(?:wav|ogg)$/i.test(f.path)).map(f=>f.path.slice(dir(view.tab.path).length+1))
export const clips=view=>view.meta?.mesh?.clips?.map(c=>c.name)||[]
export function context(view,node=S.selected){
    const names=view.nodes||[],entry=names.find(n=>n.name===node)||names.find(n=>n.values.type==='model')||
        names.find(n=>n.name!=='Game')
    return {node:entry?.name,values:entry?.values,clip:clips(view)[0],
        lens:view.override||view.meta?.camera,sound:sounds(view)[0]}
}
function list(title,entries,run){
    if(!entries.length)throw Error('请等待关卡载入，或检查关卡是否具有这类实体')
    chooser(title,q=>entries.filter(([id,label])=>(label+id).toLowerCase().includes(q.toLowerCase()))
        .map(([id,label])=>({label,detail:id,run:()=>run(id)})),'键入名称筛选')
}
export function trackMenu(view,target){
    function create(kind,node,channel){
        const ctx=context(view,node)
        if(kind==='speech'&&!ctx.sound)throw Error('请先在时间轴所在目录或其子目录导入 WAV 或 OGG 音频')
        if(kind==='clips'&&!ctx.clip)throw Error('请在带有动画的场景中创建动作轨')
        if(kind==='camera'&&!ctx.lens)throw Error('请等待关卡载入后再添加机位')
        view.apply(g=>createLane(g,kind,view.time,ctx,channel))
        view.inspect(true)
    }
    function select(kind){
        if(kind==='look')return list('选择调色通道',Object.entries(grades).map(([id,[label]])=>[id,label]),
            ch=>create(kind,null,ch))
        if(!['properties','tracking','objects'].includes(kind))return create(kind)
        const names=(view.nodes||[]).filter(n=>n.name!=='Game').map(n=>[n.name,n.name+'  ·  '+n.values.type])
        list('选择场景实体',names,node=>{
            if(kind!=='properties')return create(kind,node)
            list('选择属性',Object.entries(channels).map(([id,[label]])=>[id,label]),ch=>create(kind,node,ch))
        })
    }
    menu(target,Object.entries(tracks).map(([kind,[label,icon]])=>{
        const present=!sections.has(kind)&&view.data[kind]?.length
        return [icon,label+(present?kind==='clips'?' · 拆分片段':' · 添加关键帧':''),()=>select(kind)]
    }))
}
export function addKey(view,lane){
    const ctx=context(view,lane.who)
    if(lane.kind==='camera'&&!ctx.lens)throw Error('请等待关卡载入后再添加机位')
    if(lane.kind==='clips')ctx.clip=null
    view.apply(g=>plus(g,view.find(g,lane.id),view.time,ctx))
    view.inspect(true)
}
