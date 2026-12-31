/** This file is injected into the isolated play session only. It is never shipped with a game. */
(() => {
    const host=document.currentScript.dataset.ide
    const target=host==="self"?location.origin:host
    const send=(type,value)=>parent.postMessage({tenon:'player',type,value},target)
    const find=id=>document.getElementById(id)
    for(const type of ['log','warn','error']) {
        const base=console[type].bind(console)
        console[type]=(...args)=>{
            base(...args)
            try {
                const line=args.map(String).join(' ').slice(0,8192)
                if(line.startsWith('TENON_SCRIPT ')) send('sample',JSON.parse(line.slice(13)))
                else send(type,line)
            } catch {}
        }
    }
    addEventListener('error',e=>send('error',String(e.message || '加载失败')))
    addEventListener('unhandledrejection',e=>send('error',String(e.reason)))
    addEventListener('message',e=>{
        if(e.origin!==target || e.source!==parent || e.data?.tenon!=='editor') return
        const {action}=e.data
        if(['stats','freeze','frame','trace'].includes(action)) {
            find(action)?.click()
            if(!e.data.keepFocus)find('tenon-game')?.focus()
        }
    })
    addEventListener('keydown',e=>{
        if(e.code==='F5') {
            e.preventDefault()
            send('command',e.shiftKey?'stop':'run')
        }
    },true)
    addEventListener('DOMContentLoaded',()=>{
        const canvas=find('tenon-game')
        const status=find('status')
        setInterval(()=>{
            const {renderer,frames,ticks,workers,rays,aa,triangles,retainedTriangles}=canvas.dataset
            /** Wasm publishes its frame counter after synchronous presentation. Only WebGPU queues work. */
            const {submitted,completed}=renderer==='wasm-rt'?{submitted:frames,completed:frames}:canvas.dataset
            const {preparing,state}=canvas.dataset
            send('stats',{preparing,state,renderer,frames,ticks,completed,submitted,workers,rays,aa,triangles,retainedTriangles,width:canvas.width,height:canvas.height,
                paused:find('freeze')?.getAttribute('aria-pressed')==='true',
                status:status && !status.hidden ? status.querySelector('span')?.textContent : ''})
        },350)
        send('ready',true)
    })
})()
