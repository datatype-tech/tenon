'use strict';

const ngxRows = [
    ['dlss','DLSS 超分辨率','用含 NGX 的客户端完成一次重置和两次连续重建，验证输出 PNG。'],
    ['dlss-balanced','DLSS 均衡','核对驱动协商尺寸、历史重置和最终输出。'],
    ['dlss-performance','DLSS 性能','核对驱动协商尺寸、历史重置和最终输出。'],
    ['dlss-ultra','DLSS 超级性能','核对驱动协商尺寸、历史重置和最终输出。'],
    ['dlaa','DLAA','核对原生 1920 × 1080 输入与输出。'],
    ['dlss-rr','光线重建','要求完成三帧光线重建。'],
    ['dlss-rr-dlaa','DLAA 与光线重建','原生分辨率下连续三帧光线重建。'],
    ...[2,3,4,5,6].map(n=>['dlss-fg'+n,'帧生成 ×'+n,'通过 Vulkan 窗口验证中间帧计数和真实帧截图。']),
    ['dlss-dynamic','动态超分','在驱动给出的输入范围内切换尺寸，检查连续 14 帧的历史。'],
    ['dlss-dynamic-rr','动态光线重建','切换光追分辨率时核对光线重建的每次输入。'],
    ['dlss-dynamic-fg','动态重建与帧生成','同时核对动态输入、光线重建、两倍帧生成和呈现顺序。'],
    ['dlss-adaptive','自适应帧生成','核对光线重建、每帧倍率、240 Hz 目标、设备上限和呈现顺序。'],
    ['dlss-hud','字幕重组','在序章中检查三帧字幕绘制、R8 透明度、独立背景和两倍帧生成。'],
    ['dlss-combined','组合呈现','光线重建同时启用两倍帧生成和低延迟，连续呈现并核对标记。'],
    ['reflex','低延迟','检查 NVIDIA 低延迟扩展和三次输入、呈现标记。'],
    ['reflex-boost','低延迟增强','开启增强模式，并要求至少一帧完整的驱动计时。输入至 GPU 结束不含屏幕扫描。']
];
const liveRows = ngxRows.map(([id, title, hint]) => [
    'live-' + id, 'Live · ' + (id === 'dlss-hud' ? '界面重组' : title),
    '在导出的原生游戏中验收。' + (id === 'dlss-hud' ? '三帧游戏界面均需覆盖 R8 遮罩，检查两倍帧生成。' : hint)
]);

/** Bind standalone player evidence to its native replay and module hashes. */
function validLive(id, m, hashes, passed, digest) {
    if (!['linux', 'windows'].includes(m.platform) || !passed(m.platform + '-gpu') ||
        ![1, 2].includes(m.deviceType) || m.vendor !== 4318 || typeof m.adapter !== 'string' ||
        !m.adapter.includes('NVIDIA') || !m.adapter.includes('RTX') || !digest(m.sha256) ||
        !digest(m.traceSha256) || !digest(m.clientSha256) || !digest(m.liveModuleSha256) ||
        m.clientSha256 !== hashes?.client || m.liveModuleSha256 !== hashes?.liveModule) return false;
    return validNgx(id.slice(5), m, true);
}

const timingNames = {simUs:'模拟',submitUs:'提交',gpuUs:'GPU 执行',inputToGpuUs:'输入至 GPU 结束',
    driverUs:'驱动',queueUs:'系统队列',presentUs:'呈现调用'};

/** Preserve the original presentation ID when the driver reports a frame late. */
function timingDetails(item,value) {
    if (!Array.isArray(value) || !value.length) return item('驱动计时','未返回完整数据');
    for (const sample of value) {
        if (!sample) continue;
        for (const [key,name] of Object.entries(timingNames)) {
            if (Number.isSafeInteger(sample[key]))
                item('帧 '+sample.id+' · '+name, (sample[key]/1000).toFixed(3)+' ms');
        }
    }
}

function validTimings(samples) {
    if (!Array.isArray(samples) || samples.length>3) return false;
    const required=['id','submitUs','simUs','gpuUs','inputToGpuUs'];
    return samples.every((row,i)=>row && required.every(k=>Number.isSafeInteger(row[k])) &&
        Object.entries(row).every(([k,v])=>(k==='id'||Object.hasOwn(timingNames,k))&&Number.isSafeInteger(v)&&v>=0) &&
        row.id>(i?samples[i-1].id:0) && row.id<=3 && row.inputToGpuUs>=row.gpuUs);
}

