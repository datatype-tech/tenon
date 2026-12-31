import {pickWalk} from './walk.js'
import {createFilm} from './timeline-files.js'
import {tr,$,state as S,act,guard,clamp,debounce,toast,demo,base,download,stem,setting,icon} from './core.js'
import {menu} from './dialogs.js'
import {selected} from './selection.js'
import {average,origin} from './affine.js'
import {inspectImage} from './image-view.js'
import {object} from './scene.js'
const xyz=(a,b,n=1)=>a.map((x,i)=>x+b[i]*n)
const sub=(a,b)=>xyz(a,b,-1)
const round=v=>v.map(x=>+x.toFixed(5))
let dragging,skip=false
export function move(cam,dx,dy,scale=1,pan=false,minimum=.08) {
    const eye=cam.pos||cam.eye,offset=sub(eye,cam.target)
    const d=Math.max(Math.min(.01,minimum),Math.hypot(...offset))
    const a=Math.atan2(offset[0],offset[2])-dx*.009
    const p=clamp(Math.asin(offset[1]/d)+dy*.009,-1.515,1.515)
    if(pan){
        const shift=[-dx*Math.cos(a)*d*.001,dy*d*.001,dx*Math.sin(a)*d*.001]
        return {pos:round(xyz(eye,shift)),target:round(xyz(cam.target,shift))}
    }
    const v=[Math.sin(a)*Math.cos(p),Math.sin(p),Math.cos(a)*Math.cos(p)]
    const radius=clamp(d*scale,minimum,Math.max(d,20000))
    return {pos:round(xyz(cam.target,v,radius)),target:cam.target,focus:+radius.toFixed(4)}
}
function render(camera,extra={}) {
    return act.ensureScene(S.tab,{camera,...extra})
}
function focus() {
    const obj=object(S.selected)
    if(!obj)return
    const {eye,target}=S.scene.model.camera
    const objects=selected().map(id=>object(id))
    const center=average(objects.map(o=>origin(o.world)))
    const delta=sub(eye,target)
    const factor=1/Math.tan((S.scene.model.camera.fov||45)*Math.PI/360)
    const radius=Math.max(.6,...objects.map(({world:w})=>Math.hypot(...sub(origin(w),center))*factor*1.15+
        Math.hypot(w[1],w[5],w[9])*1.7))
    render({pos:round(xyz(center,delta,radius/Math.hypot(...delta))),target:round(center),focus:radius})
}
async function useCamera() {
    const lens=S.scene?.nodes.find(n=>n.values.type==='camera')
    if(lens&&S.scene.camera)await act.patch([{op:'set',entity:lens.name,fields:S.scene.camera}],lens.name)
}
function cameraMenu() {
    menu($('cam'),[['Camera',tr('还原场景相机','Restore scene camera'),()=>render(null)],['Scan',tr('定位所选实体','Frame selection'),focus,'F'],
        ['Check',tr('将当前视角写入相机','Use current view as camera'),S.scene?.camera?useCamera:null],null,
        ['Crosshair',tr('点选落点后试玩','Click a start point to play'),pickWalk],
        ['Film',tr('从当前机位创建时间轴','Create timeline from this view'),()=>createFilm('')],null,
        ['ZoomIn',tr('向前推进','Dolly in'),()=>render(move(S.scene.model.camera,0,0,.75))],
        ['ZoomOut',tr('向后拉远','Dolly out'),()=>render(move(S.scene.model.camera,0,0,1.33))]])
}
function renderMenu() {
    const view=S.scene
    const downloadFrame=()=>download(view.downloadPNG||view.photo,stem(view.path)+'-view.png')
    menu($('render'),[tr('光追视口','Ray-traced viewport'),...[640,960,1280,1600,1920].map(w=>[
        S.settings.preview===w?'Check':'Monitor',w+' × '+w*9/16,()=>{
            S.settings.preview=w;setting('settings',S.settings);return render(view?.camera)
        }]),null,['Aperture',tr('静帧光追 · 4 采样','Ray-traced still · 4 samples'),()=>render(view?.camera,{photo:true})],
        ['SwatchBook',tr('材质编辑器','Material editor'),act.openSurfaces],
        ['ZoomIn',tr('查看原始像素','View original pixels'),view?()=>inspectImage($('photo'),stem(view.path)+'-view.png'):null],
        ['Download',tr('下载当前渲染图','Download render'),view?downloadFrame:null]])
}
export function setupCamera(tool) {
    const frame=$('frame')
    const tools=['move','rotate','scale','orbit','pointer']
    const mode=name=>{
        S.layout.tool=name
        for(const id of tools)$(id).setAttribute('aria-pressed',id===name)
        tool()?.visible(name)
        frame.dataset.tool=name
    }
    for(const name of tools)$(name).onclick=()=>mode(name)
    mode(tools.includes(S.layout.tool)?S.layout.tool:'pointer')
    act.suppressPick=()=>skip
    $('cam').onclick=cameraMenu
    $('render').onclick=renderMenu
    $('reset-view').onclick=()=>render(null)
    $('focus').onclick=focus
    $('grid').onclick=()=>$('grid').setAttribute('aria-pressed',frame.classList.toggle('grid'))
    frame.oncontextmenu=e=>e.preventDefault()
    frame.onpointerdown=e=>{
        if(!S.scene||e.target.closest('#axes'))return
        skip=false
        if(!(S.layout.tool==='orbit'||e.button===2||e.button===1||e.altKey))return
        dragging={x:e.clientX,y:e.clientY,id:e.pointerId,camera:S.scene.model.camera,pan:e.button===1||e.shiftKey}
        frame.setPointerCapture(e.pointerId)
    }
    frame.onpointermove=e=>{
        if(e.pointerId!==dragging?.id)return
        const dx=e.clientX-dragging.x,dy=e.clientY-dragging.y
        if(!skip&&Math.abs(dx)+Math.abs(dy)<3)return
        skip=true
        dragging.change=move(dragging.camera,dx,dy,1,dragging.pan)
        $('coords').textContent=tr('相机   ','Camera   ')+dragging.change.pos.map(n=>n.toFixed(2)).join('   ')+tr('   ·   松开以更新','   ·   Release to update')
    }
    frame.onpointerup=e=>{
        if(e.pointerId!==dragging?.id)return
        if(dragging.change)render(dragging.change)
        dragging=null
    }
    frame.onpointercancel=()=>dragging=null
    let wheel
    const zoom=debounce(()=>{render(wheel);wheel=null},180)
    frame.onwheel=e=>{
        if(!S.scene)return
        e.preventDefault()
        wheel=move(wheel||S.scene.model.camera,0,0,Math.exp(clamp(e.deltaY,-180,180)*.0013))
        zoom()
    }
}
