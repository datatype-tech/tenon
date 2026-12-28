import {act,state as S,btn,el,icon,span,guard,base,file,setting,on,emit,textOf,toast,blank} from './core.js'
import {readMotion,boundModel,preference,stateIndex,models,addState,title} from './motion-data.js'
import {readMesh} from './clips.js'
import {dropTarget} from './bindings.js'
import {board} from './motion-map.js'
import {simulation} from './motion-preview.js'

function table(view,host) {
    const titleBar=el('div','machine-priority row')
    titleBar.append(span('过渡优先级','bright'),span(view.data.transitions.length),span('','fill'),
        span('同一帧按顺序匹配','muted'))
    const rows=el('div','machine-list scroller')
    view.data.transitions.forEach((e,i)=>{
        const b=btn(null,title(e),()=>view.pick('edge',i),'','machine-line')
        b.dataset.row=i
        const from=e.from==='*'?'任意状态':e.from
        b.append(span(i+1),span(from,'truncate'),icon('ArrowRight',12),span(e.to,'truncate'),
            span(title(e),'truncate condition'),span(e.fade+' s','truncate small muted'))
        rows.append(b)
    })
    if(!rows.childNodes.length)rows.append(span('选中起点，点「过渡」，再点目标状态。','muted machine-hint'))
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
function options(list){
    const entries=models(),used=new Set(),duplicate=new Set()
    for(const {path} of entries){
        if(used.has(base(path)))duplicate.add(base(path))
        used.add(base(path))
    }
    list.replaceChildren(new Option('绑定预览模型…',''))
    for(const {path} of entries)list.add(new Option(duplicate.has(base(path))?path:base(path),path))
}
const modelField=()=>{
    const list=el('select')
    list.id='motion-model'
    list.setAttribute('aria-label','绑定预览模型')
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
        info.textContent=view.link?'选择目标状态  ·  Esc 取消':view.data.states.length+' 个状态'
    }
    function test(){
        if(!view.data)return
        if(stop){reset();return}
        if(!file(view.model)){toast('请先绑定带动画的 GLB 或 glTF 模型');source.focus();return}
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
    function refresh(){
        if(!current())return
        clearTimeout(timer)
        const text=textOf(tab)
        view.link=null;view.source=text
        let error
        try{view.data=readMotion(text)}catch(e){error=e.message;view.data=null}
        const data=view.data
        if(!data)run.setAttribute('aria-pressed','false')
        mapRoot.hidden=bottom.hidden=!data;failure.hidden=!!data
        for(const b of controls.querySelectorAll('button'))b.disabled=!data
        if(!data){
            stop?.();stop=null
            const hint=blank('CircleAlert','无法载入动画图',error)
            hint.append(btn('CodeXml','修复源码',()=>act.open(tab.path,'source'),'查看源码','solid',14))
            failure.replaceChildren(hint)
        }else{
            const s=tab.motionPick
            if(!s||!(s.kind==='edge'?data.transitions:data.states)[s.index])
                tab.motionPick={kind:'state',index:stateIndex(data,data.entry)}
            info.textContent=data.states.length+' 个状态'
            map.draw();reset()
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
        source.title=path||'选择模型，或把模型拖到这里'
        if(view.data)reset()
        if(path&&file(path)){
            const mesh=await readMesh(file(path))
            if(!current()||token!==id)return
            view.mesh=mesh
            tab.motionModel={path,stamp:view.stamp,clips:new Set(mesh.clips.map(c=>c.name))}
            emit('binding',tab)
            if(!mesh.clips.length)toast('模型没有动画片段','error')
        }
        if(current()&&view.data){map.draw();highlight(view);if(!S.asset)act.drawInspector()}
    }
    const failure=el('div','fill'),mapRoot=el('div','machine-chart')
    const add=btn('Plus','新建状态',()=>addState(view),'状态','solid',14)
    const link=btn('GitBranch','新建过渡',()=>{
        const s=tab.motionPick
        linking(s.kind==='state'?view.data.states[s.index].name:'*')
    },'过渡','solid',14)
    const any=btn('GitFork','从任意状态新建过渡',()=>linking('*'))
    const run=btn('Play','模拟状态机',test,'模拟','solid',14)
    add.id='motion-add';link.id='motion-link';run.id='motion-test'
    source.onchange=guard(()=>bind(source.value))
    dropTarget(controls,f=>{if(!act.model(f))throw Error('请拖入 GLB 或 glTF');return bind(f.path)})
    controls.append(add,link,any,el('i','fill'),source,run)
    const tool=(glyph,name,fn)=>btn(glyph,name,fn,'','tiny',14)
    foot.append(info,tool('ZoomOut','缩小动画图',()=>map.zoom(.8)),view.scale,
        tool('ZoomIn','放大动画图',()=>map.zoom(1.25)),tool('Scan','适应画布',map.fit))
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
