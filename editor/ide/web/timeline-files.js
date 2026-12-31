import {tr,act,createAsset,state as S,setting,within,dir,join,stem,base,file,on} from './core.js'
import {ask,chooser,menu} from './dialogs.js'
import {collections,members} from './timeline-collections.js'
import {commonFields,collectionPanel} from './timeline-set-panel.js'
import {savedAsset} from './surface-files.js'
import {authoredSurface,availableProperties,variantTargets,target as materialTarget} from './timeline-properties.js'
import {encode,tracks,grades,sections,buses,audioTracks} from './timeline-format.js'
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
    if(!path)throw Error(tr('请先在 assets 下创建关卡','Create a level in assets first'))
    const name=stem(path)
    const home=folder&&within(folder,'assets')?folder:dir(path)
    let value=join(home,name)+'.film.json'
    for(let i=2;file(value);i++)value=join(home,name+'-'+i)+'.film.json'
    const dest=await ask(tr('新建时间轴','New timeline'),value,tr('镜头与过场保存为 .film.json，预览关卡 ','Cameras and cinematics are saved as .film.json. Preview level · ')+base(path),tr('创建','Create'),
        [home.length+1,home.length+1+name.length])
    if(!dest)return
    if(!dest.startsWith('assets/')||!films(dest))throw Error(tr('请在 assets 下创建 .film.json 文件','Create a .film.json file under assets'))
    const c=path===S.scene?.path?S.scene.model.camera:null
    const g={version:1,duration:6,bars:true,fade:0}
    if(c)g.camera=[cameraKey(c,0,true)]
    await createAsset({path:dest,text:encode(g),folder:false})
    setting(affinity(dest),path)
    await act.refresh()
    await act.open(dest,'visual')
}
export const sounds=view=>[...S.files.values()].filter(f=>f.path.startsWith(dir(view.tab.path)+'/')&&
    /\.(?:wav|ogg)$/i.test(f.path)).map(f=>f.path.slice(dir(view.tab.path).length+1))
export const clips=view=>view.meta?.mesh?.clips?.map(c=>c.name)||[]
export function context(view,node=S.selected,kind){
    const grouped=kind==='properties'&&node?.startsWith('@')
    const first=grouped?members(collections(view.data.collections),node)[0]:node
    const names=view.nodes||[],entry=names.find(n=>n.name===first)||names.find(n=>n.values.type==='model')||
        names.find(n=>n.name!=='Game')
    const values=kind==='properties'?authoredSurface(view,entry,savedAsset):entry?.values
    return {node:grouped?node:entry?.name,values,clip:clips(view)[0],
        lens:view.override||view.meta?.camera,sound:sounds(view)[0]}
}
function list(title,entries,run){
    if(!entries.length)throw Error(tr('请等待关卡载入，或检查关卡是否具有这类实体','Wait for the level or check for a matching entity type'))
    chooser(title,q=>entries.filter(([id,label])=>(label+id).toLowerCase().includes(q.toLowerCase()))
        .map(([id,label])=>({label,detail:id,run:()=>run(id)})),tr('键入名称筛选','Type a name to filter'))
}
export function trackMenu(view,target){
    function create(kind,node,channel){
        const ctx=context(view,node,kind)
        if(audioTracks.includes(kind)&&!ctx.sound)throw Error(tr('请先在时间轴所在目录或其子目录导入 WAV 或 OGG 音频','Import WAV or OGG files beside the timeline or in a subfolder first'))
        if(kind==='clips'&&!ctx.clip)throw Error(tr('请在带有动画的场景中创建动作轨','Create the clip track in a scene with animation'))
        if(kind==='camera'&&!ctx.lens)throw Error(tr('请等待关卡载入后再添加机位','Wait for the level before adding a camera'))
        view.apply(g=>createLane(g,kind,view.time,ctx,channel))
        view.inspect(true)
    }
    function field(name){
        const sets=collections(view.data.collections)
        const choices=availableProperties(view.nodes,view.data.properties,view.data.variants,sets)
        const fields=commonFields(view,members(sets,name),choices)
        list(tr('选择属性','Choose property'),fields.map(([id,[label]])=>[id,label]),ch=>create('properties',name,ch))
    }
    function select(kind){
        if(kind==='mix'){
            const available=Object.entries(buses).filter(([key])=>!view.data.mix?.some(r=>r[0]===key))
            if(!available.length)throw Error(tr('所有混音总线已有自动化轨道','All mix buses have automation tracks'))
            return list(tr('选择混音总线','Choose mix bus'),available.map(([id,[label]])=>[id,label]),ch=>create(kind,null,ch))
        }
        if(kind==='look')return list(tr('选择调色通道','Choose grading channel'),Object.entries(grades).map(([id,[label]])=>[id,label]),
            ch=>create(kind,null,ch))
        if(kind==='variants'){
            const options=variantTargets(view.nodes||[],view.data)
            return list(tr('选择切换材质的物体','Choose mesh for material switching'),
                options.map(n=>[n.name,n.name+'  ·  '+n.values.type]),node=>create(kind,node))
        }
        if(!['properties','tracking','objects'].includes(kind))return create(kind)
        const entries=view.nodes||[]
        const sets=collections(view.data.collections)
        const choices=kind==='properties'?availableProperties(entries,view.data.properties,view.data.variants,sets):null
        const names=entries.filter(n=>n.name!=='Game'&&(!choices||choices(n).length||
            (materialTarget(n)&&choices(n,authoredSurface(view,n,savedAsset)).length)))
            .map(n=>[n.name,n.name+'  ·  '+n.values.type])
        if(choices)for(const [name,items] of sets){
            if(commonFields(view,items,choices).length)names.unshift([name,name+'  ·  '+tr('集合','Collection')+' × '+items.length])
        }
        list(tr('选择场景实体','Choose scene entity'),names,node=>choices?field(node):create(kind,node))
    }
    const items=Object.entries(tracks).map(([kind,[label,icon]])=>{
        const present=!sections.has(kind)&&view.data[kind]?.length
        return [icon,label+(present?kind==='clips'?tr(' · 拆分片段',' · Split clip'):tr(' · 添加关键帧',' · Add keyframe'):''),()=>select(kind)]
    })
    items.splice(Object.keys(tracks).indexOf('properties')+1,0,
        ['SwatchBook',tr('材质集合','Material collections'),()=>collectionPanel(view,field)])
    menu(target,items)
}
export function addKey(view,lane){
    const ctx=context(view,lane.who,lane.kind)
    if(lane.kind==='camera'&&!ctx.lens)throw Error(tr('请等待关卡载入后再添加机位','Wait for the level before adding a camera'))
    if(lane.kind==='clips')ctx.clip=null
    view.apply(g=>plus(g,view.find(g,lane.id),view.time,ctx))
    view.inspect(true)
}
