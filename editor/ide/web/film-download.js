import {tr,$,act,api,base,bytes,el,span,query,source,icon,toast,textOf} from './core.js'
import {panel} from './dialogs.js'

async function result(movie,p){
    const filename=base(p.timeline).replace(/(?:\.film)?\.json$/,'')+'.'+p.format
    const url=URL.createObjectURL(movie.blob)
    const video=el('video'),a=el('a','row action primary')
    try{
        const body=el('div','stack scroller')
        video.src=url;video.controls=true;video.playsInline=true;video.preload='metadata'
        const codecs=[movie.codec,movie.audio].filter(Boolean).join(' ＋ ').toUpperCase()
        const info=span([movie.backend,codecs,p.width+' × '+p.width*9/16,p.frames+tr(' 帧',' frames'),bytes(movie.blob.size)].join('  ·  '),'small muted')
        a.id='film-download';a.href=url;a.download=filename
        a.append(icon('Download',16),span(tr('下载 ','Download ')+filename,'truncate'))
        body.append(video,info,a)
        await panel(tr('影片已就绪','Movie ready'),body,[],'cut-panel film-result')
    }finally{
        video.pause();video.removeAttribute('src');video.load()
        setTimeout(()=>URL.revokeObjectURL(url),30000)
    }
}
export async function renderFilm(view,p){
    if(!await act.save(true))return
    const text=source(p.scene)??(await api(query('document',p.scene))).text
    if(view.source!==textOf(view.tab))throw Error(tr('时间轴已更新，请重新选择导出范围','Timeline changed. Select the export range again.'))
    const shot={path:p.scene,text,film:view.source,timeline:p.timeline}
    const stop=new AbortController(),body=el('div','stack')
    const title=span(tr('正在检查本机编码器…','Checking local encoders…')),bar=el('progress')
    const note=span(tr('请保持这个标签页打开。首次生成可能需要编译光追着色器。','Keep this tab open. The first render may need to compile ray tracing shaders.'),'muted small')
    bar.max=p.frames;bar.value=0
    body.append(title,bar,note)
    let done=false
    const closed=panel(tr('正在导出影片','Exporting movie'),body,[['cancel',tr('取消导出','Cancel export'),'solid','X']],'cut-panel film-busy')
        .then(()=>{if(!done)stop.abort()})
    const start=performance.now()
    function progress(count,backend){
        bar.value=count
        title.textContent=backend+'  ·  '+count+' / '+p.frames+tr(' 帧   ·   ',' frames   ·   ')+((performance.now()-start)/1000).toFixed(1)+tr(' 秒',' s')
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
    if(stop.signal.aborted)return toast(tr('已取消导出','Export canceled'))
    if(error)throw error
    return result(movie,p)
}
