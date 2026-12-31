/** Keep referenced clips in their own assets. Every preview consumes a consistent set of drafts. */
import {tr,guard,state as S,act,api,query,file,source,el,btn,span,base,dir,createAsset} from './core.js'
import {resolve} from './rig-data.js'
import {connect,transferFields} from './match-transfer.js'
import {relative} from './structure.js'
import {field,choice} from './rig-input.js'
import {references,companion,encodeMatch} from './match-data.js'

export function libraryReader(tab){
    const cache=new Map()
    async function text(path){
        const ref=file(path)
        if(!ref)throw Error(tr('缺少关联动作库 · ','Missing linked library · ')+path)
        const draft=source(path)
        if(draft!==undefined)return draft
        const hit=cache.get(path)
        if(hit&&hit.stamp===ref.stamp)return hit.text
        const fetched=await api(query('document',path))
        cache.set(path,{stamp:ref.stamp,text:fetched.text})
        return source(path)??fetched.text
    }
    async function read(data,force=false){
        if(force)cache.clear()
        let count=data.clips.length
        const docs=[],models=[]
        for(const {path,transfer} of references(tab,data)){
            const other=companion(tab,data,path,await text(path))
            count+=other.clips.length
            if(count>128)throw Error(tr('合并后最多 128 个动作片段','Up to 128 clips after merging'))
            docs.push(other)
            if(transfer)models.push(resolve({path},other.model))
        }
        return {docs,models}
    }
    read.text=text
    return read
}

export function normalizeScope(v){
    const options=new Set(['*','',...(v.data.libraries||[]).map(x=>x.name)])
    if(!options.has(v.scope))v.scope='*'
    for(const step of v.history)if(!options.has(step.library))step.library='*'
}

function title(v,proposed){
    const used=new Set((v.data.libraries||[]).map(x=>x.name))
    const first=proposed&&proposed!=='*'&&new TextEncoder().encode(proposed).length<110?proposed:tr('动作库','Motion library')
    let next=first
    for(let i=2;used.has(next);i++)next=first+' '+i
    return next
}

/** Prepare the new file before changing the original. Undo keeps the independent resource. */
async function separate(v){
    const {tab,data,selected}=v
    let n=1,path
    do path=dir(tab.path)+'/Motion-'+(n++)+'.match.json'
    while(file(path))
    const library=structuredClone(data)
    delete library.libraries
    library.clips=[library.clips[selected]]
    const link={name:title(v,base(path).slice(0,-11)),source:base(path)}
    await createAsset({path,text:encodeMatch(library),folder:false})
    await act.refresh()
    if(data!==v.data||!v.current())throw Error(tr('已创建 ','Created ')+path+tr('，原动作库已更改，请重新关联','. Source library changed. Link it again.'))
    v.edit(next=>{
        next.clips.splice(selected,1)
        next.libraries??=[]
        next.libraries.push(link)
    },Math.max(selected-1,0))
}

export function libraryFields(v,box){
    const links=v.data.libraries||[]
    const options=[['*',tr('所有动作库','All libraries')],['',tr('当前文件',' in this file')],...links.map(r=>[r.name,r.name])]
    const scope=choice(box,tr('检索范围','Search scope'),options,v.scope,value=>{
        v.pause(false)
        v.scope=value
        v.preview.render()
    })
    scope.disabled=!links.length
    v.syncScope=()=>{scope.value=v.scope}
    const available=new Set([...S.files.keys()].filter(p=>p!==v.tab.path&&p.startsWith('assets/')&&p.endsWith('.match.json')))
    for(const [i,item] of links.entries()){
        let path
        try{path=references(v.tab,{libraries:[item]})[0].path}catch{path=null}
        available.delete(path)
        field(box,tr('库名 ','Library ')+(i+1),item.name,value=>v.edit(d=>{d.libraries[i].name=value}))
        const row=el('div','row rig-item')
        const open=btn('ExternalLink',tr('打开动作库 ','Open library ')+item.name,()=>act.open(path),item.source,'fill',14)
        open.disabled=!path||!file(path)
        row.append(open,
            btn('X',tr('解除关联 ','Unlink ')+item.name,()=>v.edit(d=>{
                d.libraries.splice(i,1)
                if(!d.libraries.length)delete d.libraries
            }),'','tiny',14))
        box.append(row)
        transferFields(v,box,i,path)
    }
    if(links.length<15&&v.tab.editable){
        if(available.size){
            const entries=[['',tr('选择已有文件','Choose existing file')],...[...available].sort()]
            const select=choice(box,tr('关联动作库','Linked libraries'),entries,'',guard(async path=>{
                if(!path)return
                const name=title(v,base(path).slice(0,-11))
                select.disabled=true
                try{await connect(v,path,{name,source:relative(v.tab.path,path)})}
                finally{select.disabled=false;select.value=''}
            }))
        }
        if(v.data.clips.length>1)box.append(btn('GitFork',tr('将当前片段拆分到独立动作库','Move this clip to a separate library'),()=>separate(v),
            tr('拆分当前片段','Split current clip'),'solid action',14))
    }
    box.append(span(tr('各库共用当前文件的采样和权重。检索范围仅用于预览。','Libraries share sample settings and weights from this file. Search scope only affects the preview.'),'small muted'))
}
