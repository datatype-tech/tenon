import {$} from './text.js'
import {outputLabel} from './outputs.js'
import {tr} from './device-report.js'

/** Give actionable diagnostics without sending file paths or driver logs to the browser. */
export function phaseText(phase,report){
    const messages={
        idle:tr('准备就绪。测试时请保持窗口大小不变。','Ready. Keep the game window at its original size.'),
        playing:tr('请先退出正在运行的游戏或等待其他测试结束。','Close running games or wait for another check to finish.'),
        native:tr('正在运行原生渲染测试…','Running native benchmark…'),
        device:tr('正在运行已检查的 DLSS 设置…','Running the checked DLSS settings…'),
        stopping:tr('正在停止…','Stopping…'),
        stopped:tr('测试已停止。','Stopped.'),
        timeout:tr('测试超时。请尝试较低分辨率。','Time limit reached. Try a lower resolution.'),
        missing:tr('找不到刚才检查的适配器。请重新检查。','Adapter missing. Repeat the device check.'),
        unsupported:tr('无法启动所选 Vulkan 或 DLSS 模式。','Selected Vulkan or DLSS mode unavailable.'),
        invalid:tr('帧记录不完整或设置变化。请重试。','Incomplete timing or changed settings. Run again.'),
        failed:tr('测试中断。请检查游戏文件和驱动。','Interrupted. Check game files and drivers.'),
        mismatch:tr('两次使用了不同设备或驱动，无法比较。','Device or driver changed. Comparison unavailable.'),
        partial:tr('部分设置未通过，已保留有效结果。','Some settings failed. Valid results were kept.'),
        done:tr('测试完成','Complete')
    }
    if(phase==='done'&&report?.device&&!report.device.test&&!report.native.test){
        const change=100*(report.device.fps/report.native.fps-1)
        return tr('渲染帧率变化  ','Render rate change  ')+(change>0?'+':'')+change.toFixed(1)+'%'
    }
    return messages[phase]||messages.failed
}

function tag(parent,name,text,style){
    const el=document.createElement(name)
    if(text!=null)el.textContent=text
    if(style)el.className=style
    parent.append(el)
    return el
}

function format(rate){
    return rate.toFixed(rate<10?2:1)
}

/** Use one vertical time scale for both sequences so spikes can be compared visually. */
function plot(row,data,scale){
    const ns='http://www.w3.org/2000/svg'
    const svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path')
    svg.setAttribute('viewBox','0 0 400 48')
    svg.setAttribute('preserveAspectRatio','none')
    svg.setAttribute('aria-hidden','true')
    const points=data.map((us,i)=>'M'+(5+i*10)+' 48V'+(48-46*us/scale).toFixed(2))
    path.setAttribute('d',points.join(''))
    svg.append(path)
    row.append(svg)
}

/** The display clock belongs to the swapchain. Reflex markers describe only the work up to GPU completion. */
function feedback(block,timing){
    if(!timing)return
    const metrics=tag(block,'div',null,'bench-driver')
    function add(label,data){
        if(!data)return
        const row=tag(metrics,'div')
        tag(row,'span',label+' · '+data.samples+tr(' 次',' samples'))
        tag(row,'span',tr('中位数 ','Median ')+format(data.medianMs)+' ms · P95 '+format(data.p95Ms)+' ms')
    }
    if(timing.reflex)tag(metrics,'strong','Reflex · '+timing.reflex.toUpperCase())
    add(tr('相邻显示间隔','Display interval'),timing.display)
    add(tr('输入采样到 GPU 完成','Input sample to GPU completion'),timing.inputToGpu)
    add(tr('GPU 渲染','GPU render'),timing.gpu)
}

function pass(root,m,title,scale){
    const block=tag(root,'section',null,'bench-pass')
    const header=tag(block,'div',null,'bench-line')
    tag(header,'h3',title)
    const fps=tag(header,'strong',format(m.fps))
    tag(fps,'small',tr(' 渲染 FPS',' render FPS'))
    const info=tag(block,'div',null,'bench-info')
    const range=m.minWidth===m.maxWidth?m.maxWidth:m.minWidth+'–'+m.maxWidth
    tag(info,'span',tr('输入宽度 ','Input width ')+range+' px')
    tag(info,'span',tr('中位数 ','Median ')+format(m.medianMs)+' ms')
    tag(info,'span','P95 '+format(m.p95Ms)+' ms')
    plot(block,m.intervalsUs,scale)
    const tail=tag(block,'div',null,'bench-info')
    tag(tail,'span',m.frames+tr(' 帧渲染 · ',' real · ')+m.generated+tr(' 帧生成',' generated'))
    tag(tail,'span',format(m.submitted)+tr(' 次提交/秒',' presents/s'))
    feedback(block,m.timing)
}

export function drawReport(report){
    const root=$('benchResults'),gear=$('benchHardware')
    root.replaceChildren()
    gear.replaceChildren()
    if(!report?.native)return
    const {native,device,settings}=report
    const gpu=native.adapter
    const simulation=native.test||device?.test
    if(simulation)tag(gear,'strong',tr('测试适配器 · 无 DLSS 推理','Test adapter · No DLSS inference'))
    const host=gpu.type==='4'?tr('软件渲染 · ','Software · '):''
    tag(gear,'span',host+gpu.name+tr(' · 驱动 ',' · Driver ')+gpu.driver)
    const scale=Math.max(...native.intervalsUs,...(device?.intervalsUs||[]))
    pass(root,native,tr('原生','Native'),scale)
    if(device)pass(root,device,simulation?tr('测试适配器','Test adapter'):
        settings.device.mode.toUpperCase()+(settings.device.rays?' + RR':''),scale)
    tag(root,'p',tr('柱高表示相邻渲染帧的提交间隔。提交次数包含生成帧，实际屏幕刷新率可能不同。',
        'Bars show time between real-frame submissions. Presents include generated frames. Display refresh may differ.'))
}

/** Export only the validated summary and interval samples, never the raw game trace. */
export function exportReport(report){
    if(!report?.native)return
    const format=report.settings.series?'tenon.benchmark-series.v1':'tenon.benchmark.v1'
    const file={format,clock:'vkQueuePresentKHR',...report}
    const data=new Blob([JSON.stringify(file,null,2)+'\n'],{type:'application/json'})
    const link=document.createElement('a')
    link.href=URL.createObjectURL(data)
    link.download='Tenon-'+report.settings.game+'-'+outputLabel(report.settings,'x')+'-'+report.id+'.json'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
