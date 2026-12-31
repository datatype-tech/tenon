import {tr,state as S,act,createAsset,el,btn,on,debounce,blank,file,textOf,clamp} from './core.js'
import {change} from './editor.js'
import {isolateHistory} from './vendor.js'
import {chooseHUD,chooseImage,tools} from './hud-tools.js'
import {canvas} from './hud-canvas.js'
import {path,screens,at,rounded,unique,create,encode,parseHud} from './hud-data.js'

export async function openHUD(){
    if(!file(path)){
        const doc=await chooseHUD()
        if(!doc)return
        await createAsset({path,text:encode(doc),folder:false})
        await act.refresh()
    }
    await act.open(path,'visual')
}
export function showHUD(tab,host){
    const root=el('div','hud-editor stack'),bar=el('div','hud-tools row'),foot=el('div','hud-foot row')
    const body=el('div','hud-main fill'),side=el('div','hud-layers stack')
    body.append(side)
    const opts=tab.hudOptions??={ratio:'16:9',english:false,background:true,grid:false,snap:true}
    const v={...opts,tab,screen:screens[opts.ratio],scale:1,apply,pick,add,edit,reorder,remove,duplicate,keyboard,
        item:()=>v.data?.widgets.find(w=>w.id===v.selected),photo:S.scene?.photo}
    const current=()=>tab.hud===v&&tab===S.tab&&root.isConnected
    v.zoomLabel=btn(null,tr('适配画布','Fit canvas'),()=>v.canvas.magnify(0),tr('适配','Fit'),'small')
    v.canvas=canvas(v,body)
    const toolbar=tools(v,root,bar,side,foot)
    v.status=toolbar.status
    function pick(id,open=false){
        v.selected=tab.hudPick=id
        S.asset=null
        v.canvas.mark();toolbar.select();v.status()
        act.inspect('auto',open)
    }
    function apply(fn,key=v.selected){
        if(!current()||textOf(tab)!==v.source)throw Error(tr('界面源码已更改，请重试','UI source changed. Try again.'))
        if(!tab.editable)throw Error(tr('只读界面','Read-only UI'))
        const doc=structuredClone(v.data)
        const next=fn(doc)
        const text=encode(doc)
        if(text===v.source)return
        change(tab,{changes:{from:0,to:tab.cm.doc.length,insert:text},userEvent:'hud',
            annotations:isolateHistory.of('full')})
        tab.hudPick=typeof next==='string'?next:key
        refresh()
    }
    function edit(id,fn,allowLocked=false){
        apply(doc=>{
            const item=doc.widgets.find(w=>w.id===id)
            if(!item||item.locked&&!allowLocked)throw Error(tr('请先解锁控件','Unlock the widget first'))
            fn(item)
            return item.id
        })
    }
    function add(type,src,point){
        if(type==='image'){
            if(!src){chooseImage(v);return}
            if(!src.startsWith('assets/')||!file(src)||!/\.(png|jpe?g)$/i.test(src))
                throw Error(tr('请从 assets 中拖入 PNG 或 JPEG 文件','Drag a PNG or JPEG from assets'))
        }
        apply(doc=>{
            const w=create(type,src?.slice(7))
            w.id=unique(doc,type[0].toUpperCase()+type.slice(1))
            if(point)at(w,v.screen,point.x-w.w/2,point.y-w.h/2)
            doc.widgets.push(w)
            return w.id
        })
        root.classList.remove('float-layers')
    }
    function duplicate(){
        if(!v.item())return
        apply(doc=>{
            const w={...v.item(),id:unique(doc,v.selected),x:clamp((v.item().x||0)+5,-4096,4096),
                y:clamp((v.item().y||0)+5,-4096,4096),locked:false,hidden:false}
            doc.widgets.push(w)
            return w.id
        })
    }
    function reorder(delta){
        const w=v.item()
        if(!w||w.locked)return
        const i=v.data.widgets.indexOf(w)
        apply(({widgets})=>{
            const j=clamp(i+delta,0,widgets.length-1)
            widgets.splice(j,0,widgets.splice(i,1)[0])
        })
    }
    function remove(){
        const item=v.item()
        if(!item||item.locked)return
        const index=v.data.widgets.indexOf(item)
        apply(({widgets})=>{
            widgets.splice(index,1)
            return (widgets[index]||widgets[index-1])?.id||''
        })
    }
    function keyboard(key){
        if(!v.data)return
        if(v.canvas.preview)return v.canvas.practice.key(key)
        if(key==='Escape'&&v.canvas.cancel())return true
        const item=v.item()
        if(!item)return
        const arrow=key.replace(/^Shift /,'')
        if(key==='Ctrl D')duplicate()
        else if(key==='Delete')remove()
        else if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(arrow)){
            const step=arrow===key?1:10
            if(!item.locked)edit(item.id,w=>{
                const axis=['ArrowUp','ArrowDown'].includes(arrow)?'y':'x'
                const distance=['ArrowLeft','ArrowUp'].includes(arrow)?-step:step
                w[axis]=rounded(clamp((w[axis]||0)+distance,-4096,4096))
            })
        }else return false
        return true
    }
    function refresh(){
        if(!current())return
        changed.cancel()
        v.source=textOf(tab)
        try{v.data=parseHud(v.source)}
        catch(e){
            v.data=null
            const hint=blank('CircleAlert',tr('无法载入游戏界面','Could not load the game UI'),e.message)
            hint.append(btn('CodeXml',tr('修复源码','Fix source'),()=>act.open(path,'source'),tr('查看源码','View source'),'solid',14))
            root.replaceChildren(hint);act.drawInspector();return
        }
        if(!bar.isConnected)root.replaceChildren(bar,body,foot)
        v.selected=tab.hudPick??v.data.widgets.find(w=>!w.locked&&!w.hidden)?.id??''
        if(!v.item()&&v.selected)v.selected=''
        v.canvas.draw();toolbar.draw();pick(v.selected)
    }
    const changed=debounce(refresh,150)
    tab.hud=Object.assign(v,{changed})
    host.replaceChildren(root)
    refresh()
    return ()=>{
        changed.cancel();v.canvas.dispose()
        if(tab.hud===v)delete tab.hud
    }
}
on('change',tab=>tab.hud?.changed())
