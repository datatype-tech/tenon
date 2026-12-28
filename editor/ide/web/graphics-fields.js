import {el,span,btn,guard,state as S} from './core.js'
import {filters,modes,policy} from './graphics-data.js'

function field(root,v,label,key,entries,range){
    const line=el('div','gfx-field row')
    const current=v.data[key],id='gfx-'+key
    const title=el('label','truncate',label)
    title.htmlFor=id
    const reset=btn('Undo2','跟随脚本 · '+label,()=>v.apply({[key]:undefined}),'','tiny',13)
    reset.disabled=current===undefined||!v.tab.editable
    const options=entries?el('select','fill'):el('input','fill')
    options.id=id
    options.disabled=!v.tab.editable
    function numeric(){
        const [min,max,step,placeholder]=range,custom=el('input','fill')
        custom.type='number';custom.min=min;custom.max=max;custom.step=step;custom.placeholder=placeholder||'跟随脚本'
        custom.setAttribute('aria-label',label+'数值')
        custom.id=id+(entries?'-value':'')
        if(typeof current==='number'&&current>=min)custom.value=current
        custom.disabled=!v.tab.editable
        custom.onkeydown=e=>{
            if(e.key==='Enter'){e.preventDefault();custom.blur()}
            if(e.key==='Escape'){e.stopPropagation();custom.value=current>=min?current:'';custom.blur();v.refresh()}
        }
        custom.onchange=guard(()=>{
            try{
                if(!custom.checkValidity())throw Error(label+'须在 '+min+' 到 '+max+' 间'+(step>1?'，步进 '+step:''))
                v.apply({[key]:custom.value===''?undefined:custom.valueAsNumber})
            }catch(e){custom.value=current>=min?current:'';throw e}
        })
        return custom
    }
    line.append(title)
    root.append(line)
    if(!entries)line.append(numeric())
    else{
        const known=entries.some(([value])=>value===current)
        options.append(new Option('跟随脚本',''))
        for(const [value,name] of entries)options.append(new Option(name,String(value)))
        if(range)options.append(new Option(!known&&current!==undefined?'自定义 · '+current:'自定义…','custom'))
        options.value=current===undefined?'':known?String(current):'custom'
        const other=range?numeric():null
        function extra(){
            if(!other)return
            if(options.value==='custom'){
                if(other.parentNode)return
                const wrap=el('div','row gfx-custom')
                wrap.append(span('宽度','muted'),other,span('px','muted'))
                other.value=current>=range[0]?current:''
                line.after(wrap)
            }else other.parentNode?.remove()
        }
        options.onchange=guard(()=>{
            if(options.value==='custom'){extra();other.focus();return}
            const selected=entries.find(([value])=>String(value)===options.value)
            v.apply({[key]:selected?.[0]})
            if(line.isConnected)extra()
        })
        line.append(options)
        extra()
    }
    line.append(reset)
}
const text=(root,message)=>root.append(span(message,'gfx-help'))
export function graphicsFields(root,v,group,heading){
    heading(root,'Aperture','项目画质','游戏启动时读取 · '+(Object.keys(v.data).length-1)+' 项覆盖')
    const pipeline=group(root,'Monitor','光线追踪')
    const sizes=[640,960,1280,1600,1920,2560,3840].map(w=>[w,w+' × '+w*9/16])
    field(pipeline,v,'输出尺寸','width',[[0,'自动'],...sizes],[320,3840,16,'320 – 3840'])
    field(pipeline,v,'光追宽度','rays',[[0,'自适应'],[-1,'原生'],...[320,480,640,960,1280,1920].map(w=>[w,w+' px'])],
        [96,3840,1,'96 – 3840'])
    field(pipeline,v,'抗锯齿','aa',Object.entries(modes))
    field(pipeline,v,'纹理过滤','anisotropy',[1,2,4,8,16].map(n=>[n,n===1?'双线性':n+'× 各向异性']))
    field(pipeline,v,'几何误差','detail',null,[0,64,'any'])
    text(pipeline,'光追宽度只影响 Web 和轻量桌面版。几何误差以像素计，0 保留原网格。')
    if(v.data.width&&v.data.rays>v.data.width)text(pipeline,'实际光追宽度会限制在输出宽度内。')
    if(S.settings.rays!=='project'||S.settings.playAA!=='project')
        text(pipeline,'当前 F5 使用了偏好设置中的试玩覆盖项。')
    const dlss=group(root,'Cpu','DLSS 超分辨率','完整 SDK')
    field(dlss,v,'启用策略','dlss',Object.entries(policy))
    text(dlss,'需要含 NGX 的完整 Linux 客户端与兼容的 RTX 设备。优先使用时，设备初始化失败将沿用项目抗锯齿。')
    text(dlss,'Bid 脚本可禁用 DLSS。Web 与轻量客户端保留原有光追路径。')
    const lens=group(root,'Palette','画面风格')
    field(lens,v,'色调映射','filmic',[[true,'电影'],[false,'标准']])
    field(lens,v,'滤镜','filter',Object.entries(filters))
    field(lens,v,'强度 %','strength',null,[0,100,1])
    text(lens,'对比图来自上次渲染的关卡，仅演示滤镜与 FXAA。未指定时按原色、75% 强度预览。')
    const restore=btn('RotateCcw','清除画质覆盖项',()=>v.reset(),'全部跟随脚本','solid',14)
    restore.disabled=!v.tab.editable||Object.keys(v.data).length===1
    lens.append(restore)
}
