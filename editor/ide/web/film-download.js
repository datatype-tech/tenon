import {$,act,api,base,bytes,el,span,query,source,icon,toast,textOf} from './core.js'
import {panel} from './dialogs.js'

async function result(movie,p){
    const filename=base(p.timeline).replace(/(?:\.film)?\.json$/,'')+'.'+p.format
    const url=URL.createObjectURL(movie.blob)
    const video=el('video'),a=el('a','row action primary')
    try{
        const body=el('div','stack scroller')
        video.src=url;video.controls=true;video.playsInline=true;video.preload='metadata'
        const codecs=[movie.codec,movie.audio].filter(Boolean).join(' ＋ ').toUpperCase()
        const info=span([movie.backend,codecs,p.width+' × '+p.width*9/16,p.frames+' 帧',bytes(movie.blob.size)].join('  ·  '),'small muted')
        a.id='film-download';a.href=url;a.download=filename
        a.append(icon('Download',16),span('下载 '+filename,'truncate'))
        body.append(video,info,a)
        await panel('影片已就绪',body,[],'cut-panel film-result')
    }finally{
        video.pause();video.removeAttribute('src');video.load()
        setTimeout(()=>URL.revokeObjectURL(url),30000)
    }
}
export async function renderFilm(view,p){
    if(!await act.save(true))return
    const text=source(p.scene)??(await api(query('document',p.scene))).text
    if(view.source!==textOf(view.tab))throw Error('时间轴已更新，请重新选择导出范围')
    const shot={path:p.scene,text,film:view.source,timeline:p.timeline}
    const stop=new AbortController(),body=el('div','stack')
    const title=span('正在检查本机编码器…'),bar=el('progress')
    const note=span('请保持这个标签页打开。首次生成可能需要编译光追着色器。','muted small')
    bar.max=p.frames;bar.value=0
    body.append(title,bar,note)
    let done=false
    const closed=panel('正在导出影片',body,[['cancel','取消导出','solid','X']],'cut-panel film-busy')
        .then(()=>{if(!done)stop.abort()})
    const start=performance.now()
    function progress(count,backend){
        bar.value=count
        title.textContent=backend+'  ·  '+count+' / '+p.frames+' 帧   ·   '+((performance.now()-start)/1000).toFixed(1)+' 秒'
    }
    let movie,error
    try{
        const {encodeMovie}=await import('./film-media.js')
        movie=await encodeMovie(p,view.data,shot,stop.signal,progress)
    }catch(e){error=e}
    finally{
        done=true
        if(!stop.signal.aborted&&body.isConnected&&$('modal').open)$('modal').close()
        await closed
    }
    if(stop.signal.aborted)return toast('已取消导出')
    if(error)throw error
    return result(movie,p)
}
