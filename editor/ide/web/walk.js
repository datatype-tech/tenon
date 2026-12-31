import {tr,$,act,guard,toast,state as S} from './core.js'

const add=(a,b,k)=>a.map((n,i)=>n+k*b[i])
const unit=v=>v.map(n=>n/Math.hypot(...v))
const cross=(a,b)=>a.map((_,i)=>a[(i+1)%3]*b[(i+2)%3]-a[(i+2)%3]*b[(i+1)%3])

/** Build a world ray, including orthographic previews. Physics selects the first
 * collider in the compiled level, so transparent preview pixels are irrelevant. */
export function walkRay(camera,rect,x,y){
    const {eye,target,up,orthoHeight,fov}=camera
    const f=unit(add(target,eye,-1)),right=unit(cross(f,up)),top=cross(right,f)
    const height=orthoHeight>0?orthoHeight:2*Math.tan(fov*Math.PI/360)
    const u=(x-rect.left-rect.width*.5)*height/rect.height
    const v=(rect.top+rect.height*.5-y)*height/rect.height
    const delta=add(right.map(n=>n*u),top,v)
    const walk=orthoHeight>0?{eye:add(eye,delta,1),direction:f}:{eye,direction:unit(add(f,delta,1))}
    if(![...walk.eye,...walk.direction].every(n=>Number.isFinite(n)&&Math.abs(n)<=1e6))
        throw Error(tr('相机位置或方向无效','Invalid camera position or direction'))
    return walk
}

let cancel
export function pickWalk(){
    cancel?.()
    const view=S.scene,frame=$('frame')
    if(!view||S.tab?.path!==view.path||!frame.clientWidth||view.stale)return toast(tr('请先打开关卡并等待画面更新','Open a level and wait for the preview'))
    frame.dataset.spawning='yes'
    toast(tr('点选地形或实体表面开始试玩，Esc 取消','Click a terrain or object surface to play · Esc to cancel'))
    const abort=new AbortController()
    const options={signal:abort.signal,capture:true}
    const end=()=>{
        delete frame.dataset.spawning
        abort.abort()
        cancel=null
    }
    cancel=end
    window.addEventListener('keydown',event=>{
        if(event.key==='Escape'){
            event.preventDefault()
            event.stopImmediatePropagation()
            end()
        }
    },options)
    window.addEventListener('pointerdown',event=>{
        end()
        if(event.button!==0||!frame.contains(event.target))return
        event.preventDefault()
        event.stopImmediatePropagation()
        guard(async()=>{
            if(view!==S.scene||view.stale||S.tab?.path!==view.path)throw Error(tr('场景已改变，请重新点选','Scene changed. Select again'))
            const walk=walkRay(view.model.camera,frame.getBoundingClientRect(),event.clientX,event.clientY)
            await act.run('preview',{level:view.path,walk})
        })()
    },options)
    window.addEventListener('blur',end,options)
}
