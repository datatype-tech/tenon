import {tr,btn,span,base,blob,guard,el} from './core.js'
import {decode,storeGrid,clamp} from './land-grid.js'
import {palette} from './land-data.js'

/** Resolve file controls by their stack position within the captured document revision. */
function pixels(grid,kind){
    if(kind==='paint'||kind==='density')return grid[kind]
    const match=/^layer-([1-3])$/.exec(kind)
    const field=match&&grid.layers[Number(match[1])-1]
    if(!field)throw Error(tr('未找到对应的地表材质层','Surface layer missing'))
    return field
}

/** Export the ungraded vertex samples. R16 uses unsigned, little-endian, zero at 32768. */
export function rawBytes(data,kind){
    const g=decode(data)
    if(kind!=='heights')return pixels(g,kind)
    const bytes=new Uint8Array(g.y.length*2),view=new DataView(bytes.buffer)
    for(let i=0;i<g.y.length;i++){
        const n=(g.y[i]-data.base)*32768/data.relief+32768
        view.setUint16(2*i,clamp(Math.round(n),0,65535),true)
    }
    return bytes
}

/** An exact side length prevents accidental resampling and flipping on round trip. */
export function importBytes(d,kind,bytes){
    const g=decode(d),height=kind==='heights'
    if(bytes.length!==g.y.length*(height?2:1))throw Error(tr('原始数据尺寸不符，请先调整网格边长','Raw dimensions differ. Adjust the grid size first'))
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
    if(height)for(let i=0;i<g.y.length;i++)g.y[i]=d.base+(view.getUint16(2*i,true)-32768)*d.relief/32768
    else pixels(g,kind).set(bytes)
    if(kind==='paint'&&!d.surface)d.surface=structuredClone(palette)
    storeGrid(d,g)
}

/** PNG is an 8-bit convenience format. Raw R16 is the lossless height path. */
async function png(file,n,height){
    const header=new DataView(await file.slice(0,26).arrayBuffer())
    if(header.byteLength!==26||header.getUint32(0)!==0x89504e47||header.getUint32(4)!==0x0d0a1a0a||
        header.getUint32(12)!==0x49484452||header.getUint32(16)!==n||header.getUint32(20)!==n||
        header.getUint8(24)!==8)throw Error(tr('需要 ','Expected ')+n+' × '+n+tr(' 的 8 位 PNG，16 位高度请使用 R16',' 8-bit PNG. Use R16 for 16-bit height'))
    const image=await createImageBitmap(file,{colorSpaceConversion:'none'})
    const canvas=el('canvas')
    canvas.width=canvas.height=n
    const ctx=canvas.getContext('2d')
    try{ctx.drawImage(image,0,0,n,n)}finally{image.close()}
    const rgba=ctx.getImageData(0,0,n,n).data
    const bytes=new Uint8Array(n*n*(height?2:1))
    for(let i=0;i<n*n;i++){
        const red=rgba[i*4]
        if(height)bytes[2*i]=bytes[2*i+1]=red
        else bytes[i]=red
    }
    return bytes
}
function open(v,kind){
    const file=el('input'),data=v.data
    file.type='file'
    file.accept=kind==='heights'?'.r16,.raw,.png':'.r8,.raw,.png'
    file.onchange=guard(async()=>{
        const resource=file.files[0]
        if(!resource)return
        if(resource.size>2*1024*1024)throw Error(tr('导入图像不能超过 2 MiB','Import an image up to 2 MiB'))
        const bytes=/\.png$/i.test(resource.name)?await png(resource,data.cells+1,kind==='heights'):
            new Uint8Array(await resource.arrayBuffer())
        if(data!==v.data)throw Error(tr('地形已更新，请重新选择文件','Terrain changed. Select the file again'))
        v.change(d=>importBytes(d,kind,bytes))
    })
    file.click()
}

export function fileFields(v,box){
    const n=v.data.cells+1
    box.append(span(n+' × '+n+tr(' · 第一行对应 −Z · PNG 取红通道',' · Row one starts at −Z · PNG red channel'),'muted small'))
    const channels=[['heights',tr('高度','Height')],['density',tr('密度','Density')],['paint',tr('涂色','Paint')]]
    for(const [i,item] of (v.data.surface?.layers??[]).entries()){
        channels.push(['layer-'+(i+1),tr('材质 ','Material ')+(i+1)+' · '+item.name])
    }
    for(const [kind,title] of channels){
        const row=el('div','row')
        const suffix=kind==='heights'?'r16':'r8'
        const output=()=>blob(rawBytes(v.data,kind),base(v.tab.path).replace(/\.terrain\.json$/,'')+
            '.'+kind+'.'+suffix,'application/octet-stream')
        row.append(span(title+' · '+suffix.toUpperCase(),'fill truncate'),btn('Import',tr('导入','Import')+title,()=>open(v,kind)),
            btn('Download',tr('导出','Export')+title,output))
        box.append(row)
    }
    box.append(span(tr('导出笔刷底图，路径单独保留。R16 为小端无符号数。','Exports painted layers. Paths stay separate. R16 is unsigned little endian.'),'muted small'))
}
