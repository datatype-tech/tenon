import {deviceReports} from './device-reports.js'
import {frameImport} from './frame-import.js'
import {nativePanel} from './graphics-native.js'
import {tr,state as S,demo,act,createAsset,el,span,icon,btn,on,guard,debounce,blank,file,textOf} from './core.js'
import {change} from './editor.js'
import {isolateHistory} from './vendor.js'
import {path,filters,modes,presets,applyGraphics,parseGraphics,encodeGraphics} from './graphics-data.js'
import {preview} from './graphics-preview.js'

export async function openGraphics(){
    if(!file(path)){
        await createAsset({path,text:encodeGraphics({version:1}),folder:false})
        await act.refresh()
    }
    await act.open(path,'visual')
}

function toolbar(root,v){
    const bar=el('div','gfx-tools row')
    const controls=presets.map(([glyph,label,patch])=>{
        const b=btn(glyph,label+tr(' · 抗锯齿、采样、纹理与几何',' · Anti-aliasing, sampling, textures and geometry'),()=>v.apply(patch),label,'gfx-preset',14)
        b.disabled=!v.tab.editable
        return b
    })
    const compare=btn('Columns2',tr('切换原图对比','Toggle original comparison'),()=>{
        v.tab.compare=v.tab.compare===false
        v.draw()
    },tr('对比','Compare'),'gfx-compare',14)
    bar.append(span(tr('预设','Preset'),'small muted'),...controls,el('span','fill'),compare,
        btn('SlidersHorizontal',tr('画质参数','Graphics settings'),()=>act.inspect('auto',true),tr('参数','Parameters'),'solid gfx-params',14))
    const footer=el('div','gfx-foot stack'),grid=el('div','gfx-grid scroller')
    const keys=Object.keys(filters),thumbs=keys.map(()=>el('canvas'))
    const cards=keys.map((key,i)=>{
        const b=btn(null,filters[key],()=>v.apply({filter:key}),filters[key],'gfx-card')
        b.disabled=!v.tab.editable
        b.dataset.filter=key
        b.prepend(thumbs[i])
        return b
    })
    grid.append(...cards)
    const row=el('div','gfx-row row')
    const gain=el('input','fill'),percent=el('output','mono small'),info=span('','gfx-info row')
    const fallback=btn('RotateCcw',tr('滤镜与强度跟随脚本','Use scripted filters and strength'),()=>v.apply({filter:undefined,strength:undefined}),
        tr('跟随脚本','Use script'),'small gfx-inherit',13)
    gain.type='range';gain.min=0;gain.max=100;gain.step=1;gain.id='gfx-gain'
    gain.setAttribute('aria-label',tr('预览滤镜强度','Preview filter strength'))
    gain.oninput=()=>{percent.textContent=gain.value+'%';v.preview.update(gain.valueAsNumber)}
    gain.onchange=guard(()=>v.apply({strength:gain.valueAsNumber}))
    gain.onkeydown=e=>{
        if(e.key==='Escape'){e.stopPropagation();v.draw()}
    }
    row.append(fallback,el('i','sep'),icon('SlidersHorizontal',14),span(tr('强度','Strength'),'small sub'),gain,percent,
        el('i','fill gfx-gap'),info)
    const hint=el('div','gfx-description row')
    hint.append(span(tr('静帧仅预览滤镜与 FXAA','Still preview shows filters and FXAA only'),'truncate'),el('span','fill'),
        btn('Cpu',tr('打开游戏库设备报告','Open game library device reports'),deviceReports,tr('设备报告','Reports'),'small gfx-reports',14),
        btn('Film',tr('打开帧序列 ZIP','Open frame archive'),frameImport,tr('帧序列','Frames'),'small gfx-frames',14),
        ...demo?[]:[btn('Cpu',tr('渲染草稿并比较本机设备','Render draft and compare local devices'),()=>nativePanel(v),tr('本机渲染','Local render'),'small gfx-native',14)],
        btn('Play',tr('用当前设置试玩 · F5','Play with current settings · F5'),()=>act.run(),tr('试玩  F5','Play  F5'),'small',13))
    footer.append(row,grid,hint)
    root.append(bar)
    v.preview=preview(root,v,S.scene,thumbs)
    root.append(footer)
    const section=[...root.children]
    v.draw=()=>{
        const data=v.data
        if(!bar.isConnected)root.replaceChildren(...section)
        for(const [i,card] of cards.entries())card.setAttribute('aria-pressed',keys[i]===data.filter)
        for(const [i,b] of controls.entries()){
            const selected=Object.entries(presets[i][2]).every(([k,value])=>data[k]===value)
            b.setAttribute('aria-pressed',selected)
        }
        const visible=!!data.filter&&data.filter!=='off'
        fallback.disabled=!v.tab.editable
        fallback.setAttribute('aria-pressed',data.filter===undefined&&data.strength===undefined)
        gain.disabled=!v.tab.editable||!visible
        gain.value=data.strength??75
        percent.textContent=gain.value+'%'
        compare.disabled=!S.scene?.photo||(!visible&&data.aa!=='fxaa')
        compare.setAttribute('aria-pressed',!compare.disabled&&v.tab.compare!==false)
        const quality=data.width?data.width+' × '+data.width*9/16:data.width===0?tr('自动尺寸','Auto size'):tr('脚本尺寸','Scripted size')
        info.replaceChildren(icon('Monitor',14),span(quality),el('i','sep'),span(modes[data.aa]||tr('脚本抗锯齿','Scripted AA')))
        v.preview.update()
    }
}

export function showGraphics(tab,host){
    const root=el('div','gfx-editor stack')
    const v={apply,tab,refresh,reset:()=>apply({},true)}
    const current=()=>tab.graphics===v&&tab===S.tab&&root.isConnected
    function apply(patch,reset=false){
        if(!current()||textOf(tab)!==v.source)throw Error(tr('画质源码已更改，请重试','Graphics source changed. Try again.'))
        if(!tab.editable)throw Error(tr('只读画质文件','Read-only graphics file'))
        const text=applyGraphics(reset?{version:1}:v.data,patch)
        if(text===v.source){v.draw();return}
        change(tab,{changes:{from:0,to:tab.cm.doc.length,insert:text},userEvent:'graphics',
            annotations:isolateHistory.of('full')})
        refresh()
    }
    function refresh(){
        if(!current())return
        changed.cancel()
        v.source=textOf(tab)
        try{v.data=parseGraphics(v.source)}
        catch(e){
            v.data=null
            const hint=blank('CircleAlert',tr('无法载入画质设置','Could not load graphics settings'),e.message)
            hint.append(btn('CodeXml',tr('修复源码','Fix source'),()=>act.open(path,'source'),tr('查看源码','View source'),'solid',14))
            root.replaceChildren(hint)
            act.drawInspector();return
        }
        v.draw()
        S.asset=null
        act.inspect()
    }
    const changed=debounce(refresh,120)
    tab.graphics=Object.assign(v,{changed})
    host.replaceChildren(root)
    toolbar(root,v)
    refresh()
    return ()=>{
        changed.cancel();v.preview.dispose()
        if(tab.graphics===v)delete tab.graphics
    }
}
on('change',tab=>tab.graphics?.changed())
