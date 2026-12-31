import {checkedJSON} from './json-data.js'
import {tr,act,state as S,createAsset,setting,file,on,within,stem,dir,join,textOf,toast} from './core.js'
import {ask,confirm} from './dialogs.js'
import {normalizeGraph} from './motion-rules.js'
import {replace} from './editor.js'
import {readMesh} from './clips.js'

export const title=edge=>{
    const test=edge.test==='always'?tr('自动','Auto'):edge.test==='event'?edge.input:edge.input+' '+edge.test+' '+edge.value
    return edge.exit>0?test+' · '+ +(edge.exit*100).toFixed(1)+'%':test
}
export const encode=graph=>JSON.stringify(graph,null,2)+'\n'
export const readMotion=text=>normalizeGraph(checkedJSON(text,tr('动画图','Animation graph')))
export const stateIndex=(g,label)=>g.states.findIndex(s=>s.name===label)
export const models=()=>[...S.files.values()].filter(f=>act.model(f)).sort((a,b)=>a.path.localeCompare(b.path))
export const preference=path=>'animator:'+path
export function boundModel(path) {
    const saved=setting(preference(path))
    if(saved==='')return ''
    if(saved&&act.model(file(saved)))return saved
    const model=models().find(f=>dir(f.path)===dir(path)&&stem(f.path)===stem(path))
    return model?.path||''
}
on('moved',({before,after})=>{
    const move=p=>within(p,before)?after+p.slice(before.length):p
    for(const {kind,path} of S.files.values()){
        if(kind!=='motion')continue
        const graph=move(path),model=boundModel(path)
        if(graph===path&&move(model)===model)continue
        if(graph!==path)setting(preference(path),null)
        setting(preference(graph),move(model))
    }
})
export function bindingProblems(t,graph,text){
    const model=t.motionModel
    if(!model||model.stamp!==file(model.path)?.stamp)return []
    const tokens=[...text.matchAll(/"clip"\s*:\s*("(?:\\.|[^"\\])*")/g)]
    const layers=graph.layers||[]
    const order=layers.length?Object.keys(JSON.parse(text)):['states']
    const entries=order.flatMap(key=>key==='states'?graph.states:key==='layers'?layers.flatMap(l=>l.graph.states):[])
    const problems=entries.flatMap((s,i)=>{
        if(model.clips.has(s.clip))return []
        const m=tokens[i],pos=m?m.index+m[0].indexOf(m[1]):0
        const line=text.slice(0,pos)
        return [{source:tr('动画图','Animation graph'),severity:'warning',path:t.path,line:line.split('\n').length,
            column:line.length-line.lastIndexOf('\n'),message:s.name+' · '+model.path+tr(' 缺少片段 ',' missing clip ')+s.clip}]
    })
    const roots=[...text.matchAll(/"root"\s*:\s*"(?:\\.|[^"\\])*"/g)]
    if(model.bones?.length)layers.forEach((l,i)=>{
        if(model.bones.filter(b=>b===l.root).length===1)return
        const before=text.slice(0,roots[i]?.index||0)
        problems.push({source:tr('动画图','Animation graph'),severity:'warning',path:t.path,line:before.split('\n').length,
            column:before.length-before.lastIndexOf('\n'),message:l.name+tr(' · 找不到唯一的骨骼 ',' · Missing or ambiguous bone ')+l.root})
    })
    return problems
}
export async function createMotion(t,folder='assets'){
    const entry=file(t?.path)
    const clips=entry?(t.mesh||await readMesh(entry)).clips:[]
    if(entry&&!clips.length)throw Error(tr('所选模型没有动画片段','No animation clips in this model'))
    const clip=t?.shot?.clip||clips[0]?.name||'Idle'
    const idea=entry?join(dir(t.path),stem(t.path)):join(folder,'Movement')
    const path=await ask(tr('创建动画图','Create animation graph'),idea+'.tnam',tr('相对工程路径，目录需已存在','Use a project-relative path in an existing folder'),tr('创建','Create'),
        [idea.lastIndexOf('/')+1,idea.length])
    if(!path)return
    if(!path.endsWith('.tnam'))throw Error(tr('文件名需要以 .tnam 结尾','Use the .tnam extension'))
    const graph={version:1,entry:'Start',states:[{name:'Start',clip,x:44,y:110}],transitions:[]}
    await createAsset({path,text:encode(graph),folder:false})
    if(entry)setting(preference(path),entry.path)
    await act.refresh()
    await act.open(path,'visual')
}
export function mutate(view,action){
    const graph=structuredClone(view.graph)
    const selection=action(graph.layers?.[view.tab.motionLayer]?.graph||graph)
    commit(view,graph,selection)
}
export function mutateStack(view,graph,index){
    commit(view,graph,null,index)
    view.fit()
}
function commit(view,graph,selection,index){
    const {tab,source}=view
    if(tab!==S.tab||source!==textOf(tab))throw Error(tr('源码已更新，请稍后重试','Source changed. Try again.'))
    const text=encode(normalizeGraph(graph))
    if(new TextEncoder().encode(text).length>1048576)throw Error(tr('动画图超过 1 MiB，未应用','Animation graph exceeds 1 MiB. No changes applied.'))
    if(index!==undefined){tab.motionLayer=index;delete tab.motionPick}
    if(selection)tab.motionPick=selection
    if(text!==encode(view.graph))replace(tab,text,'animation')
    view.refresh()
}
export function addState(view,copy=false){
    const i=view.tab.motionPick.index
    mutate(view,g=>{
        const old=copy?g.states[i]:null
        let number=g.states.length+1
        while(stateIndex(g,'State'+number)>=0)number++
        const name='State'+number
        const clip=view.mesh?.clips[0]?.name||g.states[0].clip
        const startX=Math.min(...g.states.map(s=>s.x)),startY=Math.min(...g.states.map(s=>s.y))
        const reserve=g.transitions.some(t=>t.from==='*')
        const seed=old?{...old,name}:{name,clip}
        /** Fill a grid cell beside existing states before adding a new row. */
        for(let i=reserve?1:0;i<512;i++){
            seed.x=startX+(i%3)*272;seed.y=startY+Math.floor(i/3)*182
            if(!g.states.some(s=>Math.abs(s.x-seed.x)<214&&Math.abs(s.y-seed.y)<166))break
        }
        g.states.push(seed)
        return {kind:'state',index:g.states.length-1}
    })
    view.fit()
}
export function connect(view,to){
    const from=view.link
    if(from===to)return toast(tr('请选择不同的目标状态','Choose a different target state'))
    view.link=null
    mutate(view,g=>{
        g.transitions.push({from,to,exit:1,fade:.15})
        return {kind:'edge',index:g.transitions.length-1}
    })
    view.inspect(true)
}
export async function remove(view){
    const {data}=view
    const {kind,index}=view.tab.motionPick
    if(kind==='state'){
        const s=data.states[index]
        if(data.states.length<2)throw Error(tr('至少保留一个状态','Keep at least one state'))
        const keep=data.transitions.filter(e=>e.from!==s.name&&e.to!==s.name)
        const n=data.transitions.length-keep.length
        if(!await confirm(tr('删除状态','Delete state'),s.name+tr(' 和 ',' and ')+n+tr(' 条关联过渡将从动画图中移除。',' linked transitions will be removed from the graph.'),tr('删除','Delete')))return
        mutate(view,g=>{
            g.states.splice(index,1);g.transitions=keep
            if(g.entry===s.name)g.entry=g.states[0].name
            return {kind:'state',index:stateIndex(g,g.entry)}
        })
    }else mutate(view,g=>{
        g.transitions.splice(index,1)
        return {kind:'state',index:stateIndex(g,g.entry)}
    })
}
