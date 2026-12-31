import {tr,api,state as S,act,btn,el,span,icon,guard,clamp,source,file,query,timeout} from './core.js'
import {move} from './camera.js'
import {cameraKey} from './timeline-keys.js'
import {soundtrack} from './timeline-sound.js'
import {stamp} from './timeline-format.js'

const smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x)}
export const fade=(t,a,b,d)=>d?smooth((t-a)/d)*smooth((b-t)/d):1

export function putCamera(g,lens,time,cut){
    const keys=g.camera??=[]
    const i=keys.findIndex(r=>Math.abs(r[0]-time)<.000001)
    const row=cameraKey(lens,time,cut??(i>=0?keys[i][6]:time===0))
    if(i>=0){
        row[7]=lens.roll??keys[i][7]??0
        keys.splice(i,1)
    }
    keys.push(row);keys.sort((a,b)=>a[0]-b[0])
    return {id:'camera',index:keys.indexOf(row)}
}
export function projector(view,host,play){
    const caption=span('','cut-subtitle'),shade=el('div','cut-shade'),image=el('img')
    const screen=el('div','cut-screen'),message=span('','cut-message'),note=span('','cut-note')
    const reset=btn('RotateCcw',tr('还原临时机位','Reset temporary camera'),()=>view.seek(view.time),tr('还原机位','Reset camera'),'solid',13)
    image.alt=tr('时间轴光追预览','Timeline RT preview');image.draggable=false
    screen.append(image,shade,caption);host.append(screen,message,note,reset)
    const audio=soundtrack(view)
    let token=0,disposed=false,playing=false,revision=0,drag
    let cache=new Map(),memo='',total=0,task=Promise.resolve()
    function show(frame,time){
        const g=view.data
        const fresh=!view.meta
        view.meta=frame.model
        view.nodes=frame.nodes
        image.src=frame.url
        message.hidden=true;screen.hidden=false
        reset.hidden=!view.override
        screen.classList.toggle('bars',g.bars!==false)
        shade.style.opacity=1-fade(time,0,g.duration,g.fade||0)
        const row=g.captions?.find(([a,b])=>time>=a&&time<b)
        caption.hidden=!row
        if(row){
            caption.textContent=row[view.tab.cutLang==='en'?2:3]
            caption.style.opacity=fade(time,row[0],row[1],Math.min(.18,(row[1]-row[0])*.28))
        }
        const m=frame.model
        note.textContent=(view.override?tr('临时机位  ·  ','Temporary view  ·  '):'')+(m.backend==='cpu'?'CPU':m.backend)+'  ·  '+m.width+' × '+m.height
        host.dataset.ready=String(time)
        if(fresh&&!view.override&&!S.asset&&!document.activeElement?.closest('#inspector form'))act.drawInspector()
    }
    function clear(){
        token++
        for(const f of cache.values())URL.revokeObjectURL(f.url)
        cache.clear();total=0;memo='';view.meta=null
        delete host.dataset.ready
    }
    async function render(time,low=false,wait=0) {
        let id=++token
        delete host.dataset.ready
        if(wait)await timeout(wait)
        if(disposed||id!==token||!view.data)return
        const pending=()=>!disposed&&token===id
        const width=low?320:Math.min(1280,Math.max(640,S.settings.preview))
        const timeline=view.tab.path,path=view.path
        const context=[path,file(path)?.stamp,view.source,source(path),S.settings.viewport].join('\0')
        if(context!==memo){clear();memo=context;id=token}
        const override=view.override
        let film=view.source
        if(override){
            const draft=structuredClone(view.data)
            putCamera(draft,override,time)
            film=JSON.stringify(draft)
        }
        const key=[time,width,!!override].join('/')
        if(!override&&cache.has(key)){show(cache.get(key),time);return}
        try {
            if(!file(path))throw Error(tr('请先选择要预览的关卡','Choose a preview level first'))
            if(!view.meta){screen.hidden=true;message.hidden=false;message.textContent=tr('正在渲染…','Rendering…')}
            note.textContent=tr('光追采样  ·  ','RT samples  ·  ')+stamp(time,view.fps)
            const run=async()=>{
                if(!pending())return
                const text=source(path)??(await api(query('document',path))).text
                if(!pending())return
                const out=await api('scene',{path,text,film,timeline,time,width})
                if(!pending())return
                const data=out.blob||new Blob([Uint8Array.from(atob(out.image),c=>c.charCodeAt(0))],{type:'image/png'})
                const frame={model:out.model,nodes:out.nodes,url:URL.createObjectURL(data),size:data.size}
                if(override&&cache.has(key)){
                    URL.revokeObjectURL(cache.get(key).url);total-=cache.get(key).size;cache.delete(key)
                }
                total+=frame.size;cache.set(key,frame)
                show(frame,time)
                while((cache.size>180||total>24000000)&&cache.size>1){
                    const [first,old]=cache.entries().next().value
                    cache.delete(first);total-=old.size;URL.revokeObjectURL(old.url)
                }
            }
            const current=task.then(run)
            task=current.catch(()=>{})
            await current
        }catch(e){
            if(!pending())return
            delete host.dataset.ready
            pause();clear()
            message.hidden=false;screen.hidden=true;message.textContent=e.message;note.textContent=tr('预览失败','Preview failed')
        }
    }
    function pause(){
        revision++;playing=false;audio.stop()
        play.replaceChildren(icon('Play',15));play.setAttribute('aria-pressed',false)
    }
    async function toggle(){
        if(!view.data)return
        if(playing){pause();return render(view.time)}
        view.override=null
        playing=true;play.replaceChildren(icon('Pause',15));play.setAttribute('aria-pressed',true)
        if(view.time>=view.data.duration)view.time=0
        const current=++revision
        view.indicate(view.time)
        let clock
        try{
            const [start]=await Promise.all([audio.prepare(),render(view.time,true)])
            if(!playing||current!==revision||disposed)return
            clock=start?.()
        }catch(e){
            if(current===revision)pause()
            throw e
        }
        while(current===revision&&playing&&!disposed){
            const frame=Math.floor(view.time*view.fps+.00001)+1
            if(clock){
                const wait=Math.min(view.data.duration,frame/view.fps)-clock()
                if(wait>0)await timeout(Math.ceil(wait*1000))
                if(!playing||current!==revision||disposed)return
            }
            const target=clock?Math.max(frame,Math.floor(clock()*view.fps)):frame
            const next=Math.min(view.data.duration,target/view.fps)
            if(next<=view.time){pause();return render(view.time)}
            const start=performance.now()
            view.time=next;view.indicate(next)
            await render(next,true)
            if(!clock)await timeout(Math.max(0,1000/view.fps+start-performance.now()))
        }
    }
    function adjust(camera){
        if(!camera||!view.meta)return
        view.override={...(view.override||view.meta.camera),...camera}
        reset.hidden=false
        render(view.time,false,100)
    }
    screen.onpointerdown=e=>{
        if(!view.meta||e.button>1||drag)return
        e.preventDefault();pause()
        drag={id:e.pointerId,x:e.clientX,y:e.clientY,cam:view.override||view.meta.camera,pan:e.button===1||e.shiftKey}
        screen.setPointerCapture(e.pointerId)
    }
    screen.onpointerup=e=>{
        if(e.pointerId!==drag?.id)return
        const {cam,x,y,pan}=drag
        drag=null
        if(Math.hypot(e.clientX-x,e.clientY-y)>2)adjust(move(cam,e.clientX-x,e.clientY-y,1,pan))
    }
    screen.onpointercancel=()=>{drag=null}
    screen.onwheel=e=>{
        if(!view.meta)return
        e.preventDefault();pause()
        adjust(move(view.override||view.meta.camera,0,0,Math.exp(clamp(e.deltaY*.001,-.5,.5))))
    }
    reset.hidden=true;screen.hidden=true
    return {render,pause,toggle,clear,audio,dispose:()=>{disposed=true;pause();clear()}}
}
