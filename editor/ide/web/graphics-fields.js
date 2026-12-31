import {tr,el,span,btn,guard,state as S} from './core.js'
import {filters,modes,policy,dlssModes,srModels,rrModels} from './graphics-data.js'

function field(root,v,label,key,entries,range){
    const line=el('div','gfx-field row')
    const current=v.data[key],id='gfx-'+key
    const title=el('label','truncate',label)
    title.htmlFor=id;title.title=label
    const reset=btn('Undo2',tr('跟随脚本 · ','Use script · ')+label,()=>v.apply({[key]:undefined}),'','tiny',13)
    reset.disabled=current===undefined||!v.tab.editable
    function numeric(){
        const [min,max,step,placeholder]=range,custom=el('input','fill')
        custom.type='number';custom.min=min;custom.max=max;custom.step=step;custom.placeholder=placeholder||tr('跟随脚本','Use script')
        custom.setAttribute('aria-label',label+tr('数值',' value'))
        custom.id=id+(entries?'-value':'')
        if(typeof current==='number'&&current>=min)custom.value=current
        custom.disabled=!v.tab.editable
        custom.onkeydown=e=>{
            if(e.key==='Enter'){e.preventDefault();custom.blur()}
            if(e.key==='Escape'){e.stopPropagation();custom.value=current>=min?current:'';custom.blur();v.refresh()}
        }
        custom.onchange=guard(()=>{
            try{
                if(!custom.checkValidity())throw Error(label+tr('须在 ',' must be between ')+min+tr(' 到 ',' and ')+max+tr(' 间',' inclusive')+(step>1?tr('，步进 ',' in steps of ')+step:''))
                v.apply({[key]:custom.value===''?undefined:custom.valueAsNumber})
            }catch(e){custom.value=current>=min?current:'';throw e}
        })
        return custom
    }
    line.append(title)
    root.append(line)
    if(!entries)line.append(numeric())
    else{
        const options=el('select','fill')
        options.id=id
        options.disabled=!v.tab.editable
        const known=entries.some(([value])=>value===current)
        options.append(new Option(tr('跟随脚本','Use script'),''))
        for(const [value,name] of entries)options.append(new Option(name,String(value)))
        if(range)options.append(new Option(!known&&current!==undefined?tr('自定义 · ','Custom · ')+current:tr('自定义…','Custom…'),'custom'))
        options.value=current===undefined?'':known?String(current):'custom'
        const other=range?numeric():null
        function extra(){
            if(!other)return
            if(options.value==='custom'){
                if(other.isConnected)return
                const wrap=el('div','row gfx-custom')
                const rate=key==='frame_target'||key==='dlss_target'
                wrap.append(span(rate?tr('目标','Target'):tr('宽度','Width'),'muted'),other,span(!rate?'px':key==='frame_target'?'Hz':tr('帧/秒','fps'),'muted'))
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
    heading(root,'Aperture',tr('项目画质','Project graphics'),tr('游戏启动时读取 · ','Loaded at startup · ')+(Object.keys(v.data).length-1)+tr(' 项覆盖',' overrides'))
    const pipeline=group(root,'Monitor',tr('光线追踪','Ray tracing'))
    const sizes=[640,960,1280,1600,1920,2560,3840].map(w=>[w,w+' × '+w*9/16])
    field(pipeline,v,tr('输出尺寸','Output size'),'width',[[0,tr('自动','Auto')],...sizes],[320,3840,16,'320 – 3840'])
    field(pipeline,v,tr('光追宽度','Ray width'),'rays',[[0,tr('自适应','Adaptive')],[-1,tr('原生','Native')],...[320,480,640,960,1280,1920].map(w=>[w,w+' px'])],
        [96,3840,1,'96 – 3840'])
    field(pipeline,v,tr('抗锯齿','Anti-aliasing'),'aa',Object.entries(modes))
    field(pipeline,v,tr('纹理过滤','Texture filtering'),'anisotropy',[1,2,4,8,16].map(n=>[n,n===1?tr('双线性','Bilinear'):n+tr('× 各向异性','× anisotropic')]))
    field(pipeline,v,tr('几何误差','Geometry error'),'detail',null,[0,64,'any'])
    text(pipeline,tr('光追宽度只影响 Web 和轻量桌面版。几何误差以像素计，0 保留原网格。','Ray width affects web and lightweight desktop clients. Geometry error is in pixels. Use 0 for the original mesh.'))
    if(v.data.width&&v.data.rays>v.data.width)text(pipeline,tr('实际光追宽度会限制在输出宽度内。','Ray width is capped at output width.'))
    if(S.settings.rays!=='project'||S.settings.playAA!=='project')
        text(pipeline,tr('当前 F5 使用了偏好设置中的试玩覆盖项。','F5 is using overrides from Preferences.'))
    const dlss=group(root,'Cpu',tr('DLSS 超分辨率','DLSS Super Resolution'),tr('桌面 Vulkan','Desktop Vulkan'))
    field(dlss,v,tr('启用策略','Policy'),'dlss',Object.entries(policy))
    field(dlss,v,tr('渲染档位','Mode'),'dlss_mode',Object.entries(dlssModes))
    if(v.data.dlss_mode!=='dlaa'){
        field(dlss,v,tr('真实渲染目标','Render target'),'dlss_target',[[0,tr('固定分辨率','Fixed resolution')],...[30,45,60,90,120,144].map(n=>[n,n+tr(' 帧/秒',' fps')])],
            [30,1000,1,'30 – 1000'])
        if(v.data.dlss_target>0)
            text(dlss,tr('输入分辨率会随绘制耗时在驱动支持的范围内调整。目标只计算实际渲染帧，输出尺寸保持不变。','Input resolution adjusts to render time within driver limits. The target counts rendered frames only. Output resolution stays fixed.'))
    }else if(v.data.dlss_target>0)text(dlss,tr('DLAA 使用原生分辨率，切回超分档位后恢复真实渲染目标。','DLAA uses native resolution. Switching back to super resolution restores the render target.'))
    field(dlss,v,tr('光线重建','Ray reconstruction'),'ray_reconstruction',[[false,tr('关闭','Off')],[true,tr('启用 RR','Enable RR')]])
    field(dlss,v,tr('超分模型','SR model'),'dlss_model',Object.entries(srModels))
    field(dlss,v,tr('重建模型','RR model'),'rr_model',Object.entries(rrModels))
    text(dlss,tr('每次只请求当前功能的模型。NGX 运行库决定实际采用的模型。','Only the active feature requests a model. NGX selects the final model.'))
    field(dlss,v,tr('帧生成','Frame generation'),'frame_generation',[[0,tr('关闭','Off')],['auto',tr('Tenon 自适应','Tenon adaptive')],...[2,3,4,5,6].map(n=>[n,n+'×'])])
    if(v.data.frame_generation==='auto'){
        field(dlss,v,tr('目标刷新率','Refresh target'),'frame_target',[[0,tr('跟随屏幕','Use display')],...[60,90,120,144,165,240].map(n=>[n,n+' Hz'])],
            [30,1000,1,'30 – 1000'])
        text(dlss,tr('桌面 Vulkan 由 Tenon 按真实帧绘制耗时、刷新率和设备上限选倍率。','On Vulkan, Tenon selects a multiplier based on render time, refresh rate and device limits.'))
    }
    field(dlss,v,tr('低延迟','Low latency'),'reflex',[['auto',tr('随帧生成','With generation')],['off',tr('关闭','Off')],['on',tr('开启','On')],['boost',tr('增强','Boost')]])
    text(dlss,tr('低延迟通过 Vulkan 的 NVIDIA 扩展工作，只影响窗口中的输入与呈现。','Uses the NVIDIA Vulkan extension for input and presentation in windowed mode.'))
    text(dlss,tr('帧生成仅用于窗口呈现，实验功能。倍率以运行库支持为准。光线重建会接管降噪。','Experimental windowed frame generation. Available multipliers depend on the runtime. Ray reconstruction handles denoising.'))
    text(dlss,tr('需要兼容的 RTX 设备和运行库。完整 Linux 客户端可加载外部模块或编入 NGX。Linux Live 和 Windows 需提供同目录模块。',
        'Requires compatible RTX hardware and runtime. The full Linux client accepts an external module or built-in NGX. Linux Live and Windows load a module beside the executable.'))
    text(dlss,tr('优先使用时，初始化失败会沿用项目抗锯齿。Bid 脚本可禁用 DLSS。Web 使用常规光追。','Prefer falls back to project AA if startup fails. Bid scripts can disable DLSS. Web uses standard ray tracing.'))
    const lens=group(root,'Palette',tr('画面风格','Look'))
    field(lens,v,tr('色调映射','Tone mapping'),'filmic',[[true,tr('电影','Cinema')],[false,tr('标准','Standard')]])
    field(lens,v,tr('滤镜','Filter'),'filter',Object.entries(filters))
    field(lens,v,tr('强度 %','Strength %'),'strength',null,[0,100,1])
    text(lens,tr('对比图来自上次渲染的关卡，仅演示滤镜与 FXAA。未指定时按原色、75% 强度预览。','The last level render previews filters and FXAA only. Defaults to unfiltered at 75% strength.'))
    const restore=btn('RotateCcw',tr('清除画质覆盖项','Clear graphics overrides'),()=>v.reset(),tr('全部跟随脚本','Use script for all'),'solid',14)
    restore.disabled=!v.tab.editable||Object.keys(v.data).length===1
    lens.append(restore)
}
