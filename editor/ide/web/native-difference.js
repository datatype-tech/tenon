import {tr,el,span,btn} from './core.js'
import {rounded} from './frame-quality.js'

/** Compare the unscaled 8-bit RGB samples. Amplification applies only to the overlay. */
export function difference(box,before,after,divider,pause){
    const layer=el('canvas','frame-diff'),status=span('','small mono frame-error')
    const toggle=btn('Layers',tr('显示四倍绝对色差','Show absolute RGB difference at 4×'),()=>{
        pause()
        enabled=!enabled
        show(ready)
    },tr('差值 ×4','Delta ×4'),'solid frame-delta',14)
    let epoch=0,enabled=false,ready=false
    layer.hidden=toggle.hidden=status.hidden=true
    after.after(layer)
    async function show(comparable){
        const active=enabled&&comparable,ticket=++epoch
        ready=comparable
        divider(comparable&&!active)
        toggle.hidden=!comparable
        toggle.setAttribute('aria-pressed',active)
        layer.hidden=true
        status.hidden=!active
        if(!active)return
        status.textContent=tr('正在计算色差…','Measuring…')
        try{
            await Promise.all([before.decode(),after.decode()])
            if(ticket!==epoch)return
            const w=after.naturalWidth,h=after.naturalHeight
            if(before.naturalWidth!==w||before.naturalHeight!==h)throw new Error()
            layer.width=w;layer.height=h
            const ctx=layer.getContext('2d',{willReadFrequently:true})
            ctx.drawImage(before,0,0)
            const a=ctx.getImageData(0,0,w,h).data
            ctx.drawImage(after,0,0)
            const result=ctx.getImageData(0,0,w,h),b=result.data
            let sum=0,changed=0
            for(let i=0;i<a.length;i+=4){
                const red=Math.abs(a[i]-b[i]),green=Math.abs(a[i+1]-b[i+1]),blue=Math.abs(a[i+2]-b[i+2])
                sum+=red+green+blue
                if(red||green||blue)changed++
                b[i]=red*4;b[i+1]=green*4;b[i+2]=blue*4;b[i+3]=255
            }
            ctx.putImageData(result,0,0)
            layer.hidden=false
            status.textContent='MAE '+rounded(sum/(3*w*h))+' / 255   ·   '+rounded(100*changed/(w*h),2,100)+tr('% 像素变化','% changed')
        }catch{
            if(ticket!==epoch)return
            status.textContent=tr('无法计算色差','Comparison failed')
            divider(true)
        }
    }
    return {show,status,toggle}
}
