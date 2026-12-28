// Render the saved model through the same decoder as a level. Camera and
// animation edits belong to the tab, and only affect this disposable view.
import {act,state as S,api,el,btn,span,icon,debounce,stem,download,dirty,base} from './core.js'
import {gestures} from './model-camera.js'
import {rememberMesh} from './clips.js'
import {transport} from './model-motion.js'

const fmt=n=>Number(n).toLocaleString()
const gears=[['Orbit','环绕模型'],['Move','平移']]
export function showModel(t,host) {
    const shot=t.shot??={clip:'',time:0,camera:null}
    const wrap=el('div','model-view stack'),stage=el('div','model-stage'),image=el('img')
    const hud=el('div','model-tools floating row'),count=span('','model-count floating')
    const busy=el('div','model-busy floating row'),clip=el('div','model-controls')
    const status=msg=>{busy.hidden=false;busy.classList.remove('error');busy.replaceChildren(icon('LoaderCircle',14),span(msg))}
    const current=()=>wrap.isConnected&&S.tab===t&&!host.hidden
    let mode=0,request=0,button,src,player
    const choose=gestures(stage,t,render,present,count,()=>player?.stop())
    const shape=()=>{
        const ratio=wrap.clientHeight/Math.max(1,wrap.clientWidth)
        return ratio>1.15?'portrait':ratio>.81?'square':'wide'
    }
    function tools(){
        const buttons=gears.map(([glyph,name],i)=>{
            const b=btn(glyph,name,()=>{mode=i;choose(i);tools()})
            b.setAttribute('aria-pressed',mode===i)
            return b
        })
        button=btn('Download','保存预览 PNG',()=>download(image.src,stem(t.path)+'.png'))
        button.disabled=!image.src
        hud.replaceChildren(...buttons,btn('Scan','重置视角',reset),btn('RefreshCw','重新载入已保存的模型',()=>{player?.invalidate();render()}),button)
    }
    function present({blob,image:data}){
        if(src)URL.revokeObjectURL(src)
        src=blob&&URL.createObjectURL(blob)
        image.src=src||'data:image/png;base64,'+data
        image.hidden=false;button.disabled=false
    }
    async function render(){
        if(!current())return
        player?.stop();player?.sync(false)
        shot.shape=shape()
        const id=++request
        status('光追模型…')
        try{
            const response=await api('model',{path:t.path,width:S.settings.preview,...shot})
            if(!current()||id!==request)return
            const {model}=response
            present(response)
            const mesh=model.mesh||{clips:[]}
            t.mesh={...mesh,triangles:model.triangles,materials:model.materials}
            rememberMesh(t.path,t.mesh)
            t.lens=model.camera
            t.dimensions=model.width+' × '+model.height
            count.textContent=(dirty(t)?'已保存版本 · ':'')+(model.backend==='cpu'?'CPU':model.backend)+' · '+fmt(model.triangles)+' 三角形'
            busy.hidden=true
            count.hidden=false
            if(mesh.clips.length){
                player??=transport(t,clip,render,present,count)
                player.sync()
            }else{player=null;clip.replaceChildren()}
            if(!S.asset)act.drawInspector()
        }catch(e){
            if(!current()||id!==request)return
            busy.replaceChildren(icon('CircleAlert',15),span(e.message||'模型渲染失败'),
                btn('RotateCcw','恢复绑定姿势',()=>{shot.clip='';shot.time=0;reset()}))
            busy.classList.add('error')
        }
    }
    function reset(){
        shot.camera=null
        render()
    }
    image.draggable=false;image.alt=base(t.path);image.hidden=count.hidden=true
    tools()
    stage.append(image,hud,count,busy)
    wrap.append(stage,clip)
    host.replaceChildren(wrap)
    const resize=new ResizeObserver(debounce(()=>{
        if(current()&&shot.shape!==shape())render()
    },160))
    resize.observe(wrap)
    render()
    return ()=>{request++;resize.disconnect();player?.invalidate();if(src)URL.revokeObjectURL(src)}
}