const evaluationCount=id=>id.startsWith('dlss-dynamic')?14:3;
function validInputs(id,{input,inputs,minimum,targetFps}) {
    const count=evaluationCount(id);
    const valid=s=>typeof s==='string' && /^[1-9]\d{0,3}x[1-9]\d{0,3}$/.test(s);
    if (targetFps!==1000 || !valid(minimum) || !Array.isArray(inputs) || inputs.length!==count ||
        inputs[0]!==input || inputs.at(-1)===input) return false;
    const [low,short]=minimum.split('x').map(Number);
    let [x,y]=input.split('x').map(Number),last=0;
    if (low<640 || low>=x || short>=y) return false;
    return inputs.every((size,i)=>{
        if (!valid(size)) return false;
        const [w,h]=size.split('x').map(Number);
        if (w<low || w>x || h<short || h>y) return false;
        if (w===x && h===y) return true;
        if (i-last<6 || w===x) return false;
        x=w;y=h;last=i;
        return true;
    });
}

/** Validate the sampled image count without treating the ZIP digest as a hardware check. */
function validArchive(id,m,live=false) {
    const adaptive=id==='dlss-adaptive', dynamic=id==='dlss-dynamic-fg';
    const fixed=['dlss-combined','dlss-hud','dlss-dynamic-fg'].includes(id)?2:
        /^dlss-fg[2-6]$/.test(id)?Number(id.at(-1)):0;
    if (!m || (!fixed&&!adaptive) || typeof m.input!=='string' || !/^[1-9]\d{0,3}x[1-9]\d{0,3}$/.test(m.input)) return false;
    const [w,h]=m.input.split('x').map(Number);
    if (w<480 || w>1920 || h<270 || h>1080) return false;
    const stride=dynamic?6:(adaptive||fixed>3)?2:1;
    const rendered=dynamic?4:stride===1?3:2;
    if (m.stride!==stride || (dynamic&&!validInputs(id,m))) return false;
    let generated=(rendered-1)*(fixed-1);
    if (adaptive) {
        const {factors,maximum}=m;
        if (!Number.isInteger(maximum) || maximum<2 || maximum>6 || !Array.isArray(factors) ||
            factors.length!==3 || factors[0]!==2 || !factors.every(f=>Number.isInteger(f) && f>=1 && f<=maximum))
            return false;
        generated=factors[1]===1?0:factors[2]-1;
    }
    const digest=d=>typeof d==='string'&&/^[0-9a-f]{64}$/.test(d);
    return generated>0 && digest(m.sha256) && Array.isArray(m.digests) && m.digests.every(digest) &&
        m.digests.length===rendered+generated && (!live||digest(m.traceSha256)) &&
        Object.keys(m).length===(adaptive?6:dynamic?7:4)+(live?1:0);
}

function archiveDetails(item,id,value) {
    const live=id.startsWith('live-'),key=live?id.slice(5):id;
    if (!validArchive(key,value,live)) return item('插帧采集','记录无效');
    const rendered=key==='dlss-dynamic-fg'?4:value.stride===1?3:2;
    item('独立采集',rendered+' 张实渲帧 · '+(value.digests.length-rendered)+' 张插帧');
    item('序列 ZIP',id+'-frames.zip');
    item('序列 SHA-256',value.sha256);
    if (live) item('采集追踪 SHA-256',value.traceSha256);
}

