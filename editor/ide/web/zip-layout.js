import {tr} from './project-language.js'

/** Bounded ZIP directory reader shared by the project browser and frame review. */
const dec=new TextDecoder('utf-8',{fatal:true})
export const mb=1<<20
export const limit=128*mb,files=4096
const sum=new Uint32Array(256)
for(let i=0;i<256;i++){
    let n=i
    for(let j=0;j<8;j++)n=(n>>>1)^(n&1?0xedb88320:0)
    sum[i]=n
}
export function checksum(data){
    let crc=0xffffffff
    for(let i=0;i<data.length;i++)crc=sum[(crc^data[i])&255]^(crc>>>8)
    return (crc^0xffffffff)>>>0
}
export function directory(bytes){
    if(bytes.length>limit)throw Error(tr('ZIP 最大 128 MiB','ZIP limit 128 MiB'))
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
    const word=i=>view.getUint32(i,true),short=i=>view.getUint16(i,true)
    let end=bytes.length-22
    while(end>=0&&end>=bytes.length-65557&&word(end)!==0x06054b50)end--
    if(end<0||word(end)!==0x06054b50||end+22+short(end+20)!==bytes.length||word(end+4)!==0)
        throw Error(tr('需要完整的单卷 ZIP 文件','Use a complete single-volume ZIP'))
    let cursor=word(end+16),size=0
    const count=short(end+10)
    if(!count||count>files||count!==short(end+8))throw Error(tr('ZIP 需要 1 至 4096 项','ZIP needs 1–4096 entries'))
    const rows=new Map(),seen=new Set()
    for(let i=0;i<count;i++){
        if(cursor+46>end||word(cursor)!==0x02014b50||short(cursor+8)&1||![0,8].includes(short(cursor+10)))
            throw Error(tr('仅支持未加密的普通或 Deflate ZIP','Use stored or Deflate ZIP without encryption'))
        const crc=word(cursor+16),stored=word(cursor+20),length=word(cursor+24),n=short(cursor+28)
        const offset=word(cursor+42)
        if(length>32*mb||(size+=length)>limit||stored>limit)throw Error(tr('文件最大 32 MiB，解压后合计最大 128 MiB','32 MiB per file and 128 MiB total after extraction'))
        if(offset+30>end||word(offset)!==0x04034b50||offset+30+short(offset+26)+short(offset+28)+stored>word(end+16))
            throw Error(tr('ZIP 内容不完整','Incomplete ZIP'))
        const name=dec.decode(bytes.subarray(cursor+46,cursor+46+n))
        const path=name.replace(/\/$/,''),key=path.normalize().toLowerCase()
        if(seen.has(key)||!path||path.includes('\\')||path.split('/').some(s=>!s||s==='.'||s==='..'))
            throw Error(tr('无效或重复的文件路径 · ','Invalid or duplicate path · ')+name)
        seen.add(key)
        rows.set(name,{path,crc,length,stored,folder:name!==path,offset,method:short(cursor+10)})
        cursor+=46+n+short(cursor+30)+short(cursor+32)
    }
    if(cursor!==end)throw Error(tr('ZIP 目录长度不匹配','ZIP directory size mismatch'))
    return rows
}
