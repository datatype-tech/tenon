import {frameRegion,qualityMap,side} from './frame-quality.js'

/** Match exactly. A generated slot is between the previous draw and the indexed draw.
 * @param scale Zero selects matching phases. A positive integer means real reference frames per draw.
 */
export function frameMatch(item,reference,scale=0){
    if(!reference)return null
    if(!scale)return reference.samples.find(row=>row.index===item.index&&row.slot===item.slot&&row.slots===item.slots)??null
    const count=item.slots+1
    if(item.slot&&scale*item.slot%count)return null
    const index=item.slot?(item.index-1)*scale+scale*item.slot/count:item.index*scale
    return reference.samples.find(row=>row.index===index&&!row.slot)??null
}

/** Compute metrics in RGB byte units. Keep the previous signed residual per channel
 * so temporal error compares changes in the two sequences, excluding sampling gaps.
 */
export function residuals(pixels){
    const previous=new Int16Array(3*pixels)
    let sum,squared,changed,peak,delta,cursor
    return {
        begin(){sum=squared=changed=peak=delta=cursor=0},
        add(a,b){
            for(let i=0;i<a.length;i+=4){
                const r=a[i]-b[i],g=a[i+1]-b[i+1],bl=a[i+2]-b[i+2]
                const x=Math.abs(r),y=Math.abs(g),z=Math.abs(bl)
                sum+=x+y+z
                squared+=r*r+g*g+bl*bl
                peak=Math.max(peak,x,y,z)
                if(x||y||z)changed++
                delta+=Math.abs(r-previous[cursor])+Math.abs(g-previous[cursor+1])+Math.abs(bl-previous[cursor+2])
                previous[cursor++]=r
                previous[cursor++]=g
                previous[cursor++]=bl
            }
        },
        end(consecutive){
            if(cursor!==3*pixels)throw Error('Incomplete RGB frame')
            const mse=squared/cursor
            return {mae:sum/cursor,peak,changed:changed/pixels,mse,
                psnr:mse?10*Math.log10(65025/mse):null,temporal:consecutive?delta/cursor:null}
        }
    }
}

function adjacent(a,b){
    if(!a)return false
    if(b.index===a.index)return a.slot>0&&(b.slot?b.slot===a.slot+1:a.slot===a.slots)
    return b.index===a.index+1&&!a.slot&&b.slot<=1
}

export function summarize(rows){
    if(!rows.length)return null
    const mean=(items,key)=>items.reduce((sum,row)=>sum+row[key],0)/items.length
    const temporal=rows.filter(row=>row.temporal!==null)
    const mse=mean(rows,'mse')
    const worst=rows.reduce((best,row)=>row.mae>best.mae?row:best)
    const local=rows.reduce((a,b)=>b.worstBlock.mae>a.worstBlock.mae?b:a)
    return {pairs:rows.length,mae:mean(rows,'mae'),ssim:mean(rows,'ssim'),
        worstBlock:{...local.worstBlock,position:local.position},psnr:mse?10*Math.log10(65025/mse):null,
        changed:mean(rows,'changed'),peak:Math.max(...rows.map(row=>row.peak)),
        temporal:temporal.length?mean(temporal,'temporal'):null,transitions:temporal.length,worst:worst.position}
}

const identity=({index,slot,slots})=>({index,slot,slots})
const yieldToUI=()=>new Promise(resolve=>setTimeout(resolve,0))

/** Analyze in strips. Decodes never exceed the existing review dimensions, and the
 * scratch canvas is at most 64 lines high. Yield on long strips so close stays responsive.
 */
export async function compareFrames(take,reference,scale,signal,progress,region,showMap){
    const {width,height}=take
    if(reference.width!==width||reference.height!==height)throw Error('Unmatched sizes')
    const area=frameRegion(width,height,region)
    const quality=qualityMap(area)
    const canvas=document.createElement('canvas')
    canvas.width=area.w
    canvas.height=Math.min(64,area.h)
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    ctx.globalCompositeOperation='copy'
    const read=(image,y,h)=>{
        ctx.drawImage(image,area.x,y+area.y,area.w,h,0,0,area.w,h)
        return ctx.getImageData(0,0,area.w,h).data
    }
    const decode=async item=>{
        const image=new Image()
        image.src=item.url
        await image.decode()
        if(image.naturalWidth!==width||image.naturalHeight!==height)throw Error('Image dimensions changed')
        return image
    }
    const stats=residuals(area.w*area.h),rows=[],skipped=[]
    let last,deadline=performance.now()+13
    for(const [position,item] of take.samples.entries()){
        signal.throwIfAborted()
        const match=frameMatch(item,reference,scale)
        if(!match){skipped.push(identity(item));last=null;continue}
        progress(position+1,take.samples.length)
        const [a,b]=await Promise.all([decode(item),decode(match)])
        stats.begin()
        quality.begin()
        for(let y=0;y<area.h;y+=64){
            if(performance.now()>deadline){
                await yieldToUI()
                deadline=performance.now()+13
            }
            signal.throwIfAborted()
            const h=Math.min(64,area.h-y),left=read(a,y,h),right=read(b,y,h)
            stats.add(left,right)
            quality.add(left,right,y,position)
        }
        rows.push({position,current:identity(item),reference:identity(match),...stats.end(adjacent(last,item)),...quality.end()})
        last=item
    }
    signal.throwIfAborted()
    if(quality.peak())showMap?.(quality)
    return {version:1,width,height,region:area,
        similarity:{method:'SSIM',window:side,stride:side,weights:'uniform',channel:'Y709',covariance:'population',edge:'partial',k1:.01,k2:.03},
        alignment:scale?'dense-rendered':'same-phase',scale:scale||null,
        ...(take.digest&&reference.digest?{sha256:{current:take.digest,reference:reference.digest}}:{}),
        current:take.backend,reference:reference.backend,summary:summarize(rows),
        rendered:summarize(rows.filter(r=>!r.current.slot)),generated:summarize(rows.filter(r=>r.current.slot)),rows,skipped}
}