/** Require paired durations and a trace digest. Missing screen samples stay empty. */
function validPacing(m,total) {
    const p=m.pacing;
    const n=(v,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(v) && v>=0 && v<=max;
    if (!total || typeof m.traceSha256!=='string' || !/^[0-9a-f]{64}$/.test(m.traceSha256) ||
        !p || Object.keys(p).length!==9 || !['queue','google'].includes(p.source) ||
        !n(p.redraws) || !n(p.errors) || !n(p.callP95Us) || !n(p.queuePairs,total-1) ||
        !n(p.displayed,total) || !n(p.screenPairs,Math.min(p.queuePairs,Math.max(0,p.displayed-1))) ||
        (p.source==='queue' && (p.displayed || p.errors))) return false;
    return (p.queuePairs?n(p.queueP95Us):p.queueP95Us===null) &&
        (p.screenPairs?n(p.screenP95Us)&&p.screenP95Us>0:p.screenP95Us===null);
}

function pacingDetails(item,p) {
    const ms=v=>Number.isSafeInteger(v)?(v/1000).toFixed(3)+' ms':'—';
    item('呈现调用 P95',ms(p.callP95Us));
    item('提交间隔 P95',ms(p.queueP95Us)+' · '+p.queuePairs+' 段');
    item('显示时间样本',p.source==='google'?String(p.displayed):'驱动未提供');
    if (p.screenPairs) item('显示间隔 P95',ms(p.screenP95Us)+' · '+p.screenPairs+' 段');
    if (p.redraws) item('窗口重绘',String(p.redraws));
    if (p.errors) item('显示时间查询失败',String(p.errors));
}

function validNgx(id,m,live=false) {
    if ('frameEvidence' in m && !validArchive(id,m.frameEvidence,live)) return false;
    const count=evaluationCount(id);
    if (m.evaluations!==count || m.resets!==1) return false;
    if (!live && id==='dlss' && !('mode' in m)) return !('pacing' in m || 'traceSha256' in m);
    if (typeof m.input!=='string'||!/^[1-9]\d{0,3}x[1-9]\d{0,3}$/.test(m.input)) return false;
    const modes={'dlss-balanced':'balanced','dlss-performance':'performance','dlss-ultra':'ultra-performance',
        dlaa:'dlaa','dlss-rr-dlaa':'dlaa'};
    const combined=id==='dlss-combined', adaptive=id==='dlss-adaptive';
    const latency=id==='reflex' || id==='reflex-boost' || combined;
    const dynamicFg=id==='dlss-dynamic-fg';
    const hud=id==='dlss-hud';
    if (hud) {
        const series=(values,low,high)=>Array.isArray(values) && values.length===3 &&
            values.every(v=>Number.isSafeInteger(v) && v>=low && v<=high);
        if (m.hudAlpha!==true) return false;
        if (live) {
            if (!series(m.hudPixels,1,1920*1080)) return false;
        } else if (!series(m.hudDraws,3,16384) ||
            !series(m.hudUploaded,0,16777216) || !m.hudUploaded[0]) return false;
    }
    const rr=combined || hud || adaptive || id==='dlss-rr' || id==='dlss-rr-dlaa' || dynamicFg || id==='dlss-dynamic-rr';
    const [w,h]=m.input.split('x').map(Number);
    if (m.mode!==(modes[id]||'quality') || m.rayReconstruction!==rr || w<480||w>1920||h<270||h>1080)
        return false;
    if (m.mode==='dlaa' && m.input!=='1920x1080') return false;
    if (count>3 && !validInputs(id,m)) return false;
    if (latency) {
        if (m.latencyFrames!==3) return false;
        if (('nvTiming' in m || id!=='reflex') && !validTimings(m.nvTiming)) return false;
        if (id==='reflex-boost' && !m.nvTiming.length) return false;
    }
    const fixed=(combined||dynamicFg||hud) ? 2 : id.startsWith('dlss-fg') ? +id.at(-1) : 0;
    let generated=0;
    if (adaptive) {
        const {factors,maximum,targetHz}=m;
        if (targetHz!==240 || !Number.isInteger(maximum) || maximum<2 || maximum>6 ||
            !Array.isArray(factors) || factors.length!==3 || factors[0]!==2 ||
            !factors.every(f=>Number.isInteger(f) && f>=1 && f<=maximum)) return false;
        generated=factors.reduce((sum,f,i)=>sum+(!i||factors[i-1]===1?0:f-1),0);
    } else if (fixed) {
        if (m.multiplier!==fixed) return false;
        generated=(count-1)*(fixed-1);
    }
    if ((adaptive||fixed) && m.generated!==generated) return false;
    if (('pacing' in m || (!live && 'traceSha256' in m)) &&
        !validPacing(m,latency||adaptive||fixed ? count+generated : 0)) return false;
    return !(latency||adaptive||fixed) || (m.presentation==='vulkan' && m.presented===count+generated);
}
