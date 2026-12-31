import {tr} from './project-language.js'
/** Patch only the referenced string tokens. Large integer IDs, custom fields,
 * whitespace, ordering and other uses of the same string remain intact. */
function strings(text,visit){
    const doc=JSON.parse(text),stack=[],route=[]
    const tokens=/"(?:\\.|[^"\\])*"|[{}\[\]]|[^{}\[\],:\s"]+/g
    const chunks=[]
    function end(){
        route.pop()
        const last=stack.at(-1)
        if(last)last.key=last.keys?undefined:last.key+1
    }
    let cursor=0
    for(const match of text.matchAll(tokens)){
        const token=match[0],parent=stack.at(-1)
        if(token==='}'||token===']'){stack.pop();end();continue}
        if(parent&&parent.key===undefined){
            const key=JSON.parse(token)
            if(parent.keys.has(key))throw Error(tr('JSON 字段重复 · ','Duplicate JSON field · ')+key)
            parent.key=key
            parent.keys.add(key);continue
        }
        if(parent)route.push(parent.key)
        if(token==='{'||token==='['){
            if(stack.length>=256)throw Error(tr('JSON 嵌套过深','JSON nested too deeply'))
            stack.push(token==='{'?{keys:new Set()}:{key:0})
            continue
        }
        if(token[0]==='"'){
            const value=JSON.parse(token),next=visit(route,value,doc)
            if(next!=null&&next!==value){
                chunks.push(text.slice(cursor,match.index),JSON.stringify(next))
                cursor=match.index+token.length
            }
        }
        end()
    }
    return cursor?chunks.join('')+text.slice(cursor):text
}
const decode=new TextDecoder('utf-8',{fatal:true})
const encode=new TextEncoder()
export function glb(bytes,patch){
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
    const read=i=>view.getUint32(i,true)
    if(bytes.length<20||read(0)!==0x46546c67||read(4)!==2||read(8)!==bytes.length||
        read(16)!==0x4e4f534a||read(12)%4||read(12)>bytes.length-20)throw Error(tr('GLB 头无效','Invalid GLB header'))
    const end=20+read(12),original=decode.decode(bytes.subarray(20,end))
    const changed=patch(original)
    if(original===changed)return bytes
    const json=encode.encode(changed.trimEnd())
    const length=Math.ceil(json.length/4)*4
    const data=new Uint8Array(bytes.length+length-read(12)),header=new DataView(data.buffer)
    data.set(bytes.subarray(0,20))
    header.setUint32(8,data.length,true)
    header.setUint32(12,length,true)
    data.set(json,20);data.fill(32,20+json.length,20+length)
    data.set(bytes.subarray(end),20+length)
    return data
}
export function media(path,text,ref,move){
    if(/\.(gltf|glb)$/i.test(path))return strings(text,([group,i,key,...rest],uri)=>{
        if(!['buffers','images'].includes(group)||typeof i!=='number'||key!=='uri'||rest.length||uri.startsWith('data:'))return
        const value=decodeURIComponent(uri),next=ref(value)
        if(value!==next)return next.split('/').map(encodeURIComponent).join('/')
    })
    if(path==='assets/tenon.hud.json')return strings(text,(keys,name,doc)=>{
        if(!name)return
        const [key,index,field]=keys
        const font=keys.length===1&&['latin','han'].includes(key)
        const image=keys.length===3&&key==='widgets'&&typeof index==='number'&&
            doc.widgets[index]?.type==='image'&&field==='src'
        if(!font&&!image)return
        const next=ref(name,true)
        if(encode.encode(next).length>512)throw Error(tr('界面资源路径过长','UI asset path too long'))
        return next
    })
    if(path.endsWith('.terrain.json')){
        if(!move(path).endsWith('.terrain.json'))throw Error(tr('移动地形请保留 .terrain.json 后缀','Keep .terrain.json when moving terrain'))
        const result=strings(text,([group,i,key,...rest],name)=>{
            if(group!=='scatter'||typeof i!=='number'||key!=='src'||rest.length||!name)return
            const value=ref(name)
            if(encode.encode(value).length>1024)throw Error(tr('散布模型路径过长','Scatter model path too long'))
            return value
        })
        if(encode.encode(result).length>1048576)throw Error(tr('地形不得超过 1 MiB','Terrain must fit in 1 MiB'))
        return result
    }
    const boneExt=['.rig.json','.physics.json','.match.json'].find(ext=>path.endsWith(ext))
    if(boneExt){
        if(!move(path).endsWith(boneExt))throw Error(tr('移动骨骼资产请保留 ','Keep the ')+boneExt+tr(' 后缀',' extension'))
        const result=strings(text,(keys,name)=>{
            if(['model','transfer.model'].includes(keys.join('.'))&&name)return ref(name)
            if(boneExt==='.match.json'&&keys.length===3&&keys[0]==='libraries'&&
                typeof keys[1]==='number'&&keys[2]==='source')return ref(name)
        })
        if(encode.encode(result).length>1048576)throw Error(tr('控制文件不得超过 1 MiB','Control files must fit in 1 MiB'))
        return result
    }
    if(path.endsWith('.material.json')){
        if(!move(path).endsWith('.material.json'))throw Error(tr('移动材质请保留 .material.json 后缀','Keep .material.json when moving a material'))
        const result=strings(text,([key,...rest],name)=>{
            if(!rest.length&&(key==='parent'||key.endsWith('_map'))&&name)return ref(name)
        })
        if(encode.encode(result).length>65536)throw Error(tr('材质文件超过 64 KiB','Material exceeds 64 KiB'))
        return result
    }
    if(path.endsWith('.film.json'))return strings(text,([key,i,column,...rest],name)=>{
        if(['speech','music','effects','ambience'].includes(key)&&typeof i==='number'&&column===1&&!rest.length&&name)return ref(name,true)
    })
    if(path==='tenon.imports')return strings(text,([key,i,field,...rest],name)=>{
        if(key==='rules'&&typeof i==='number'&&['source','output'].includes(field)&&!rest.length)return move(name)
    })
    if(path==='tenon.stream')return text.replace(/^([ \t]*(?:world[ \t]+)?)(assets\/[^\n]*?)\s*$/gm,
        (all,space,name)=>all.replace(name,()=>move(name)))
    if(/(^|\/)tenon\.web\./.test(path))return text.replace(/\{\{TENON_ASSET:([^{}\r\n]+)\}\}/g,
        (_,name)=>'{{TENON_ASSET:'+move('assets/'+name).slice(7)+'}}')
    if(/\.tnw$/i.test(path)||path.endsWith('.json')&&text.includes('regions')){
        let doc
        try{doc=JSON.parse(text)}catch(e){if(!path.endsWith('.json'))throw e}
        if(doc?.version!==1||!Array.isArray(doc.regions)||!doc.regions.every(r=>r?.level?.endsWith?.('.tnm')))return text
        return strings(text,(keys,name)=>{
            if(!['tiles','regions'].includes(keys[0]))return
            if(['far','level'].includes(keys.at(-1))||keys.at(-2)==='files')return ref(name,true)
        })
    }
    return text
}
