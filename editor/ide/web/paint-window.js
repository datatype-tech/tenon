import {tr,btn,el,span,icon} from './core.js'
import {labels} from './paint-schema.js'
import {same,validate} from './surface-data.js'
import {createPreview} from './surface-preview.js'
import {outputId,material,recipe,presets,arrange,remove} from './paint-model.js'
import {surfaceCanvas} from './paint-canvas.js'
import {session,previewMaterial} from './paint-session.js'
import {inspector,choices} from './paint-fields.js'

/** A second native dialog keeps the enclosing level editor, its preview and selection intact. */
export function paintWindow(owner,anchor){
    const base=structuredClone(owner.props)
    const root=el('dialog','paint-window'),header=el('div','paint-header row')
    const name=owner.source&&owner.source.length<70?owner.source:owner.name
    root.setAttribute('aria-label',tr('材质节点图','Material graph'))
    const body=el('div','paint-body fill')
    const work=el('div','paint-work stack'),toolbar=el('div','paint-tools row')
    const host=el('div','paint-host fill'),side=el('div','paint-side stack')
    const fields=el('div','paint-fields fill scroller'),screen=el('div','paint-screen surface-panel stack')
    const nav=el('div','paint-nav row'),footer=el('div','paint-footer row')
    const message=span('','truncate'),stats=span('','mono small')
    const v=session(base,refresh,text=>hint(text,true))
    v.fields=fields;v.hint=hint;v.zoom=span('','mono muted small')
    const undo=btn('Undo2',tr('撤销节点编辑','Undo node edit'),()=>v.undo(-1)),redo=btn('Redo2',tr('重做节点编辑','Redo node edit'),()=>v.undo(1))
    const apply=btn('Check',tr('应用节点图','Apply graph'),()=>save(v.graph),tr('应用节点图','Apply graph'),'primary paint-apply',15)
    const clear=btn('Eraser',tr('移除节点图','Remove graph'),()=>confirm('remove'),tr('移除节点图','Remove graph'),'paint-clear',14)
    clear.hidden=!base.surface_graph
    header.append(icon('GitFork',17),el('h2','',tr('材质节点图','Material graph')),span(name,'mono truncate sub fill'),undo,redo,
        clear,apply,btn('X',tr('关闭节点图','Close graph'),()=>confirm('exit')))
    const canvas=v.canvas=surfaceCanvas(host,v)
    const presetsBox=el('select','paint-presets')
    presetsBox.setAttribute('aria-label',tr('载入节点预设','Load node preset'))
    presetsBox.append(new Option(tr('载入预设','Preset'),''))
    for(const [key,label] of Object.entries(presets))presetsBox.append(new Option(label,key))
    presetsBox.onchange=()=>{
        const key=presetsBox.value
        presetsBox.value=''
        if(key&&v.edit(g=>{Object.assign(g,recipe(key,base));return outputId}))canvas.focus()
    }
    const layout=btn('GitBranch',tr('自动排列节点','Arrange nodes'),()=>{
        if(v.edit(g=>arrange(g,base)))canvas.focus()
    },tr('自动排列','Arrange'),'paint-layout',14)
    toolbar.append(choices(base,v.add),presetsBox,layout,el('i','fill'),
        btn('ZoomOut',tr('缩小节点','Zoom out'),()=>canvas.zoom(.8)),v.zoom,
        btn('ZoomIn',tr('放大节点','Zoom in'),()=>canvas.zoom(1.25)),btn('Focus',tr('查看全部节点','Fit all nodes'),()=>canvas.focus()))
    const solo=btn('Eye',tr('单独预览所选节点','Preview selected node'),()=>{v.solo=!v.solo;refresh(false)},tr('节点预览','Node preview'),'paint-solo',14)
    const outputs=btn('SlidersHorizontal',tr('编辑材质输出','Edit material output'),()=>v.select(outputId),tr('材质输出','Material output'),'paint-outputs',14)
    nav.append(outputs,el('i','fill'),solo)
    const jump=el('select','paint-jump fill')
    jump.setAttribute('aria-label',tr('定位节点','Locate node'))
    jump.onchange=()=>v.select(jump.value,true)
    const quick=el('div','paint-quick row')
    quick.append(icon('Crosshair',15),jump,btn('Focus',tr('聚焦所选节点','Focus selected node'),()=>canvas.focus(v.selected)))
    work.append(toolbar,host,quick)
    side.append(screen,nav,fields)
    body.append(work,side)
    const mobile=btn('SlidersHorizontal',tr('切换画布和属性','Switch canvas and properties'),()=>page(root.dataset.page!=='side'),tr('参数','Parameters'),'paint-mobile solid',14)
    footer.append(stats,message,mobile)
    const prompt=el('div','paint-footer paint-confirm row')
    prompt.hidden=true
    root.append(header,body,footer,prompt)
    const model={view:owner.view,name:owner.name,compact:true,standalone:owner.standalone}
    const preview=createPreview(model,screen)
    let committed=false
    function page(side){
        root.dataset.page=side?'side':'work'
        mobile.querySelector('span').textContent=side?tr('画布','Canvas'):tr('参数','Parameters')
        if(!side&&host.clientWidth)frame()
    }
    function frame(){
        canvas.focus(host.clientWidth<620?v.selected:undefined)
    }
    function hint(text,error=false){
        footer.classList.toggle('notice',!!text)
        message.classList.toggle('invalid',error)
        message.textContent=text||tr('拖动节点或画布，连接左右端口 · F 全览 · Ctrl Z 撤销','Drag nodes or canvas · Connect ports · F to fit · Ctrl Z to undo')
        message.title=message.textContent
    }
    let signature
    function show(graph){
        const props=previewMaterial(v,graph)
        const key=JSON.stringify(props,(name,value)=>name==='x'||name==='y'?undefined:value)
        if(signature===key)return
        signature=key;model.props=props
        preview.schedule()
    }
    v.previewValue=(id,value)=>{
        const graph=structuredClone(v.graph)
        graph.nodes.find(n=>n.id===id).value=value
        show(graph)
    }
    function refresh(draw){
        if(draw){
            canvas.draw()
            jump.replaceChildren(new Option(tr('材质输出','Material output'),outputId))
            for(const n of v.graph.nodes)jump.append(new Option(n.id+' · '+labels[n.op],n.id))
        }else canvas.highlight()
        jump.value=v.selected
        inspector(fields,v)
        const used=v.info.used.size,total=v.graph.nodes.length
        stats.textContent=used+' / '+total+tr(' 节点 · ',' nodes · ')+v.graph.size+'²'
        undo.disabled=!v.canUndo();redo.disabled=!v.canRedo()
        apply.disabled=used===0
        hint(used?'':tr('请将节点连接到材质输出','Connect a node to the material output'),!used)
        solo.disabled=v.selected===outputId
        solo.setAttribute('aria-pressed',v.solo)
        solo.title=v.solo?tr('返回完整材质','Back to material'):tr('单独预览 ','Isolate ')+(v.info.table.get(v.selected)?.id||tr('所选节点','Selected node'))
        outputs.setAttribute('aria-pressed',v.selected===outputId)
        show(v.graph)
    }
    function save(graph){
        try{
            if(!anchor.isConnected||!same(owner.props,base))throw Error(tr('材质已变更，请关闭节点图后重新载入','Material changed. Close the graph and reload'))
            const props=validate(material(base,graph))
            if(new TextEncoder().encode(JSON.stringify({version:1,...props},null,2)+'\n').length>65536)
                throw Error(tr('材质文件超过 64 KiB','Material exceeds 64 KiB'))
            owner.replace(props)
            committed=true
            root.close()
        }catch(e){hint(e.message,true)}
    }
    function dismiss(){footer.hidden=false;prompt.hidden=true}
    function confirm(action){
        if(action==='exit'&&!v.dirty()){root.close();return}
        const remove=action==='remove'
        footer.hidden=true;prompt.hidden=false
        const yes=btn('Check',tr('确认操作','Confirm'),()=>{dismiss();if(remove)save(null);else root.close()},
            remove?tr('移除节点图','Remove graph'):tr('放弃改动','Discard'),'primary',14)
        prompt.replaceChildren(span(remove?tr('移除图并保留其他参数？','Remove the graph and keep other parameters?'):tr('放弃尚未应用的节点改动？','Discard unapplied node changes?'),'fill'),
            btn(null,tr('继续编辑','Keep editing'),dismiss,tr('继续编辑','Keep editing'),'solid'),yes)
    }
    root.onkeydown=e=>{
        e.stopPropagation()
        if(e.isComposing)return
        if(e.key==='Escape'){
            e.preventDefault()
            if(!prompt.hidden)dismiss()
            else if(v.link)v.start('')
            else confirm('exit')
            return
        }
        if(e.target.closest('input,select')||!prompt.hidden)return
        const mod=e.ctrlKey||e.metaKey
        if(mod&&['KeyZ','KeyY'].includes(e.code))v.undo(e.shiftKey||e.code==='KeyY'?1:-1)
        else if(mod&&e.code==='Enter'&&!apply.disabled)save(v.graph)
        else if(!mod&&e.code==='KeyF')canvas.focus()
        else if(!mod&&e.key==='Delete'&&v.selected!==outputId)v.edit(g=>remove(g,v.selected))
        else return
        e.preventDefault()
    }
    root.oncancel=e=>{e.preventDefault();confirm('exit')}
    const observer=new ResizeObserver(()=>{if(host.clientWidth)frame()})
    root.onclose=()=>{
        observer.disconnect()
        preview.dispose();root.remove()
        if(!committed&&anchor.isConnected)owner.preview.schedule()
    }
    owner.preview.stop()
    document.body.append(root)
    root.showModal()
    page(false)
    observer.observe(host)
    refresh(true)
    frame()
}
