import {$,lang,size} from './text.js'
import {formatSize} from './outputs.js'

export const tr=(zh,en)=>lang()==='zh'?zh:en
const resolution=value=>value.replace('x',' × ')

/** Only show feature and memory records returned by the selected adapter. */
function details(result,plan){
    const list=$('deviceData')
    list.replaceChildren()
    function row(key,value){
        const name=document.createElement('dt'),data=document.createElement('dd')
        name.textContent=key
        data.textContent=value
        list.append(name,data)
    }
    if(result.adapter)row(tr('设备','Device'),result.adapter)
    if(result.driver)row(tr('驱动标识','Driver ID'),result.driver)
    if(result.input)row(tr('输入 → 输出','Input → output'),resolution(result.input)+' → '+formatSize(plan))
    if(result.minimum&&result.maximum){
        row(tr('支持的输入','Input range'),resolution(result.minimum)+' – '+resolution(result.maximum))
    }
    if(plan.frames==='auto'&&result.status==='ready')
        row(tr('显示目标','Display target'),plan.refresh?plan.refresh+' Hz':tr('跟随显示器','Follow display'))
    if(result.window){
        const {rendered,generated,resets}=result.window
        row(tr('队列提交','Queue submissions'),tr(rendered+' 实渲 · '+generated+' 插帧',rendered+' real · '+generated+' generated'))
        row(tr('重置历史','History resets'),resets)
    }
    if(result.reflex){
        row('Reflex',result.revision?result.reflex.toUpperCase()+' · '+tr('扩展版本 ','revision ')+result.revision:tr('关','Off'))
    }
    if(result.limit)row(tr('生成倍率上限','Max. multiplier'),result.limit+'×')
    for(const key of ['sr','rr','fg']){
        const cap=result.features?.[key]
        if(!cap)continue
        let text=cap.available==='1'?tr('可用','Available'):cap.available==='0'?
            tr('不可用','Unavailable'):tr('未知','Unknown')
        if(cap.update)text+=' · '+tr('请更新驱动','Update driver')
        if(cap.required)text+=' · ≥ '+cap.required
        row(key.toUpperCase(),text)
    }
    if(result.allocated)row(tr('NGX 已分配','NGX allocated'),size(Number(result.allocated)))
    if(result.estimate)row(tr('帧生成估算','FG estimate'),size(Number(result.estimate)))
    if(result.reason)row(tr('NGX 返回值','NGX result'),result.reason)
}

export function report(result,plan,windowed){
    const notes={
        initial:[tr('检测到适配器','Adapter detected'),
            tr('点击检查设备，验证当前游戏能否创建所选配置。','Check whether this game can initialize these settings on your device.')],
        stopped:[tr('检查已停止','Check stopped'),
            tr('可更改设置后重试。','Change the settings or start another check.')],
        busy:[tr('正在检查设备…','Checking device…'),
            tr('正在创建 Vulkan 设备和渲染资源。','Initializing a Vulkan device and render resources.')],
        ready:[tr('设备初始化通过','Initialization passed'),
            tr('仅对本窗口内的当前游戏生效。帧率和画质需进入游戏验证。',
                'Applies to this game in this window. Check speed and image quality in game.')],
        test:[tr('测试适配器 · 初始化通过','Test adapter · initialized'),
            tr('记录器只验证渲染接口，未执行 NVIDIA 推理。','The recorder checks the render interface. No NVIDIA inference ran.')],
        window:[tr('窗口渲染未通过','Window check failed'),
            tr('请检查 Vulkan 呈现和重建记录。也可调整配置后重试。',
                'Check Vulkan presentation and reconstruction, or try different settings.')],
        reflex:[tr('Reflex 窗口检查未通过','Reflex window check failed'),
            tr('请检查显卡与驱动是否支持所选模式，或将 Reflex 改为自动。',
                'Check GPU and driver support for this mode or switch Reflex to Auto.')],
        conflict:[tr('配置与游戏要求冲突','Settings conflict'),
            tr('请检查工程是否允许 DLSS，或调整重建选项。','Check whether the project allows DLSS, or change reconstruction settings.')],
        unsupported:[tr('无法启用所选配置','Configuration unavailable'),
            tr('检查适配器、运行库和驱动，或降低分辨率并关闭帧生成。',
                'Check the adapter, runtime and driver, or try a smaller output with frame generation off.')],
        missing:[tr('适配器路径无效','Invalid adapter path'),
            tr('请检查 TENON_NGX_MODULE_PATH 或游戏目录中的适配器，然后重新打开游戏库。',
                'Check TENON_NGX_MODULE_PATH or the adapter next to the game, then reopen the library.')],
        timeout:[tr('检查超时','Check timed out'),
            tr('请关闭占用显卡的程序后重试。','Close other GPU applications and try again.')],
        failed:[tr('检查失败','Check failed'),
            tr('请检查游戏文件和适配器版本后重试。','Check the game files and adapter version before trying again.')]
    }
    const status=result.test&&result.status==='ready'?'test':result.status
    const [title,text]=notes[status]||notes.failed
    if(result.window){
        $('deviceState').textContent=result.test?tr('测试适配器 · 渲染接口通过','Test adapter · render interface passed'):
            tr('三帧渲染通过','Three rendered frames verified')
    }else $('deviceState').textContent=title
    $('deviceState').dataset.state=['initial','busy','ready'].includes(status)?status:'warning'
    $('deviceText').textContent=windowed&&['initial','busy'].includes(status)?
        tr('检查将短暂打开游戏窗口，核对三帧渲染和呈现顺序。测试使用临时存档。',
            'A temporary game window will check three rendered frames and presentation order. Saves are isolated.'):text
    if(result.window&&plan.frames!=='off'&&!result.window.generated){
        $('deviceText').textContent+=tr(' 本次没有提交插帧。',' No generated frames were submitted.')
    }
    details(result,plan)
}
