import {splice} from './structure.js'
import {literals} from './link-sources.js'
import {media,glb} from './move-media.js'

const tail=path=>path.split('/').at(-1)
function script(view,path,text){
    const {paths,move,imports,warnings,basenames}=view
    const edits=[],modules=new Set()
    if(view.scripts||view.assets)for(const entry of imports(path,text)){
        modules.add(entry.valueFrom)
        const next=move(entry.path)
        if(next===entry.path)continue
        if(path===entry.path)throw Error('模块导入了自身，请先修复循环引用')
        const module=next.slice(0,-4).replaceAll('/','.')
        const before=JSON.stringify(entry.name)
        if(!text.startsWith(before,entry.valueFrom))throw Error('无法定位模块导入')
        edits.push([entry.valueFrom,entry.valueFrom+before.length,JSON.stringify(module)])
    }
    if(view.assets)literals(text,(name,line,at,size,value)=>{
        if(modules.has(at))return
        const src='assets/'+name
        if(!paths.has(src)){
            if(basenames.has(name))warnings.add(path+' · 第 '+line+' 行只写了 '+name+'，请核对实际目录')
            return
        }
        const next=move(src)
        if(src===next)return
        edits.push([at,at+size,JSON.stringify(value.slice(0,-name.length)+next.slice(7))])
    })
    // Bid offsets use JS code units. Avoid splitting large strings into per-character arrays.
    let cursor=0
    const chunks=[]
    for(const [a,b,v] of edits.sort(([a],[b])=>a-b)){
        if(a<cursor)throw Error('模块与资源路径位置冲突')
        chunks.push(text.slice(cursor,a),v)
        cursor=b
    }
    view.sites+=edits.length
    return chunks.join('')+text.slice(cursor)
}
function scene(view,path,text,ref){
    const after=view.move(path)
    const {identifier,edges}=view.outline(path,text)
    const edits=[]
    const original=tail(path).slice(0,-4),name=tail(after).slice(0,-4)
    const chars=Array.from(text)
    if(original!==name){
        if(!/^[a-zA-Z_]\w{0,95}$/.test(name))throw Error('无效的关卡名称')
        if(!(identifier>=0)||chars.slice(identifier,identifier+original.length).join('')!==original)
            throw Error('关卡名与文件名不一致，请先修正关卡名')
        edits.push([identifier,identifier+original.length,name])
    }
    for(const edge of edges){
        if(!edge.span)continue
        const next=ref(edge.value)
        if(next!==edge.value)edits.push([...edge.span,JSON.stringify(next)])
    }
    return edits.length?splice(chars,edits):text
}
function relative(view,from,value,inside){
    if(!value||value.startsWith('/')||/[:\\\x00-\x1f]/.test(value))throw Error('无效的相对路径 · '+value)
    const old=from.split('/').slice(0,-1)
    for(const part of value.split('/')){
        if(part==='..'){
            if(old.length<2||inside)throw Error('资源路径超出允许的目录 · '+value)
            old.pop()
        }else if(part&&part!=='.')old.push(part)
    }
    const file=old.join('/'),next=view.move(file)
    const start=view.move(from).split('/').slice(0,-1),end=next.split('/')
    if(next===file&&start.join('/')===from.split('/').slice(0,-1).join('/'))return value
    let i=0
    while(i<start.length&&i<end.length&&start[i]===end[i])i++
    if(!i||inside&&i!==start.length)throw Error('移动后资源必须保留在引用文件的目录内 · '+value)
    const changed='../'.repeat(start.length-i)+end.slice(i).join('/')
    if(changed!==value)view.sites++
    return changed
}
export function content(view,item){
    const path=item.path
    if(item.kind==='dir')return
    const read=()=>view.text(item)
    if(item.kind==='script'){
        if(!view.mainPackage(path))return
        const text=read()
        const next=script(view,path,text)
        if(text!==next)return {text:next,label:'Bid'}
        return
    }
    if(!view.assets&&!view.sources)return
    const ref=(name,within=false)=>relative(view,path,name,within)
    if(item.kind==='prefab'){
        const text=read(),base='assets/'+JSON.parse(text).origin
        if(view.move(base)!==base||view.outline(path,text).edges.some(e=>view.move(e.to)!==e.to))
            throw Error('预制体引用需要更新版本，请在本机 SDK 移动')
        return
    }
    if(/\.glb$/i.test(path)){
        const data=glb(item.data,text=>media(path,text,ref,view.move))
        if(data!==item.data)return {data,label:'GLB'}
        return
    }
    if(item.kind!=='scene'&&!/\.(gltf|tnw|json)$/i.test(path)&&!/(^|\/)tenon\.(stream|imports|web\.)/.test(path))return
    const text=read()
    const next=item.kind==='scene'?scene(view,path,text,ref):media(path,text,ref,view.move)
    if(next!==text)return {text:next,label:item.kind==='scene'?'TML':'资源'}
}
