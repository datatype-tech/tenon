import {tr,api,el,span,btn,input,guard} from './core.js'
import {panel} from './dialogs.js'
import {options} from './rig-input.js'
import {camera,add,sub,unit} from './physics-space.js'
import {interpolate} from './physics-samples.js'
import {skeleton} from './physics-fit.js'

function lens(v,frame){
    const bodies=[],poses=[]
    for(const [i,b] of v.data.bodies.entries()){
        if(!b.bone)continue
        bodies.push(b)
        poses.push(...frame.bodies.slice(i*7,i*7+7))
    }
    const {pos,target,fov}=camera({bodies},-1,{bodies:poses},1,1)
    const dir=unit(sub(v.camera.pos,v.camera.target))
    const dist=Math.hypot(...sub(pos,target))
    return {pos:add(target,dir,dist*1.16),target,fov}
}

/** Inspect a skinned model at exactly the transforms displayed in the workbench.
 * Each request captures its own frame and blend. Stale renders never replace the latest one. */
export async function skin(v){
    v.pause()
    if(!v.samples||!v.data.bodies.some(b=>b.bone))throw Error(tr('请选择骨骼模型并绑定刚体','Choose a skeletal model and bind rigid bodies'))
    const {path,clips}=await skeleton(v)
    const src=v.source,frames=v.samples.frames
    const box=el('div','stack ph-skin')
    const image=el('img')
    image.alt=tr('物理驱动的角色姿态','Physics-driven pose')
    const preview=el('div','ph-image')
    const info=span('','floating')
    const state=span('','small muted')
    const row=el('div','row')
    const ratio=input(tr('物理混合权重','Blend weight'),v.weight??1,'range')
    ratio.min=0;ratio.max=1;ratio.step=.01;ratio.className='fill'
    const clip=options([['',tr('绑定姿势','Bind pose')],...clips.map(c=>c.name).filter(Boolean)],v.clip||'')
    clip.setAttribute('aria-label',tr('基础动画','Base animation'))
    const label=span('','mono')
    const line=el('div','row')
    const rail=input(tr('蒙皮时间','Skin time'),v.time,'range')
    rail.min=0;rail.max=frames.at(-1).tick/120;rail.step='any';rail.className='fill'
    rail.value=v.time
    const stamp=span('','mono')
    let serial=0,busy=false,closed=false,uri,job
    function show(){
        stamp.textContent=(+rail.value).toFixed(3)+' s'
        label.textContent=tr('物理 ','Physics ')+Math.round(ratio.value*100)+'%'
    }
    async function render(){
        show()
        serial++
        if(busy)return
        busy=true
        try{
            let shown=0
            while(!closed&&shown!==serial){
                shown=serial
                info.hidden=false
                info.classList.remove('error')
                info.textContent=tr('计算蒙皮','Compute skin')
                const time=+rail.value,weight=+ratio.value
                const f=interpolate(frames,time*120)
                const motion=JSON.stringify({physics:v.data,poses:Array.from(f.bodies),
                    camera:lens(v,f),time,weight,clip:clip.value})
                job=new AbortController()
                try{
                    const result=await api('model',{path,width:960,shape:'square',motion},job.signal)
                    if(closed||serial!==shown)continue
                    if(!v.current()||v.source!==src)throw Error(tr('物理资产已更改，请重新预览','Physics asset changed. Preview again.'))
                    if(uri)URL.revokeObjectURL(uri)
                    uri=result.blob&&URL.createObjectURL(result.blob)
                    image.src=uri||'data:image/png;base64,'+result.image
                    image.dataset.tick=result.motion.tick
                    info.hidden=true
                    state.textContent=result.motion.mapped+tr(' 个绑定 · ',' bindings · ')+result.motion.tick+tr(' 步 · ',' steps · ')+
                        (v.backend==='jolt'?'Jolt':tr('跨平台','Portable'))+' · '+label.textContent
                }catch(error){
                    if(closed||serial!==shown)continue
                    info.classList.add('error')
                    info.textContent=error.message
                    image.removeAttribute('src')
                    delete image.dataset.tick
                    state.textContent=''
                }
            }
        }finally{busy=false}
    }
    rail.oninput=ratio.oninput=show
    rail.onchange=ratio.onchange=clip.onchange=guard(render)
    line.append(btn('RotateCcw',tr('回到绑定时刻','Return to bind time'),()=>{rail.value=0;return render()}),rail,stamp)
    row.append(clip,ratio,label)
    preview.append(image,info)
    box.append(preview,line,row,state)
    const answer=panel(tr('蒙皮预览','Preview skin'),box,[['',tr('关闭','Close')],['seek',tr('同步到时间轴','Sync to timeline'),'primary','Clock3']],'ph-model')
    guard(render)()
    try{
        if(await answer==='seek'&&v.current()&&v.source===src){
            v.weight=+ratio.value;v.clip=clip.value
            v.seek(+rail.value)
        }
    }finally{
        closed=true;job?.abort()
        if(uri)URL.revokeObjectURL(uri)
    }
}
