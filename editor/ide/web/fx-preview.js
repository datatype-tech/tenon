import {tr,api,el,icon,span,demo} from './core.js'
import {ticks} from './fx-data.js'
import {renderer} from './fx-render.js'
import {orbit} from './fx-orbit.js'

const empty=new Float32Array()

function nearest(rows,tick){
    let a=0,b=rows.length-1
    while(a<b){
        const mid=(a+b)>>1
        if(rows[mid].tick<tick)a=mid+1
        else b=mid
    }
    return rows[a-1]&&tick-rows[a-1].tick<rows[a].tick-tick?rows[a-1]:rows[a]
}

/** Coalesce edits into one pending solution. Never draw results for a closed or changed document. */
export function preview(v,stage,snapshot){
    const stats=span('','floating fx-info mono')
    const state=el('div','floating fx-state row')
    const image=el('img','fx-result')
    image.alt=tr('粒子光追快照','Ray-traced particle snapshot');image.hidden=true
    const device=renderer(stage,()=>draw())
    const anchor=orbit(v,stage,device.canvas)
    stage.append(image,stats,state)
    let rows=[],shown,controller,still,uri,closed=false
    const cache=new Map()
    function message(text,failed=false){
        state.hidden=!text
        state.classList.toggle('error',failed)
        if(text)state.replaceChildren(icon(failed?'CircleAlert':'LoaderCircle',14),span(text))
    }
    function draw(force=true){
        if(closed||!v.current()||!v.data)return
        const frame=nearest(rows,ticks(v.time))
        if(!image.hidden||(!force&&frame===shown))return
        shown=frame
        device.draw(v,frame?.data||empty)
        anchor()
        stats.textContent=frame?frame.data.length/14+' / 512 · '+(frame.tick/120).toFixed(3)+' s'+
            (frame.dropped?tr(' · 未生成 ',' · Not emitted ')+frame.dropped:''):tr('等待采样','Waiting for samples')
        stats.classList.toggle('warning',!!frame?.dropped)
        stage.dataset.tick=frame?.tick??''
    }
    function clear(){
        if(still){still.abort();still=null;message('')}
        const restore=!image.hidden
        image.hidden=true;image.removeAttribute('src')
        delete image.dataset.backend
        if(restore)draw()
        if(uri){URL.revokeObjectURL(uri);uri=null}
        snapshot.setAttribute('aria-pressed','false')
    }
    function cancel(){
        controller?.abort()
        controller=null
        clear()
        v.valid=false
        snapshot.disabled=true
        rows=[];shown=null
    }
    async function sample(fire){
        if(!v.current()||closed)return
        cancel()
        if(fire){v.seek(0);v.pause()}
        const job=new AbortController()
        controller=job
        message(tr('正在采样','Sampling'))
        stage.dataset.ready='false'
        const source=v.source
        try{
            const cached=fire?null:cache.get(source)
            let frames=cached
            if(!frames){
                const count=Math.max(2,Math.min(181,Math.ceil((v.data.duration??3)*30)+1))
                const doc=await api('effects',{text:source,frames:count,fire},job.signal)
                if(job!==controller||!v.current()||closed)return
                if(doc.stride!==14||!doc.frames?.length)throw Error(tr('粒子采样格式无效','Invalid particle sample format'))
                frames=doc.frames.map(row=>({...row,data:new Float32Array(row.data)}))
                if(!fire){
                    if(cache.size>=3)cache.delete(cache.keys().next().value)
                    cache.set(source,frames)
                }
            }
            rows=frames
            v.valid=true
            stage.dataset.ready='true'
            snapshot.disabled=!!fire
            message('')
            draw()
        }catch(error){
            if(job===controller&&!job.signal.aborted){
                v.pause();message(error.message,true)
            }
        }finally{if(controller===job)controller=null}
    }
    async function trace(){
        if(!v.valid)return
        if(still||!image.hidden){clear();return}
        v.pause()
        const job=new AbortController()
        still=job
        snapshot.setAttribute('aria-pressed','true')
        const camera={eye:v.camera.pos,target:v.camera.target}
        message((demo?tr('浏览器','Browser'):'CPU')+tr(' 光追 · 再次点击可取消',' RT · Click again to cancel'))
        try{
            const data=await api('effects',{camera,time:v.time,text:v.source},job.signal)
            if(still!==job||!v.current()||closed)return
            uri=data.blob&&URL.createObjectURL(data.blob)
            image.src=uri||'data:image/png;base64,'+data.image
            const renderer=data.model?.backend||'CPU'
            image.dataset.backend=renderer
            image.alt=renderer+tr(' 粒子光追快照',' particle RT snapshot')
            image.hidden=false
            stats.textContent=renderer+tr(' · 光追 · ',' · RT · ')+v.time.toFixed(3)+' s'
            message('')
        }catch(error){
            if(still===job&&!job.signal.aborted){
                clear()
                message(error.message,true)
            }
        }finally{if(still===job)still=null}
    }
    image.onclick=clear
    return {draw,sample,clear,trace,cancel,close(){
        closed=true;cancel();cache.clear();device.close()
    }}
}
