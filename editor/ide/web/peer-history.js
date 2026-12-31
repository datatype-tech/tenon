import {tr,el,span} from './core.js'

/** Draw at most 30 s of local emulation. Never sample a packet body or a lease. */
export function history(){
    const root=el('div','peer-history')
    const row=el('div','row')
    const badge=span(tr('模拟往返','Simulated RTT'),'fill')
    const values=span(tr('等待首帧','Waiting for first frame'),'mono')
    const canvas=el('canvas')
    row.append(badge,values)
    root.append(row,canvas)
    let previous=0, client={}, records=[]
    function stats(data){
        client=data
        const ready=data.renderer==='webgpu'?data.completed:data.frames
        const phase=data.state==='error'?'error':+ready?'live':data.preparing||
            (data.renderer?'frame':'wasm')
        const message={error:tr('启动失败','Start failed'),device:tr('请求设备','Requesting device'),pipelines:tr('编译着色器','Compiling shaders'),wasm:tr('载入程序','Loading game'),frame:tr('准备首帧','Preparing first frame')}
        values.textContent=phase==='live'?data.renderer+' · #'+ready:message[phase]||tr('准备中','Preparing')
        values.title=data.status||''
        return phase
    }
    function draw(p){
        const now=performance.now()
        records=records.filter(r=>now-r.time<30000)
        records.push({time:now,lag:p.delay,drop:p.dropped-previous,active:p.online&&!p.offline})
        previous=p.dropped
        if(!canvas.offsetWidth)return
        const scale=Math.min(2,devicePixelRatio)
        const w=canvas.width=canvas.offsetWidth*scale, h=canvas.height=canvas.offsetHeight*scale
        const ctx=canvas.getContext('2d')
        const max=Math.max(50,Math.ceil(Math.max(...records.map(r=>r.lag))/25)*25)
        badge.textContent=tr('模拟往返 · 0 – ','Simulated RTT · 0 – ')+max+' ms'
        root.title=tr('最近 30 秒 · 橙色代表丢弃请求 · ','Last 30 seconds · Orange marks dropped requests · ')+(client.ticks||0)+tr(' 个游戏步',' ticks')
        const x=r=>w-1-(now-r.time)*w/30000
        ctx.beginPath()
        for(let i=0;i<7;i++){
            ctx.moveTo(w*i/6,0)
            ctx.lineTo(w*i/6,h)
        }
        for(let i=1;i<4;i++){
            ctx.moveTo(0,h*i/4)
            ctx.lineTo(w,h*i/4)
        }
        ctx.lineWidth=scale;ctx.strokeStyle='#323740';ctx.stroke()
        ctx.beginPath()
        let last=false
        for(const r of records){
            const y=h-3-r.lag/max*(h-6)
            if(r.drop>0){
                ctx.fillStyle='#e3865f'
                const d=Math.min(h,r.drop*6*scale)
                ctx.fillRect(x(r)-scale,h-d,2*scale,d)
            }
            if(last&&r.active)ctx.lineTo(x(r),y)
            else ctx.moveTo(x(r),y)
            last=r.active
        }
        ctx.lineWidth=scale*1.6;ctx.strokeStyle='#85d8cb';ctx.stroke()
    }
    return {root,stats,draw}
}
