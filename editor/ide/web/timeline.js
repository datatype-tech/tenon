import {tr,state as S,act,el,span,btn,clamp,base,guard,debounce,blank,file,on,textOf} from './core.js'
import {replace} from './editor.js'
import {confirm} from './dialogs.js'
import {dropTarget} from './bindings.js'
import {decode,lanes,round,stamp,startOf} from './timeline-format.js'
import {operation,picked,key,remove} from './timeline-keys.js'
import {bindScene,saveBinding,scenes,trackMenu,addKey} from './timeline-files.js'
import {graph} from './timeline-graph.js'
import {checkAudio} from './timeline-check.js'
import {editProcessors} from './processor-panel.js'
import {cue} from './timeline-sound.js'
import {ruler} from './timeline-ruler.js'
import {projector,putCamera} from './timeline-preview.js'
import {number,choice} from './timeline-inspector.js'
import {exportFilm} from './timeline-export.js'

export function showTimeline(tab,host){
    tab.cutLang??=tr('zh','en')
    const box=el('div','cut-view stack'),bar=el('div','cut-tools row'),failure=el('div','fill cut-failure')
    const screen=el('div','cut-player'),tools=el('div','cut-transport row'),roll=el('div','cut-scroll scroller')
    const time=number(0),tag=span('','cut-stamp'),fps=choice([24,25,30,50,60],tab.cutFps||24)
    const view={tab,path:bindScene(tab.path),get fps(){return +fps.value},
        get time(){return tab.cutTime||0},set time(t){tab.cutTime=t}}
    const audio=checkAudio(view)
    view.checkAudio=audio.requireValid
    const current=()=>tab.sequence===view&&tab===S.tab
    const play=btn('Play',tr('播放或暂停预览 · 空格','Play or pause · Space'),()=>stage.toggle(),'','square',15)
    const stage=projector(view,screen,play),timeline=ruler(view,roll)
    const chart=graph(view,roll)
    const scale=by=>chart.host.hidden?timeline.scale(by):chart.scale(by)
    function indicate(t){
        timeline.show(t);chart.show(t)
        tag.textContent=stamp(t,view.fps)+' / '+stamp(view.data.duration,view.fps)
        time.value=round(t)
    }
    function seek(t,drag=false){
        if(!view.data||!Number.isFinite(t))return
        stage.pause();view.override=null
        view.time=clamp(round(t),0,view.data.duration)
        indicate(view.time)
        return stage.render(view.time,false,drag?85:0)
    }
    const inspect=open=>{S.asset=null;act.inspect('auto',open)}
    function pick(lane,i,open){
        tab.cutPick=lane?.rows[i]?key(lane,i):null
        if(tab.cutPick)seek(startOf(lane,i))
        else indicate(view.time)
        inspect(open)
    }
    function refresh(){
        if(!current())return
        changed.cancel()
        stage.pause()
        view.source=textOf(tab)
        try{view.data=decode(view.source)}
        catch(e){
            stage.clear();view.data=null
            const hint=blank('CircleAlert',tr('无法载入时间轴','Cannot load the timeline'),e.message)
            hint.append(btn('CodeXml',tr('修复源码','Fix source'),()=>act.open(tab.path,'source'),tr('查看源码','View source'),'solid',14))
            failure.replaceChildren(hint)
        }
        stage.audio.refresh();audio.update()
        failure.hidden=!!view.data
        bar.hidden=screen.hidden=tools.hidden=roll.hidden=!view.data
        if(view.data){
            if(tab.cutTime===undefined&&view.data.fade)view.time=Math.min(Math.max(view.data.fade,1),view.data.duration/2)
            view.lanes=lanes(view.data)
            if(!picked(view.lanes,tab.cutPick)?.rows[tab.cutPick?.index])tab.cutPick=null
            time.max=view.data.duration
            timeline.draw();chart.refresh();seek(view.time)
        }else chart.refresh()
        if(!S.asset)act.drawInspector()
    }
    const changed=debounce(refresh,160)
    function apply(fn){
        if(!current()||textOf(tab)!==view.source)throw Error(tr('时间轴已更改，请重试','Timeline changed. Try again.'))
        if(!tab.editable)throw Error(tr('只读时间轴','Read-only timeline'))
        const {text,chosen,time}=operation(view.data,tab.cutPick,fn)
        tab.cutPick=chosen
        view.time=time??view.time
        S.asset=null
        replace(tab,text,'timeline')
        refresh()
    }
    function record(){
        if(!view.override&&screen.dataset.ready!==String(view.time))throw Error(tr('请等待当前帧渲染完成','Wait for the current frame to finish'))
        const camera=view.override||view.meta?.camera
        if(!camera)throw Error(tr('当前没有可用的机位','No camera available'))
        apply(g=>putCamera(g,camera,view.time))
        inspect(false)
    }
    async function erase(whole=false){
        const lane=picked(view.lanes,tab.cutPick),before=view.source,selection=tab.cutPick
        if(!lane)return
        if(whole&&!await confirm(tr('删除轨道','Delete track'),lane.title+' · '+lane.rows.length+tr(' 项，删除后可以撤销。',' entries. You can undo this deletion.'),tr('删除','Delete'),true))return
        if(before!==view.source||selection!==tab.cutPick)return
        apply((g,l,i)=>remove(g,l,i,whole))
    }
    const source=el('select')
    function synced(){
        const entries=scenes()
        source.replaceChildren(...entries.map(f=>new Option(base(f.path),f.path)))
        const path=file(view.path)?.kind==='scene'?view.path:bindScene(tab.path)
        source.title=source.value=path
        const update=path!==view.path||view.version!==file(path)?.stamp
        view.path=path;view.version=file(path)?.stamp
        if(view.data)audio.update()
        if(update&&view.data)seek(view.time)
    }
    function bind(path){
        saveBinding(view,path)
        stage.clear();view.version=null;synced()
    }
    source.onchange=guard(()=>bind(source.value))
    source.setAttribute('aria-label',tr('预览关卡','Preview level'))
    dropTarget(roll,f=>cue(view,f.path))
    dropTarget(bar,f=>{
        if(f.kind==='audio')return cue(view,f.path)
        if(!scenes().some(s=>s.path===f.path))throw Error(tr('请拖入 assets 目录下的关卡','Drag a level from assets'))
        bind(f.path)
    })
    const step=(dir,keys=false)=>{
        if(!keys)return seek(view.time+dir/view.fps)
        let closest=dir>0?view.data.duration:0
        for(const l of view.lanes)for(let i=0;i<l.rows.length;i++){
            const t=startOf(l,i)
            if((t-view.time)*dir>1e-6&&(closest-t)*dir>=0)closest=t
        }
        return seek(closest)
    }
    function shortcuts(e){
        if(e.ctrlKey||e.metaKey||e.altKey||e.target.closest('button,select,input')||!view.data)return
        const fn={ArrowLeft:()=>step(-1,e.shiftKey),ArrowRight:()=>step(1,e.shiftKey),Home:()=>seek(0),
            End:()=>seek(view.data.duration),' ':stage.toggle,Delete:()=>erase()}[e.key]
        if(fn){e.preventDefault();e.stopPropagation();guard(fn)()}
    }
    const tool=(glyph,name,fn)=>btn(glyph,name,fn,'','tiny',14)
    const pin=btn('Camera',tr('记录机位','Record camera'),record,tr('记录机位','Record camera'),'solid',14)
    view.export=()=>exportFilm(view)
    const movie=btn('Film',tr('导出时间轴影片','Export timeline movie'),view.export,tr('导出影片','Export movie'),'primary',14)
    movie.id='cut-export';pin.id='cut-record';source.id='cut-scene'
    time.id='cut-time';fps.id='cut-fps';play.id='cut-play';roll.id='cut-roll'
    time.setAttribute('aria-label',tr('播放头位置，秒','Playhead time in seconds'));fps.setAttribute('aria-label',tr('预览帧率','Preview FPS'))
    time.onchange=()=>seek(time.value===''?view.time:+time.value)
    time.onkeydown=e=>{if(e.key==='Enter')time.blur()}
    fps.onchange=()=>{tab.cutFps=+fps.value;timeline.draw();seek(view.time);if(!S.asset)act.drawInspector()}
    bar.append(source,el('i','fill'),chart.toggle,pin,tool('SlidersHorizontal',tr('影片设置','Movie settings'),()=>pick(null,0,true)),movie)
    const insert=tool('AudioLines',tr('音轨与主输出处理','Bus and master effects'),()=>editProcessors(view))
    insert.id='cut-processors'
    insert.disabled=!tab.editable
    tools.append(tool('ChevronLeft',tr('上一帧 · 左方向键','Previous frame · Left arrow'),()=>step(-1)),play,
        tool('ChevronRight',tr('下一帧 · 右方向键','Next frame · Right arrow'),()=>step(1)),time,tag,el('i','fill'),insert,stage.audio.toggle,fps,span('fps','muted small'),
        tool('ZoomOut',tr('缩小时间轴','Zoom out'),()=>scale(.67)),tool('ZoomIn',tr('放大时间轴','Zoom in'),()=>scale(1.5)),
        tool('Scan',tr('适应窗口','Fit window'),()=>scale(0)))
    Object.assign(view,{inspect,seek,apply,pick,indicate,changed,synced,remove:erase,
        updateCaptions(){timeline.draw();return stage.render(view.time)},
        pause:stage.pause,find:(g,id)=>lanes(g).find(l=>l.id===id),newLane:target=>trackMenu(view,target),
        add:lane=>addKey(view,lane),quantize:(x,fine)=>clamp(round(fine?x:Math.round(x*view.fps)/view.fps),0,view.data.duration)})
    box.tabIndex=0;box.onkeydown=shortcuts
    box.append(bar,audio.banner,screen,tools,roll,chart.host,failure)
    host.replaceChildren(box)
    tab.sequence=view
    synced();refresh()
    return ()=>{changed.cancel();audio.dispose();stage.dispose();timeline.dispose();chart.dispose();if(tab.sequence===view)delete tab.sequence}
}
on('change',tab=>tab.sequence?.changed())
on('files',guard(()=>S.tab?.sequence?.synced()))
