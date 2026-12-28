// Resolve imported glTF buffers and images without fetching URIs from the network.
import {ext,dir,join,source} from './core.js'
import {get,items} from './store.js'

export function resolve(parent,uri){
    if(!uri||/[:\\\u0000]/.test(uri)||uri.startsWith('/'))throw Error('无效的相对路径')
    const parts=parent?parent.split('/'):[]
    for(const part of uri.split('/')){
        if(!part||part==='.')continue
        if(part==='..'){
            if(!parts.length)throw Error('引用超出工程范围')
            parts.pop()
        }else parts.push(part)
    }
    return parts.join('/')
}
function model(entry){
    const data=entry.data
    if(ext(entry.path)==='gltf')return JSON.parse(source(entry.path)??new TextDecoder().decode(data))
    const header=new DataView(data.buffer,data.byteOffset,data.byteLength)
    const bytes=header.getUint32(12,true)
    if(header.getUint32(0,true)!==0x46546c67||header.getUint32(4,true)!==2||
        header.getUint32(16,true)!==0x4e4f534a||bytes>data.length-20)throw Error('GLB 头无效')
    return JSON.parse(new TextDecoder().decode(data.subarray(20,20+bytes)))
}
export function updateLinks(original){
    const edges=original.edges.filter(e=>!['gltf','glb'].includes(ext(e.from)))
    const issues=original.issues.filter(e=>!['gltf','glb'].includes(ext(e.file)))
    const problem=(file,error)=>issues.push({file,level:'error',line:1,detail:error})
    for(const f of items()){
        if(!['gltf','glb'].includes(ext(f.path))||f.kind==='dir')continue
        try{
            const json=model(f)
            for(const group of ['buffers','images'])for(const {uri} of json[group]||[]){
                if(!uri||uri.startsWith('data:'))continue
                const to=resolve(dir(f.path),decodeURIComponent(uri))
                const field=group==='buffers'?'buffer':'image'
                edges.push({from:f.path,to,field,entity:'',line:0})
                if(!get(to))problem(f.path,field+' · 未找到 '+to)
            }
        }catch(e){problem(f.path,e.message)}
    }
    return {...original,edges,issues}
}
