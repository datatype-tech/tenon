// A project ZIP is a set of in-memory files. Never extract paths on the host,
// interpret HTML from an archive or use an imported template as a runtime.
import {unzipSync,zipSync} from './vendor.js'

export const configs=['bid.mod','tenon.assets','tenon.imports','tenon.stream','tenon.workers','tenon.web']
export const kinds={script:'bid',scene:'tnm',prefab:'tnpf',json:'json gltf tnw',text:'txt md tml toml csv',motion:'tnam',nav:'tnav',
    code:'js mjs html css wgsl glsl vert frag comp',config:'mod',image:'jpg jpeg png webp gif avif bmp',texture:'hdr exr tga dds ktx2 tvt',
    model:'glb obj',video:'webm mp4',audio:'mp3 wav ogg flac m4a',font:'ttf otf woff woff2',data:'tgi tvg tnr bin tns'}
export const editable=new Set(['script','scene','prefab','json','motion','text','code','nav','config'])
const extensions=new Map(Object.entries(kinds).flatMap(([kind,list])=>list.split(' ').map(s=>[s,kind])))
const ext=path=>path.split('/').at(-1).split('.').at(-1).toLowerCase()
export const kindOf=path=>configs.includes(path)?'config':extensions.get(ext(path))
const mimes={jpg:'image/jpeg',jpeg:'image/jpeg',mp3:'audio/mpeg',m4a:'audio/mp4',ogg:'audio/ogg'}
const dec=new TextDecoder('utf-8',{fatal:true})
const mb=1<<20
const limit=128*mb,files=4096
const sum=new Uint32Array(256)
for(let i=0;i<256;i++){
    let n=i
    for(let j=0;j<8;j++)n=(n>>>1)^(n&1?0xedb88320:0)
    sum[i]=n
}
function checksum(data){
    let crc=0xffffffff
    for(const b of data)crc=sum[(crc^b)&255]^(crc>>>8)
    return (crc^0xffffffff)>>>0
}
export function valid(path) {
    return typeof path==='string'&&path&&path.length<=1024&&path.split('/').every(p=>p&&!p.startsWith('.')&&
        !['build','node_modules','$sdk','__proto__','prototype','constructor'].includes(p.toLowerCase())&&
        !/[\\:\x00-\x1f\x7f<>"?*|]|[. ]$/.test(p)&&p.length<=255)
}
function directory(bytes){
    if(bytes.length>limit)throw Error('ZIP 最大 128 MiB')
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
    const word=i=>view.getUint32(i,true),short=i=>view.getUint16(i,true)
    let end=bytes.length-22
    while(end>=0&&end>=bytes.length-65557&&word(end)!==0x06054b50)end--
    if(end<0||word(end)!==0x06054b50||end+22+short(end+20)!==bytes.length||word(end+4)!==0)
        throw Error('需要完整的单卷 ZIP 文件')
    let cursor=word(end+16),size=0
    const count=short(end+10)
    if(!count||count>files||count!==short(end+8))throw Error('ZIP 需要 1 至 4096 项')
    const rows=new Map(),seen=new Set()
    for(let i=0;i<count;i++){
        if(cursor+46>end||word(cursor)!==0x02014b50||short(cursor+8)&1||![0,8].includes(short(cursor+10)))
            throw Error('仅支持未加密的普通或 Deflate ZIP')
        const crc=word(cursor+16),stored=word(cursor+20),length=word(cursor+24),n=short(cursor+28)
        const offset=word(cursor+42)
        if(length>32*mb||(size+=length)>limit||stored>limit)throw Error('文件最大 32 MiB，解压后合计最大 128 MiB')
        if(offset+30>end||word(offset)!==0x04034b50||offset+30+short(offset+26)+short(offset+28)+stored>word(end+16))
            throw Error('ZIP 内容不完整')
        const name=dec.decode(bytes.subarray(cursor+46,cursor+46+n))
        const path=name.replace(/\/$/,''),key=path.normalize().toLowerCase()
        if(seen.has(key)||!path||path.includes('\\')||path.split('/').some(s=>!s||s==='.'||s==='..'))
            throw Error('无效或重复的文件路径 · '+name)
        seen.add(key)
        cursor+=46+n+short(cursor+30)+short(cursor+32)
        rows.set(name,{path,crc,length,stored,folder:name!==path})
    }
    if(cursor!==end)throw Error('ZIP 目录长度不匹配')
    return rows
}
export const clean=path=>!path.split('/').some(s=>s.startsWith('.')||['build','node_modules','__MACOSX'].includes(s))
export function projectTree(){
    const found=new Map(),lookup=new Map()
    function add(path,kind,data){
        if(!valid(path))throw Error('不支持的文件名 · '+path)
        const key=path.normalize().toLowerCase()
        if(lookup.has(key)){
            if(kind==='dir'&&lookup.get(key)===path&&found.get(path)?.kind==='dir')return
            throw Error('文件名冲突 · '+path)
        }
        lookup.set(key,path)
        if(found.size>=files)throw Error('工程目录与文件合计超过 4096 项')
        const text=editable.has(kind)&&data.length<=4*mb
        let bom=false,eol='LF'
        if(text){
            const value=dec.decode(data)
            if(value.includes('\0'))throw Error('文本包含空字符 · '+path)
            bom=data[0]===239&&data[1]===187&&data[2]===191
            if(value.includes('\r\n'))eol='CRLF'
        }
        const suffix=ext(path)
        const mime=mimes[suffix]||(['audio','video','image','font'].includes(kind)?kind+'/'+suffix:'application/octet-stream')
        found.set(path,{path,kind,data:kind==='dir'?undefined:data,size:data.length,mime,bom,eol,editable:text,stamp:crypto.randomUUID()})
    }
    let total=0
    function push(path,kind,bytes){
        if(!kind)throw Error('不支持此工程文件 · '+path)
        if(bytes.length>32*mb||(total+=bytes.length)>limit)throw Error('文件最大 32 MiB，合计最大 128 MiB')
        const components=path.split('/')
        for(let i=1;i<components.length;i++)add(components.slice(0,i).join('/'),'dir',new Uint8Array())
        add(path,kind,bytes)
    }
    function finish(){
        for(const path of ['bid.mod','main.bid'])if(!found.get(path)?.editable)throw Error('缺少可编辑的 '+path)
        if(!found.has('assets'))add('assets','dir',new Uint8Array())
        if(found.get('assets').kind!=='dir')throw Error('assets 必须为文件夹')
        return [...found.values()]
    }
    return {push,finish}
}
export function unpack(bytes) {
    const rows=directory(bytes)
    const candidates=[...rows.keys()].filter(p=>clean(p)&&(p==='bid.mod'||p.endsWith('/bid.mod')))
    const root=candidates.find(p=>rows.has(p.slice(0,-7)+'main.bid'))
    if(!root)throw Error('未找到同时包含 bid.mod 和 main.bid 的工程')
    const prefix=root.slice(0,-7)
    if(!valid(root))throw Error('无效工程根目录')
    const tree=projectTree()
    const keep=new Map()
    for(const [name,row] of rows){
        if(!clean(row.path)||row.folder&&row.path===prefix.slice(0,-1))continue
        if(!name.startsWith(prefix))throw Error('请单独打包一个工程')
        const path=row.path.slice(prefix.length),kind=row.folder?'dir':kindOf(path)
        if(!kind)throw Error('不支持此工程文件 · '+path)
        if(!valid(path))throw Error('无效的工程路径 · '+path)
        keep.set(name,{...row,path,kind})
    }
    const data=unzipSync(bytes,{filter:f=>{
        const row=keep.get(f.name)
        if(row&&(f.size!==row.stored||f.originalSize!==row.length))throw Error('无效的 ZIP 文件大小')
        return !!row
    }})
    for(const [key,row] of keep){
        const bytes=data[key]
        if(!bytes||bytes.length!==row.length||checksum(bytes)!==row.crc)throw Error('文件校验失败 · '+key)
        tree.push(row.path,row.kind,bytes)
    }
    return tree.finish()
}
export function encode(entries) {
    const archive=Object.create(null)
    let bytes=0
    for(const f of entries){
        if(!valid(f.path))throw Error('无效路径 · '+f.path)
        if(f.kind==='dir')archive[f.path+'/']=new Uint8Array()
        else{bytes+=f.data.length;archive[f.path]=f.data}
    }
    if(bytes>limit||entries.length>files)throw Error('请将工程缩减到 4096 项、128 MiB 内')
    return zipSync(archive,{level:0})
}
