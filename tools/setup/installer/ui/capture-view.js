import {$,size} from './text.js'
import {captureReview} from './companions.js'
import {tr} from './device-report.js'
import {readFrames,pairedGrid} from './frame-reader.js'

const view=$('takeView'),canvas=$('takeCanvas'),layer=$('takeLayer'),index=$('takeIndex'),split=$('takeSplit')
let controller,native,device,reference,rows=[]

export function clearFrames(){
    controller?.abort()
    controller=null
    native?.dispose()
    device?.dispose()
    reference?.dispose()
    native=device=reference=null
    rows=[]
    view.hidden=true
    captureReview(null)
    canvas.width=480
    canvas.height=270
    $('takeNative').onclick=$('takeDevice').onclick=$('takeBase').onclick=null
}

async function receive(report,pass,signal){
    const response=await fetch('api/frame-file',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({id:report.id,pass}),signal})
    if(!response.ok||response.headers.get('Content-Type')!=='application/zip')throw Error('frame-file')
    const blob=await response.blob()
    if(blob.size!==report[pass].bytes)throw Error('size')
    const take=await readFrames(blob,signal,true)
    const {width,height}=report.settings
    const valid=pass==='reference'?take.grid?.channel==='game'&&pairedGrid(device,take):!take.grid&&take.stats.frames===16
    if(take.width!==(width||height*16/9)||take.height!==height||take.samples.length!==report[pass].images||
        take.stats.generated!==report[pass].generated||!valid||signal.aborted){
        take.dispose()
        throw Error('metadata')
    }
    return {...take,blob}
}

function download(button,report,take,label,pass){
    button.hidden=!take
    if(!take)return
    button.textContent=label+' ZIP · '+size(take.blob.size)
    button.onclick=()=>{
        const link=document.createElement('a')
        link.href=URL.createObjectURL(take.blob)
        link.download='Tenon-'+report.settings.game+'-'+report.id+'-'+pass+'-frames.zip'
        link.click()
        setTimeout(()=>URL.revokeObjectURL(link.href),30000)
    }
}

/** Draw both inputs at their original size, without stretching or substituting missing frames. */
function compare(ctx,a,b){
    const {width:w,height:h}=canvas
    ctx.drawImage(a,0,0)
    if(layer.value==='wipe'){
        const x=Math.round(w*Number(split.value)/100)
        if(x<w)ctx.drawImage(b,x,0,w-x,h,x,0,w-x,h)
        if(x>0&&x<w){ctx.fillStyle='#fb9a73';ctx.fillRect(x,0,2,h)}
        return tr('左侧原生，右侧重建','Native on the left, reconstructed on the right')
    }
    const first=ctx.getImageData(0,0,w,h).data
    ctx.drawImage(b,0,0)
    const image=ctx.getImageData(0,0,w,h),out=image.data
    let sum=0
    for(let i=0;i<out.length;i+=4){
        for(let k=i;k<i+3;k++){
            const d=Math.abs(first[k]-out[k])
            sum+=d
            out[k]=d*4
        }
        out[i+3]=255
    }
    ctx.putImageData(image,0,0)
    return tr('RGB 平均绝对差 ','RGB mean absolute error ')+(sum/(w*h*3)).toFixed(2)+' / 255'
}

function draw(){
    const pos=Number(index.value),row=rows[pos]
    if(!row)return
    const sample=row.sample,ctx=canvas.getContext('2d',{willReadFrequently:true})
    const kind=sample.slot?tr('插帧 ','Generated ')+sample.slot+'/'+sample.slots:tr('实渲帧','Rendered')
    const step=native.demoStep||6
    const timed=sample.slot&&reference
    const tick=timed?step+reference.samples[device.samples.indexOf(sample)].index:null
    const info=tr('示例步 ','Simulation step ')+(timed?tick:(sample.index+1)*step)
    const source=layer.value==='native'?native:device
    const size=source.inputs[sample.index]
    const message=row.base?compare(ctx,row.base.bitmap,sample.bitmap):
        tr('画面尺寸 ','Output ')+canvas.width+' × '+canvas.height+(sample.slot?'':tr(' · 输入 ',' · Input ')+size)
    if(!row.base)ctx.drawImage(sample.bitmap,0,0)
    $('takeLeft').disabled=pos===0
    $('takeRight').disabled=pos===rows.length-1
    $('takeLabel').textContent=(pos+1)+' / '+rows.length+' · '+kind
    $('takeNote').textContent=(sample.slot&&!timed?tr('插在此步之前 · ','Before '):'')+info+' · '+message
    canvas.setAttribute('aria-label',$('takeNote').textContent+' · '+kind)
}

/** Only a digest-checked replay can supply a rendered match for a generated sample. */
function select(reset){
    const current=reset?null:rows[Number(index.value)]?.sample
    const joint=layer.value==='wipe'||layer.value==='diff'
    const take=layer.value==='native'?native:device
    const base=new Map(native.samples.map(s=>[s.index,s]))
    rows=take.samples.map((sample,i)=>({sample,base:joint?reference?.samples[i]||(!sample.slot&&base.get(sample.index)):null}))
        .filter(row=>!joint||row.base)
    $('takeCurtain').hidden=layer.value!=='wipe'
    index.max=rows.length-1
    let next=current?rows.findIndex(r=>r.sample===current):-1
    if(next<0&&current)next=rows.findIndex(r=>r.sample.index===current.index&&!r.sample.slot)
    index.value=next<0?rows.length-1:next
    draw()
}

export async function loadFrames(report){
    clearFrames()
    controller=new AbortController()
    const {signal}=controller
    const first=await receive(report,'native',signal)
    if(signal.aborted){first.dispose();return}
    native=first
    if(report.device){
        try{
            const next=await receive(report,'device',signal)
            if(signal.aborted){next.dispose();return}
            device=next
        }catch(error){
            if(signal.aborted)return
            $('takeState').textContent=tr('重建序列无效，已保留原生画面。','Invalid reconstruction. The native capture is available.')
        }
    }
    if(device&&report.reference){
        try{
            const take=await receive(report,'reference',signal)
            if(signal.aborted){take.dispose();return}
            reference=take
        }catch{
            if(signal.aborted)return
            $('takeState').textContent=tr('补拍基准无效，已保留前两组。','Invalid reference. Both original recordings are available.')
        }
    }
    const normal=tr('原生','Native'),enhanced=tr('重建','Reconstructed')
    layer.replaceChildren(new Option(normal,'native'))
    if(device){
        layer.add(new Option(enhanced,'device'))
        layer.add(new Option(tr('同帧划分','Split view'),'wipe'))
        layer.add(new Option(tr('绝对差 ×4','Difference ×4'),'diff'))
        layer.value='wipe'
    }
    layer.disabled=!device
    layer.setAttribute('aria-label',tr('查看方式','View'))
    split.labels[0].textContent=tr('分界','Split')
    split.value=50
    index.setAttribute('aria-label',tr('选择帧','Frame'))
    $('takeLeft').setAttribute('aria-label',tr('上一帧','Previous'))
    $('takeRight').setAttribute('aria-label',tr('下一帧','Next'))
    canvas.width=first.width
    canvas.height=first.height
    download($('takeNative'),report,native,normal,'native')
    download($('takeDevice'),report,device,enhanced,'device')
    download($('takeBase'),report,reference,tr('补拍','Reference'),'reference')
    captureReview(report,!!reference)
    view.hidden=false
    select(true)
}

layer.onchange=()=>select(false)
index.oninput=split.oninput=draw
$('takeLeft').onclick=()=>{index.stepDown();draw()}
$('takeRight').onclick=()=>{index.stepUp();draw()}
