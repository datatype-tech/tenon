import {tr,el,span,btn,clamp} from './core.js'
import {side} from './frame-quality.js'

/** Convert a CSS pointer to a pixel index. Clamp captured drags to the original image. */
export function pixel(canvas,event,w,h){
    const rect=canvas.getBoundingClientRect()
    const x=Math.floor((event.clientX-rect.left)*w/rect.width)
    const y=Math.floor((event.clientY-rect.top)*h/rect.height)
    return [clamp(x,0,w-1),clamp(y,0,h-1)]
}

const palette=Array.from({length:256},(_,i)=>{
    const s=i/255
    const low=[30,38,53],middle=[224,73,34],high=[255,229,160]
    const lo=s<.65?low:middle,hi=s<.65?middle:high,k=s<.65?s/.65:(s-.65)/.35
    return 'rgb('+lo.map((v,i)=>Math.round(v+(hi[i]-v)*k)).join(',')+')'
})

/** Paint the maximum per-block MAE across matched frames. Cell coordinates include
 * the crop origin, so a second inspection always refers to the original output.
 */
export function heatmap(jump,crop){
    const root=el('div','frame-heat stack'),stage=el('div','frame-map-stage')
    const canvas=el('canvas'),marker=el('span','frame-marker')
    const status=span('','frame-hit small mono'),actions=el('div','row')
    const open=btn('Crosshair',tr('跳至此处误差最大的帧','Show worst frame here'),go,tr('定位帧','Jump'),'solid',14)
    const zoom=btn('ZoomIn',tr('只分析此区块','Measure this block only'),()=>crop(map.block(cursor)),tr('选此块','Select block'),'solid',14)
    const legend=span('','muted small'),title=tr('各区块最大误差','Peak errors by block')
    let map,cursor=0
    canvas.tabIndex=0
    canvas.setAttribute('aria-label',title+tr('，方向键选择，回车定位帧',', choose with arrows and open with Enter'))
    status.setAttribute('role','status')
    stage.append(canvas,marker)
    actions.append(open,zoom)
    root.append(stage,legend,status,actions)
    function select(i){
        cursor=i
        const {x,y,w,h}=map.block(i),area=map.area
        Object.assign(marker.style,{left:100*(x-area.x)/area.w+'%',top:100*(y-area.y)/area.h+'%',
            width:100*w/area.w+'%',height:100*h/area.h+'%'})
        status.textContent='('+x+', '+y+') · '+w+'×'+h+' · MAE '+map.maximum[i].toFixed(3)
    }
    function go(){
        if(map)jump(map.position[cursor])
    }
    canvas.onclick=e=>{
        if(!map)return
        const [x,y]=pixel(canvas,e,map.area.w,map.area.h)
        select(Math.floor(y/side)*map.cols+Math.floor(x/side))
        go()
    }
    canvas.onkeydown=e=>{
        if(!map)return
        const moves={ArrowLeft:-1,ArrowRight:1,ArrowUp:-map.cols,ArrowDown:map.cols}
        if(e.key==='Enter'||e.key===' '){e.preventDefault();go();return}
        if(!Object.hasOwn(moves,e.key))return
        e.preventDefault()
        if(e.key==='ArrowLeft'&&cursor%map.cols===0||e.key==='ArrowRight'&&cursor%map.cols===map.cols-1)return
        const next=cursor+moves[e.key]
        if(next>=0&&next<map.position.length)select(next)
    }
    function clear(){
        root.hidden=true
        map=null
        canvas.width=canvas.height=1
    }
    function show(result){
        map=result
        const {area,maximum}=map,peak=map.peak()
        stage.style.width=Math.max(16,Math.round(215*area.w/area.h))+'px'
        canvas.width=area.w
        canvas.height=area.h
        const ctx=canvas.getContext('2d')
        for(let i=0;i<maximum.length;i++){
            ctx.fillStyle=palette[peak.mae?Math.round(255*Math.sqrt(maximum[i]/peak.mae)):0]
            ctx.fillRect((i%map.cols)*side,Math.floor(i/map.cols)*side,side,side)
        }
        legend.textContent=title+' · MAE 0 – '+peak.mae.toFixed(3)+tr(' · 浅色较高',' · Light is higher')
        select((peak.y-area.y)/side*map.cols+(peak.x-area.x)/side)
        root.hidden=false
    }
    clear()
    return {root,show,clear}
}
