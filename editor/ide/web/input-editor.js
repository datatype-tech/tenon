import {tr,act,createAsset,state as S,on,el,btn,icon,span,file,textOf,blank,debounce,guard} from './core.js'
import {confirm} from './dialogs.js'
import {replace} from './editor.js'
import {modes,names,path,parseControls,encode,validate,keyboard,gamepad,mapped,override,
    caption,assign,template,sourceKey,sourceButtons,touchActions} from './controls-data.js'
import {device} from './input-device.js'

export async function openControls(){
    if(!file(path)){
        if(!await confirm(tr('创建操作设置','Create controls'),path+tr('\n保存自定义按键、手柄、触屏布局和网页提示。未改动的输入沿用游戏原有设置。',
            '\nSave key bindings, controller mappings, touch layout and web hints. Unchanged inputs keep the game defaults.'),tr('创建','Create')))return
        await createAsset({path,text:encode({version:1}),folder:false})
        await act.refresh()
    }
    await act.open(path,'visual')
}
export function showControls(tab,host){
    const motion=!!file('assets/Rehearsal.tnm'),orbit=!motion&&!!file('assets/Atrium.tnm')
    const preset=template(motion,orbit,!!file('assets/Courier.match.json'))
    const root=el('div','imap stack'),bar=el('div','row imap-nav')
    const stage=el('div','imap-stage'),scroll=el('div','imap-main scroller fill')
    const status=el('div','row imap-status'),items=el('div','imap-list')
    const current=()=>tab.inputMap===v&&tab===S.tab&&root.isConnected
    const picks=tab.mapPicks??={keys:'W',pad:'PadCross',touch:0,hints:0}
    const v={tab,mode:tab.mapMode||'keys',bind,edit,pick,reset,photo:S.scene?.photo}
    function open(mode){
        if(mode!==v.mode)scroll.scrollTop=0
        v.mode=tab.mapMode=mode
        draw()
    }
    function pick(source,inspect=true){
        v.selected=picks[v.mode]=source
        S.asset=null
        for(const node of root.querySelectorAll('[data-control],[data-touch],[data-item]')){
            const k=node.dataset.control??node.dataset.touch??node.dataset.item
            node.setAttribute('aria-pressed',k===String(source))
        }
        act.inspect('auto',inspect)
    }
    function apply(fn){
        if(!current()||textOf(tab)!==v.source)throw Error(tr('操作设置已更改，请重试','Controls changed. Try again.'))
        if(!tab.editable)throw Error(tr('只读操作设置','Read-only controls'))
        const next=structuredClone(v.data)
        fn(next)
        replace(tab,encode(validate(next)),'inputMap')
        refresh()
    }
    function bind(source,target){apply(doc=>assign(doc,source,target))}
    function edit(fn,index=v.selected){
        apply(doc=>{
            doc[v.mode]=structuredClone(v.rows)
            fn(doc[v.mode])
            validate(doc)
            picks[v.mode]=index
        })
    }
    function add(){
        const row=['J',tr('主动作','Primary')]
        if(v.mode==='touch'){
            const side=v.rows.filter(x=>x[0]==='left').length<2?'left':'right'
            row.unshift(side,'fire')
        }
        edit(items=>items.push(row),v.rows.length)
        pick(v.selected)
    }
    async function reset(){
        const {mode}=v,source=v.source,keys=mode==='keys'?keyboard:gamepad
        if(!await confirm(tr('恢复默认设置','Restore defaults'),tr('清除「','Clear custom settings for “')+modes[mode][1]+tr('」的自定义设置。可用 Ctrl Z 撤销。','”. Press Ctrl Z to undo.'),tr('恢复','Restore')))return
        if(v.mode!==mode||source!==v.source)return
        apply(doc=>{
            if(v.physical)doc.bindings=(doc.bindings||[]).filter(([k])=>!keys.includes(k))
            else delete doc[mode]
        })
    }
    const tabs=Object.entries(modes).map(([id,[glyph,title]])=>{
        const node=btn(glyph,title,()=>open(id),title,'',15)
        node.dataset.inputMode=id
        return node
    })
    const count=span('','imap-count muted'),resetBtn=btn('RotateCcw',tr('恢复本页默认设置','Reset this page'),reset)
    bar.append(...tabs,el('i','fill'),count,resetBtn)
    const info=span('','truncate muted fill'),extra=btn('Plus',tr('添加一项','Add item'),add,tr('添加','Add'),'solid',14)
    extra.id='input-add'
    status.append(icon('Info',14),info,extra)
    function draw(){
        if(!v.data)return
        const mode=v.mode
        v.physical=mode==='keys'||mode==='pad'
        const keys=mode==='keys'?keyboard:gamepad
        v.custom=v.physical?keys.filter(k=>override(v.data,k)!==undefined).length:v.data[mode]?.length||0
        v.rows=v.physical?[]:v.custom?v.data[mode]:preset[mode]
        v.selected=v.physical?picks[mode]:Math.min(v.rows.length-1,picks[mode])
        for(const t of tabs)t.setAttribute('aria-pressed',t.dataset.inputMode===mode)
        count.textContent=v.custom?tr('已自定义 ','Custom · ')+v.custom:tr('默认','Default')
        resetBtn.disabled=!v.custom
        extra.hidden=v.physical
        extra.disabled=v.rows.length>=(mode==='touch'?6:8)
        info.textContent=mode==='pad'?tr('按下手柄按钮或点击上方按键，选择要修改的动作。','Press a controller button or click above to change its action.'):
            mode==='keys'?tr('按下键盘按键或点击键帽，在检查器中修改动作。','Press a key or click a keycap, then change its action in the inspector.'):
            v.custom?tr('选择一项，在检查器中修改。保存后按 F5 试玩。',
                'Select an item to edit it in the inspector. Save and press F5 to play.'):tr('下方是布局示例。首次编辑后将替换网页中的脚本布局。','The example below replaces the scripted web layout on your first edit.')
        stage.replaceChildren(device(v))
        items.replaceChildren()
        const rows=v.physical?keys.filter(k=>mapped(v.data,k)!=='none'||override(v.data,k)!==undefined)
            .map(k=>[k,caption(k),names[mapped(v.data,k)]]):v.rows.map((r,i)=>[i,mode==='touch'?r[2]:r[0],r.at(-1)])
        for(const [key,text,title] of rows){
            const item=btn(null,text+' · '+title,()=>pick(key),'','row')
            item.append(el('kbd','truncate',text),span(title,'truncate fill'))
            if(v.physical&&override(v.data,key)!==undefined)item.append(icon('Pencil',12))
            if(!v.physical&&v.mode==='touch')item.title+=' · '+touchActions[v.rows[key][1]]
            item.dataset.item=key
            items.append(item)
        }
        pick(v.selected,false)
    }
    const changed=debounce(refresh,160)
    function refresh(){
        if(!current())return
        changed.cancel()
        v.source=textOf(tab)
        try{v.data=parseControls(v.source)}
        catch(e){
            v.data=null
            const hint=blank('CircleAlert',tr('无法载入操作设置','Could not load controls'),e.message)
            hint.append(btn('CodeXml',tr('修复源码','Fix source'),()=>act.open(path,'source'),tr('查看源码','View source'),'solid',14))
            root.replaceChildren(hint);act.drawInspector();return
        }
        if(!bar.isConnected)root.replaceChildren(bar,scroll)
        draw()
    }
    function press(e){
        if(!current()||!v.data||v.mode!=='keys'||e.altKey||e.ctrlKey||e.metaKey||e.repeat)return
        if(e.target.closest?.('input,textarea,select,[contenteditable],dialog,.modal,.popup'))return
        if(e.code==='Space'&&e.target.closest?.('button'))return
        const key=sourceKey(e.code)
        if(key){e.preventDefault();pick(key,false)}
    }
    let id,previous=[]
    function listen(){
        if(!current())return
        if(v.data&&v.mode==='pad'&&document.hasFocus()){
            let list
            try{list=navigator.getGamepads?.()}catch{}
            const now=Array.from(list||[]).filter(x=>x&&x.connected!==false).flatMap(sourceButtons)
            const key=now.find(k=>!previous.includes(k))
            if(key)pick(key,false)
            previous=now
        }
        id=requestAnimationFrame(listen)
    }
    scroll.append(stage,status,items)
    host.replaceChildren(root)
    tab.inputMap=Object.assign(v,{changed})
    refresh()
    window.addEventListener('keydown',press)
    if(navigator.getGamepads)id=requestAnimationFrame(listen)
    return ()=>{
        window.removeEventListener('keydown',press);cancelAnimationFrame(id);changed.cancel()
        if(tab.inputMap===v)delete tab.inputMap
    }
}
on('change',tab=>tab.inputMap?.changed())
