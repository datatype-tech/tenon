import {tr,act,state as S,btn,el,icon,span,guard,file,setting,on,emit,textOf,toast,blank} from './core.js'
import {readMotion,boundModel,preference,stateIndex,addState,title} from './motion-data.js'
import {readMesh} from './clips.js'
import {dropTarget} from './bindings.js'
import {board} from './motion-map.js'
import {simulation} from './motion-preview.js'
import {options,layerPicker} from './motion-layers.js'

function table(view,host) {
    const titleBar=el('div','machine-priority row')
    titleBar.append(span(tr('过渡优先级','Transition priority'),'bright'),span(view.data.transitions.length),span('','fill'),
        span(tr('同一帧按顺序匹配','Test in order each frame'),'muted'))
    const rows=el('div','machine-list scroller')
    view.data.transitions.forEach((e,i)=>{
        const b=btn(null,title(e),()=>view.pick('edge',i),'','machine-line')
        b.dataset.row=i
        const from=e.from==='*'?tr('任意状态','Any state'):e.from
        b.append(span(i+1),span(from,'truncate'),icon('ArrowRight',12),span(e.to,'truncate'),
            span(title(e),'truncate condition'),span(e.fade+' s','truncate small muted'))
        rows.append(b)
    })
    if(!rows.childNodes.length)rows.append(span(tr('选中起点，点「过渡」，再点目标状态。','Pick a start state, choose Transition, then a target.'),'muted machine-hint'))
    host.replaceChildren(titleBar,rows)
}
function highlight(view) {
    const {kind,index}=view.tab.motionPick
    for(const b of view.box.querySelectorAll('.machine-node')){
        const node=view.data.states[+b.dataset.node]?.name||'*'
        b.classList.toggle('active',kind==='state'&&+b.dataset.node===index)
        b.classList.toggle('linking',node===view.link)
    }
    for(const edge of view.box.querySelectorAll('[data-transition],[data-row]')){
        edge.classList.toggle('active',kind==='edge'&&+(edge.dataset.transition??edge.dataset.row)===index)
    }
    const add=view.box.querySelector('#motion-link')
    add.setAttribute('aria-pressed',!!view.link)
    view.box.classList.toggle('connecting',!!view.link)
}
const modelField=()=>{
    const list=el('select')
    list.id='motion-model'
    list.setAttribute('aria-label',tr('绑定预览模型','Bind preview model'))
    options(list)
    return list
}
export function showMotion(tab,host) {
    const box=el('div','machine-view stack')
    const canvas=el('div','machine-map'),bottom=el('div','machine-bottom stack')
    const controls=el('div','machine-buttons row'),foot=el('div','motion-zoom row')
    const source=modelField(),info=span('','fill truncate small')
    const view={box,tab,scale:span('','small muted'),link:null,model:boundModel(tab.path)}
    const map=board(view,canvas)
    let stop,token=0,timer
    const current=()=>tab.machine===view&&box.isConnected&&S.tab===tab
    function pick(kind,index){
        view.link=null
        tab.motionPick={kind,index}
        highlight(view)
        view.inspect(true)
        if(kind==='edge')bottom.querySelector('[data-row="'+index+'"]')?.scrollIntoView({block:'nearest'})
    }
    function mark(data) {
        for(const card of canvas.querySelectorAll('.machine-node')){
            card.classList.toggle('playing',!!data&&view.data.states[+card.dataset.node]?.name===data?.state)
        }
        for(const edge of canvas.querySelectorAll('[data-transition]')){
            edge.classList.toggle('firing',+edge.dataset.transition===data?.transition)
        }
    }
    function linking(from) {
        if(!view.data)return
        view.link=view.link===from?null:from
        highlight(view)
        info.textContent=view.link?tr('选择目标状态  ·  Esc 取消','Choose a target state  ·  Esc to cancel'):view.data.states.length+tr(' 个状态',' states')
    }
    function test(){
        if(!view.data)return
        if(stop){reset();return}
        if(!file(view.model)){toast(tr('请先绑定带动画的 GLB 或 glTF 模型','Bind an animated GLB or glTF model first'));source.focus();return}
        bottom.classList.add('testing')
        run.setAttribute('aria-pressed','true')
        stop=simulation(view,bottom)
        map.fit()
    }
    function reset(){
        stop?.();stop=null;mark(null)
        run.setAttribute('aria-pressed','false')
        if(bottom.classList.contains('testing')){
            bottom.classList.remove('testing')
            if(view.data)map.fit()
        }
        if(view.data)table(view,bottom)
        if(view.data)highlight(view)
    }
    function refresh(switching=false){
        if(!current())return
        clearTimeout(timer)
        const text=textOf(tab)
        const keep=stop&&switching&&text===view.source
        view.link=null;view.source=text
        let error
        try{
            view.graph=readMotion(text)
            view.data=selectLayer(view.graph)
        }catch(e){error=e.message;view.graph=view.data=null}
        const data=view.data
        if(!data)run.setAttribute('aria-pressed','false')
        mapRoot.hidden=bottom.hidden=!data;failure.hidden=!!data
        for(const b of controls.querySelectorAll('button'))b.disabled=!data
        if(!data){
            stop?.();stop=null
            const hint=blank('CircleAlert',tr('无法载入动画图','Cannot load animation graph'),error)
            hint.append(btn('CodeXml',tr('修复源码','Fix source'),()=>act.open(tab.path,'source'),tr('查看源码','View source'),'solid',14))
            failure.replaceChildren(hint)
        }else{
            const s=tab.motionPick
            if(!s||!(s.kind==='edge'?data.transitions:data.states)[s.index])
                tab.motionPick={kind:'state',index:stateIndex(data,data.entry)}
            info.textContent=data.states.length+tr(' 个状态',' states')
            map.draw()
            if(keep){highlight(view);stop.track()}
            else reset()
        }
        if(!S.asset)act.drawInspector()
    }
    async function synced(){
        const path=boundModel(tab.path)
        options(source)
        source.value=path
        if(path!==view.model||view.stamp!==file(path)?.stamp)await bind(path,false)
    }
    async function bind(path,save=true){
        const id=++token
        stop?.();stop=null
        source.value=view.model=path
        view.mesh=null
        view.stamp=file(path)?.stamp
        if(save)setting(preference(tab.path),path)
        delete tab.motionModel
        emit('binding',tab)
        source.title=path||tr('选择模型，或把模型拖到这里','Choose or drop a model here')
        if(view.data)reset()
        if(path&&file(path)){
            const mesh=await readMesh(file(path))
            if(!current()||token!==id)return
            view.mesh=mesh
            tab.motionModel={path,stamp:view.stamp,clips:new Set(mesh.clips.map(c=>c.name)),bones:mesh.bones}
            emit('binding',tab)
            if(!mesh.clips.length)toast(tr('模型没有动画片段','No animation clips in this model'),'error')
        }
        if(current()&&view.data){map.draw();highlight(view);if(!S.asset)act.drawInspector()}
    }
    const failure=el('div','fill'),mapRoot=el('div','machine-chart')
    const add=btn('Plus',tr('新建状态','New state'),()=>addState(view),tr('状态','State'),'solid',14)
    const link=btn('GitBranch',tr('新建过渡','New transition'),()=>{
        const s=tab.motionPick
        linking(s.kind==='state'?view.data.states[s.index].name:'*')
    },tr('过渡','Transition'),'solid',14)
    const any=btn('GitFork',tr('从任意状态新建过渡','Transition from any state'),()=>linking('*'))
    const run=btn('Play',tr('模拟状态机','Simulate state machine'),test,tr('模拟','Simulate'),'solid',14)
    add.id='motion-add';link.id='motion-link';run.id='motion-test'
    source.onchange=guard(()=>bind(source.value))
    dropTarget(controls,f=>{if(!act.model(f))throw Error(tr('请拖入 GLB 或 glTF','Drop a GLB or glTF file'));return bind(f.path)})
    controls.append(add,link,any,el('i','fill'),source,run)
    const tool=(glyph,name,fn)=>btn(glyph,name,fn,'','tiny',14)
    foot.append(info,tool('ZoomOut',tr('缩小动画图','Zoom graph out'),()=>map.zoom(.8)),view.scale,
        tool('ZoomIn',tr('放大动画图','Zoom graph in'),()=>map.zoom(1.25)),tool('Scan',tr('适应画布','Fit canvas'),map.fit))
    const selectLayer=layerPicker(view,foot)
    mapRoot.append(canvas,foot)
    box.append(controls,mapRoot,bottom,failure)
    box.onkeydown=e=>{if(e.key==='Escape'&&view.link)linking(view.link)}
    host.replaceChildren(box)
    tab.machine=view
    Object.assign(view,{mark,synced,pick,test,fit:map.fit,refresh,linking,closeInspector:act.hideDrawers,
        inspect:open=>{S.asset=null;act.inspect('auto',open)},
        changed:()=>{clearTimeout(timer);timer=setTimeout(refresh,160)}})
    refresh()
    guard(bind)(view.model,false)
    return ()=>{clearTimeout(timer);stop?.();map.dispose();if(tab.machine===view)delete tab.machine}
}
on('change',tab=>tab.machine?.changed())
on('files',guard(()=>S.tab?.machine?.synced()))
