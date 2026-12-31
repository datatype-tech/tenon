import {tr} from './project-language.js'
import {checksum,directory} from './zip-layout.js'
export const frameName=(i,slot=0)=>'frame_'+String(i).padStart(6,'0')+(slot?'.g'+slot:'')

const decoder=new TextDecoder('utf-8',{fatal:true})
const maxBytes=64*1024**2
const range=(value,min,max)=>Number.isInteger(value)&&value>=min&&value<=max

function check(condition){
    if(!condition)throw Error(tr('帧序列不完整或格式不符','Incomplete or invalid frame archive'))
}

/** Read only the uncompressed entries emitted by the editor or the qualification tool. */
function entries(bytes){
    const rows=directory(bytes),files=new Map()
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
    const u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true)
    const stop=u32(bytes.length-6)
    check(rows.size>=3&&rows.size<=33&&rows.has('review.json')&&!u16(bytes.length-2))
    let cursor=0
    for(const [name,row] of rows){
        const i=row.offset,n=u16(i+26),start=i+30+n+u16(i+28)
        check(i===cursor&&!row.method&&!row.folder&&row.stored===row.length&&row.length>0)
        check(name==='review.json'?row.length<=32768:/^frame_[0-9]{6}(\.g[1-5])?\.png$/.test(name))
        check(!(u16(i+6)&~2048)&&!u16(i+8)&&u32(i+14)===row.crc&&u32(i+18)===row.length&&u32(i+22)===row.length)
        check(n===name.length&&decoder.decode(bytes.subarray(i+30,i+30+n))===name)
        cursor=start+row.length
        const data=bytes.subarray(start,cursor)
        check(cursor<=stop&&checksum(data)===row.crc)
        files.set(name,data)
    }
    check(cursor===stop)
    return files
}

/** Version 2 stores only the exact native renders used to benchmark an instrumented run. */
function checkGrid(report){
    const {items,grid,orbit,backend,rendered,generated,images,stride,samplingHz,width,height}=report
    check(grid&&typeof grid==='object'&&Object.keys(grid).sort().join(',')==='channel,scale,source,spp')
    check(typeof grid.source==='string'&&/^[0-9a-f]{64}$/.test(grid.source))
    check(backend!=='dlss'&&images==='rendered'&&!generated&&stride===1)
    if(grid.channel==='game'){
        check(!orbit&&grid.spp===1&&grid.scale===report.demoStep&&samplingHz===60&&rendered===15*grid.scale+1)
    }else{
        check(typeof grid.channel==='string'&&/^dlss-(fg[2-6]|adaptive|combined|dynamic-fg|hud)$/.test(grid.channel))
        check(orbit===(grid.channel!=='dlss-hud')&&!('demoStep' in report))
        check(range(grid.spp,1,16)&&range(grid.scale,2,6)&&samplingHz===30*grid.scale&&(rendered-1)%grid.scale===0)
    }
    const draws=items.map(row=>row?.index)
    check(draws[0]===0&&draws.at(-1)===rendered-1)
    for(let i=0;i<draws.length;i++){
        check(range(draws[i],0,rendered-1)&&(!i||draws[i]>draws[i-1]))
        check(items[i].input===width+'x'+height)
    }
    return draws
}

/** A matched digest alone cannot guarantee the supplied indices describe the source. */
export function pairedGrid(current,base){
    if(!base?.grid)return true
    const {scale,source}=base.grid
    if(!current||current.digest!==source||current.orbit!==base.orbit||current.width!==base.width||
        current.height!==base.height||current.samples.length!==base.samples.length)return false
    if(base.grid.channel==='game'&&(current.demoStep!==scale||current.backend!=='dlss'||current.grid))return false
    return current.samples.every(({index,slot,slots},i)=>{
        const anchor=slot?(index-1)*scale+scale*slot/(slots+1):index*scale
        return base.samples[i].index===anchor
    })
}

