import {tr} from './project-language.js'
import {mb,limit,files,checksum,directory} from './zip-layout.js'
export {checksum,directory}
/** A project ZIP is a set of in-memory files. Never extract paths on the host,
 * interpret HTML from an archive or use an imported template as a runtime. */
import {unzipSync,zipSync} from './vendor.js'

export const configs=['bid.mod','tenon.assets','tenon.imports','tenon.stream','tenon.workers','tenon.web']
export const kinds={script:'bid',scene:'tnm',prefab:'tnpf',json:'json gltf tnw tnfx',text:'txt md tml toml csv',motion:'tnam',nav:'tnav',
    code:'js mjs html css wgsl glsl vert frag comp',config:'mod',image:'jpg jpeg png webp gif avif bmp',texture:'hdr exr tga dds ktx2 tvt',
    model:'glb obj',video:'webm mp4',audio:'mp3 wav ogg flac m4a',font:'ttf otf woff woff2',data:'tgi tvg tnr bin tns'}
export const editable=new Set(['script','scene','prefab','json','motion','text','code','nav','config'])
const extensions=new Map(Object.entries(kinds).flatMap(([kind,list])=>list.split(' ').map(s=>[s,kind])))
const ext=path=>path.split('/').at(-1).split('.').at(-1).toLowerCase()
export const kindOf=path=>configs.includes(path)?'config':extensions.get(ext(path))
const mimes={jpg:'image/jpeg',jpeg:'image/jpeg',mp3:'audio/mpeg',m4a:'audio/mp4',ogg:'audio/ogg'}
const dec=new TextDecoder('utf-8',{fatal:true})
export function valid(path) {
    return typeof path==='string'&&path&&path.length<=1024&&path.split('/').every(p=>p&&!p.startsWith('.')&&
        !['build','node_modules','$sdk','__proto__','prototype','constructor'].includes(p.toLowerCase())&&
        !/[\\:\x00-\x1f\x7f<>"?*|]|[. ]$/.test(p)&&p.length<=255)
}
export const clean=path=>!path.split('/').some(s=>s.startsWith('.')||['build','node_modules','__MACOSX'].includes(s))
export function projectTree(){
    const found=new Map(),lookup=new Map()
    function add(path,kind,data){
        if(!valid(path))throw Error(tr('不支持的文件名 · ','Unsupported filename · ')+path)
        const key=path.normalize().toLowerCase()
        if(lookup.has(key)){
            if(kind==='dir'&&lookup.get(key)===path&&found.get(path)?.kind==='dir')return
            throw Error(tr('文件名冲突 · ','Filename conflict · ')+path)
        }
        lookup.set(key,path)
        if(found.size>=files)throw Error(tr('工程目录与文件合计超过 4096 项','More than 4096 folders and files'))
        const text=editable.has(kind)&&data.length<=4*mb
        let bom=false,eol='LF'
        if(text){
            const value=dec.decode(data)
            if(value.includes('\0'))throw Error(tr('文本包含空字符 · ','Null character in text · ')+path)
            bom=data[0]===239&&data[1]===187&&data[2]===191
            if(value.includes('\r\n'))eol='CRLF'
        }
        const suffix=ext(path)
        const mime=mimes[suffix]||(['audio','video','image','font'].includes(kind)?kind+'/'+suffix:'application/octet-stream')
        found.set(path,{path,kind,data:kind==='dir'?undefined:data,size:data.length,mime,bom,eol,editable:text,stamp:crypto.randomUUID()})
    }
    let total=0
    function push(path,kind,bytes){
        if(!kind)throw Error(tr('不支持此工程文件 · ','Unsupported project file · ')+path)
        if(bytes.length>32*mb||(total+=bytes.length)>limit)throw Error(tr('文件最大 32 MiB，合计最大 128 MiB','32 MiB per file and 128 MiB total'))
        const components=path.split('/')
        for(let i=1;i<components.length;i++)add(components.slice(0,i).join('/'),'dir',new Uint8Array())
        add(path,kind,bytes)
    }
    function finish(){
        for(const path of ['bid.mod','main.bid'])if(!found.get(path)?.editable)throw Error(tr('缺少可编辑的 ','Missing editable ')+path)
        if(!found.has('assets'))add('assets','dir',new Uint8Array())
        if(found.get('assets').kind!=='dir')throw Error(tr('assets 必须为文件夹','assets must be a folder'))
        return [...found.values()]
    }
    return {push,finish}
}
export function unpack(bytes) {
    const rows=directory(bytes)
    const candidates=[...rows.keys()].filter(p=>clean(p)&&(p==='bid.mod'||p.endsWith('/bid.mod')))
    const root=candidates.find(p=>rows.has(p.slice(0,-7)+'main.bid'))
    if(!root)throw Error(tr('未找到同时包含 bid.mod 和 main.bid 的工程','No project with both bid.mod and main.bid'))
    const prefix=root.slice(0,-7)
    if(!valid(root))throw Error(tr('无效工程根目录','Invalid project root'))
    const tree=projectTree()
    const keep=new Map()
    for(const [name,row] of rows){
        if(!clean(row.path)||row.folder&&row.path===prefix.slice(0,-1))continue
        if(!name.startsWith(prefix))throw Error(tr('请单独打包一个工程','Include just one project'))
        const path=row.path.slice(prefix.length),kind=row.folder?'dir':kindOf(path)
        if(!kind)throw Error(tr('不支持此工程文件 · ','Unsupported project file · ')+path)
        if(!valid(path))throw Error(tr('无效的工程路径 · ','Invalid project path · ')+path)
        keep.set(name,{...row,path,kind})
    }
    const data=unzipSync(bytes,{filter:f=>{
        const row=keep.get(f.name)
        if(row&&(f.size!==row.stored||f.originalSize!==row.length))throw Error(tr('无效的 ZIP 文件大小','Invalid ZIP size'))
        return !!row
    }})
    for(const [key,row] of keep){
        const bytes=data[key]
        if(!bytes||bytes.length!==row.length||checksum(bytes)!==row.crc)throw Error(tr('文件校验失败 · ','File verification failed · ')+key)
        tree.push(row.path,row.kind,bytes)
    }
    return tree.finish()
}
export function encode(entries) {
    const archive=Object.create(null)
    let bytes=0
    for(const f of entries){
        if(!valid(f.path))throw Error(tr('无效路径 · ','Invalid path · ')+f.path)
        if(f.kind==='dir')archive[f.path+'/']=new Uint8Array()
        else{bytes+=f.data.length;archive[f.path]=f.data}
    }
    if(bytes>limit||entries.length>files)throw Error(tr('请将工程缩减到 4096 项、128 MiB 内','Reduce the project to 4096 entries and 128 MiB'))
    return zipSync(archive,{level:0})
}