/** Check the sampling plan, slot order, dimensions and totals before decoding any images. */
export function timeline(report){
    const {items,version,rendered,generated,images,width,height,stride,backend,orbit}=report
    const sparse=version===2
    check((version===1||sparse)&&sparse===('grid' in report))
    check(['cpu','compute','vulkan','dlss'].includes(backend)&&typeof orbit==='boolean')
    check(range(width,1,1920)&&range(height,1,1080))
    const game=report.grid?.channel==='game'
    if('demoStep' in report||game){
        check(!orbit&&range(report.demoStep,4,6))
        check(sparse?game:rendered===16&&report.samplingHz===60/report.demoStep)
    }else check(report.samplingHz===undefined||[30,60,90,120,150,180].includes(report.samplingHz))
    check(range(rendered,2,120)&&range(generated,0,(rendered-1)*5)&&range(stride,1,rendered-1))
    const interpolation=images==='rendered-and-generated',scale=sparse||interpolation?2:1
    check(interpolation||images==='rendered')
    check(Array.isArray(items)&&range(items.length,2,16*scale)&&width*height*items.length<=scale*8*1024**2)
    const inputs=Array(rendered).fill(null),times=Array(rendered).fill(null)
    const selected=sparse?checkGrid(report):[]
    if(!sparse){
        for(let i=0;i<rendered-1;i+=stride)selected.push(i)
        selected.push(rendered-1)
    }
    let position=0,inserts=0,frames=0
    for(const index of selected){
        const slots=items[position]?.source==='generated'?items[position].slots:0
        check(range(slots,0,5)&&(!slots||interpolation&&index>0))
        for(let slot=1;slot<=slots;slot++){
            const g=items[position++]
            check(g?.index===index&&g.source==='generated'&&g.slot===slot&&g.slots===slots)
            check(g.file===frameName(index,slot)+'.png'&&g.input===null&&g.ms===null)
        }
        const row=items[position++]
        check(row?.index===index&&row.source==='rendered'&&row.file===frameName(index)+'.png')
        check(!('slot' in row)&&!('slots' in row)&&(row.ms===null||Number.isFinite(row.ms)&&row.ms>=0&&row.ms<=240000))
        check(typeof row.input==='string'&&/^[1-9]\d{0,3}x[1-9]\d{0,3}$/.test(row.input))
        const [w,h]=row.input.split('x').map(Number)
        check(w<=8192&&h<=8192)
        inputs[index]=row.input;times[index]=row.ms
        inserts+=slots;frames++
    }
    check(position===items.length&&frames<=(game?32:16)&&width*height*frames<=(sparse?2:1)*8*1024**2)
    check(inserts<=generated&&(!interpolation||generated-inserts<=(rendered-frames)*5))
    const recorded=times.filter(Number.isFinite).sort((a,b)=>a-b)
    const mean=recorded.length?recorded.reduce((a,b)=>a+b,0)/recorded.length:null
    const p95=recorded[Math.ceil(recorded.length*.95)-1]??null
    const changes=inputs.filter(Boolean).filter((v,i,a)=>!i||a[i-1]!==v)
    return {inputs,review:{stride,interpolation},stats:{times,mean,p95,changes,frames:rendered,generated,recorded:recorded.length}}
}

/** Validate single-image PNGs before asking the browser decoder to allocate pixels. */
function png(data,width,height){
    check(data?.length>=57&&data.length<=width*height*5+65536)
    const view=new DataView(data.buffer,data.byteOffset,data.byteLength)
    const word=i=>view.getUint32(i)
    check(word(0)===0x89504e47&&word(4)===0x0d0a1a0a&&word(8)===13&&word(12)===0x49484452)
    check(word(16)===width&&word(20)===height&&data[24]===8&&[2,6].includes(data[25]))
    check(!data[26]&&!data[27]&&!data[28])
    let offset=8,pixels=0
    while(offset+12<=data.length){
        const size=word(offset),type=word(offset+4),end=offset+8+size
        check(end+4<=data.length&&checksum(data.subarray(offset+4,end))===word(end))
        if(offset!==8){
            if(type===0x49454e44){
                check(!size&&pixels>0&&end+4===data.length)
                return new Blob([data],{type:'image/png'})
            }
            check(type===0x49444154)
            pixels+=size
        }
        offset=end+4
    }
    check(false)
}

/** Release retained images when the sequence is closed.
 * @param bitmaps Keep decoded pixels for the launcher's canvas instead of allocating object URLs.
 */
export async function readFrames(file,signal,bitmaps=false){
    if(file.size>maxBytes)throw Error(tr('帧序列最大 64 MiB','Frame archive limit is 64 MiB'))
    const bytes=new Uint8Array(await file.arrayBuffer()),files=entries(bytes)
    const report=JSON.parse(decoder.decode(files.get('review.json')))
    const take=timeline(report),samples=[]
    const {width,height,backend,orbit,items,samplingHz}=report
    check(files.size===items.length+1)
    const hash=crypto.subtle?await crypto.subtle.digest('SHA-256',bytes):null
    const digest=hash?Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join(''):null
    if(report.grid&&!digest)throw Error(tr('请使用 HTTPS 或本机地址核对基准','Use HTTPS or localhost to verify a reference'))
    const dispose=()=>samples.forEach(item=>item.bitmap?item.bitmap.close():URL.revokeObjectURL(item.url))
    try{
        for(const {index,slot,slots,file:name} of items){
            signal?.throwIfAborted()
            const blob=png(files.get(name),width,height)
            const bitmap=await createImageBitmap(blob)
            if(!bitmaps)bitmap.close()
            const image=bitmaps?{bitmap}:{url:URL.createObjectURL(blob)}
            samples.push({index,slot:slot??0,slots:slots??0,...image})
            signal?.throwIfAborted()
        }
        return {...take,samples,width,height,backend,orbit,samplingHz,demoStep:report.demoStep,digest,grid:report.grid,dispose}
    }catch(error){
        dispose()
        throw error
    }
}
