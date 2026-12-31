'use strict';
const $ = id => document.getElementById(id);
let records = JSON.parse($('records').textContent);
const statusText = {pass:'通过',fail:'失败',blocked:'待验',absent:'未采集'};
const rows = [
    ['cpu','CPU 参考图','连续三帧核对颜色、实体、运动向量和深度。'],
    ['linux','Linux 客户端','在 Linux 运行桌面轻量版，比较 24 步的录制和回放截图。'],
    ['linux-gpu','Linux 显卡','要求同一回放中至少四帧 Vulkan Compute 运行在独显或集显。'],
    ['windows','Windows 客户端','在原生 Windows 中用同一个游戏进行录制和回放。'],
    ['windows-gpu','Windows 显卡','在原生 Windows 运行器上使用显卡驱动完成计算光追。'],
    ['rtx','NVIDIA 光追','要求物理 NVIDIA 设备通过 Vulkan KHR 光追和 CPU 参考图对照。'],
    ...ngxRows, ...liveRows,
    ['webgpu','WebGPU','在硬件适配器上完成至少 8 帧，确认设备与画面。'],
    ['android','Android 浏览器','在 Android 真机打开网页，确认 WebGPU、横竖屏切换和触控。'],
    ['touch','触屏','在实体触屏上拖动游戏画面，确认游戏收到触摸输入。'],
    ['playstation','PS 手柄','检测到 PlayStation 手柄的按键、摇杆和断开重连，游戏收到输入。'],
    ['audio','左右声道','在实体设备上确认游戏声音和左右声道试听顺序。'],
    ['emulated','兼容环境','兼容环境的 Windows 录制检查单独列出。'],
    ['emulated-gpu','兼容环境 GPU','只记录计算路径的执行结果。物理显卡验收需原生系统。'],
    ['devices','设备清单','引擎列出的本次运行设备和后端。']
];
const el = (tag,text,cls) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    node.className = cls || '';
    return node;
};
const metrics = {sha256:'输出 SHA-256',image:'截图 SHA-256',frames:'绘制帧',recording:'录制 SHA-256',
    platform:'系统', vendor:'设备厂商', hudPixels:'逐帧界面覆盖像素',
    liveModuleSha256:'模块 SHA-256', clientSha256:'客户端 SHA-256', traceSha256:'追踪 SHA-256',
    deviceType:'Vulkan 设备类型',computeVerified:'计算光追回放',offlineAudioFrames:'离线音频帧',
    mode:'渲染档位',input:'内部尺寸',presentation:'窗口路径',multiplier:'倍率',generated:'生成帧',presented:'交换链呈现帧',
    minimum:'输入尺寸下限',inputs:'逐帧输入',targetFps:'实际渲染目标（帧/秒）',
    hudAlpha:'设备 R8 透明度',hudDraws:'逐帧界面指令',hudUploaded:'逐帧界面上传字节',
    factors:'逐帧倍率',maximum:'设备倍率上限',targetHz:'目标 Hz',
    latencyFrames:'延迟标记帧',rayReconstruction:'光线重建',evaluations:'重建帧',resets:'重置次数',confirmed:'实机确认',automated:'浏览器自动化',
    adapter:'适配器',renderer:'渲染器',completed:'完成帧',switched:'方向切换',distance:'滑动距离 · CSS 像素'};
let filter = 'all', selected = '', column = 0;
const cell = (r,id) => r.tests.find(t => t.id===id);
function builds(last) {
    const select = $('release');
    const options = [...new Set(records.map(r=>r.build))];
    select.replaceChildren(...options.map(name=>new Option(name,name)));
    select.hidden = !options.length;
    if (last) select.value = last;
    selected = ''; column = 0; filter = 'all'; render();
}
function inspect(row,r,t) {
    const status = t?.status || 'absent';
    $('index').textContent = String(rows.indexOf(row)+1).padStart(2,'0')+' / '+rows.length;
    $('title').textContent = row[1];
    $('badge').className = 'dot '+status;
    $('badge').textContent = statusText[status];
    $('result').textContent = t?.detail || '这台设备还没有该项的记录。';
    $('metrics').replaceChildren();
    const item = (k,v) => $('metrics').append(el('dt',k),el('dd',v));
    if (r) {
        item('运行环境',r.system);item('采集时间',new Date(r.time).toLocaleString());
        if (/^(linux|windows|emulated)(-gpu)?$/.test(row[0]) && t)
            item('采集档位',r.clientProfile==='full-hd' ? '原生 1920 × 1080 · TAA · 高' : '快速 320 × 180');
        for (const [k,v] of Object.entries(t?.metrics || {})) {
            if (k==='ngxCapabilities' && v) capabilityDetails(item,v);
            else if (k==='nvTiming') timingDetails(item,v);
            else if (k==='pacing' && v) pacingDetails(item,v);
            else if (k==='frameEvidence') archiveDetails(item,row[0],v);
            else if (k==='inputs' && Array.isArray(v))
                v.forEach((size,i)=>{if (!i || size!==v[i-1]) item('第 '+(i+1)+' 帧起',size);});
            else item(metrics[k] ?? k, typeof v==='boolean' ? (v?'是':'否') : String(v));
        }
    }
    $('hint').textContent = row[2];
}
function render() {
    const runs = records.filter(r=>r.build===$('release').value);
    const results = rows.filter(([id]) => !['devices','emulated','emulated-gpu'].includes(id) ||
        runs.some(r=>cell(r,id))).map(row => {
            const flags = runs.map(r=>cell(r,row[0])?.status);
            return {row,status:flags.includes('fail')?'fail':flags.includes('pass')?'pass':'blocked'};
        });
    const columns = runs.length ? runs : [null];
    $('summary').replaceChildren();
    for (const key of ['all','pass','blocked','fail']) {
        const count = results.filter(v=>key==='all' || v.status===key).length;
        const button = el('button',key==='all'?'全部':statusText[key],key);
        button.setAttribute('aria-pressed',filter===key);
        button.append(el('b',count));
        button.onclick = () => {filter=key;selected='';render();};
        $('summary').append(button);
    }
    const header = el('tr');
    header.append(el('th','检查项目'));
    columns.forEach((r,i) => {
        const th = el('th');
        if (!r) th.textContent = '等待导入';
        else {
            th.title = r.system;
            const label=cell(r,'emulated')?'Wine':cell(r,'webgpu')?r.system:r.system.split(' ')[0];
            th.append(el('span',(i+1)+' · '+label),el('small',new Date(r.time).toLocaleDateString('zh-CN')));
        }
        header.append(th);
    });
    $('heads').replaceChildren(header);
    const body = $('body');
    body.replaceChildren();
    const visible = results.filter(r=>filter==='all'||filter===r.status);
    if (!visible.length) {
        const tr = el('tr'), td = el('td','暂时没有符合筛选的项目。');
        td.colSpan=columns.length+1;tr.append(td);body.append(tr);
    }
    if (!visible.some(v=>v.row[0]===selected) && visible.length) {
        const key = visible[0].row[0];
        selected = key;
        column = Math.max(0, runs.findIndex(r=>!!cell(r,key)));
    }
    document.querySelector('aside').hidden = !visible.length;
    for (const {row} of visible) {
        const [id,name] = row;
        const tr = el('tr'); tr.append(el('th',name));
        columns.forEach((r,i)=>{
            const t = r && cell(r,id), value=t?.status || 'absent';
            const b=el('button',statusText[value],'dot '+value);
            b.setAttribute('aria-label',name+' · '+(i+1)+' · '+statusText[value]);
            const active = selected===id && i===column;
            b.setAttribute('aria-pressed',active);
            if (active) inspect(row,r,t);
            b.onclick = () => {
                selected=id;column=i;
                body.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed',false);
                b.setAttribute('aria-pressed',true);inspect(row,r,t);
            };
            const td=el('td');td.append(b);tr.append(td);
        });
        body.append(tr);
    }
}
function coherent(t, r) {
    if ('frameEvidence' in t.metrics && (t.status!=='pass' || ![...ngxRows,...liveRows].some(row=>row[0]===t.id))) return false;
    if (t.status!=='pass') return true;
    const m=t.metrics;
    const passed = id => cell(r,id)?.status==='pass';
    const digest = v => typeof v==='string' && /^[a-f0-9]{64}$/.test(v);
    if (t.id==='cpu'||t.id==='rtx') {
        const marks = t.id==='cpu' ? ['CPU | CPU (vendor 0,','software'] :
            ['Vulkan RT | NVIDIA (vendor 4318,','physical GPU'];
        return [...marks,'3 frames 96x56','Tenon verify PASS'].every(word=>t.detail.includes(word));
    }
    if (['windows','linux','emulated'].includes(t.id))
        return digest(m.image) && digest(m.recording) && m.frames===4 && [0,19200].includes(m.offlineAudioFrames);
    if (t.id==='emulated-gpu') return false;
    if (['windows-gpu','linux-gpu'].includes(t.id))
        return passed(t.id.slice(0,-4)) && [1,2].includes(m.deviceType) && m.computeVerified===true &&
            m.frames===4 && digest(m.sha256);
    if (t.id.startsWith('live-')) return validLive(t.id,m,r.sha256,passed,digest);
    if (/^(dlss|dlaa|reflex)/.test(t.id)) {
        if (!passed('rtx')||!digest(m.sha256))return false;
        return validNgx(t.id,m);
    }
    if (!['android','touch','playstation','audio','webgpu'].includes(t.id)) return true;
    if (m.automated!==false || m.confirmed!==true || m.ready!==true) return false;
    if (t.id==='playstation') return [m.paired,m.axis,m.button,m.returned,m.padUsed].every(v=>v===true);
    if (t.id==='audio') return m.channels===true && m.output===true;
    const touch=Number.isInteger(m.distance) && m.distance>=24;
    if (t.id==='touch') return touch;
    if (t.id==='android' && (!touch||m.switched!==true)) return false;
    return m.renderer==='webgpu' && m.adapter==='device' && Number.isInteger(m.completed) && m.completed>=8;
}
async function load(files) {
    try {
        if (records.length+files.length>64) throw Error('最多同时对照 64 份记录。');
        const list = [];
        for (const file of files) {
            if (file.size>131072) throw Error('记录超过 128 KiB。');
            const r = JSON.parse(await file.text());
            if (r?.schema!=='tenon.hardware/1' || ![r.build,r.system,r.time].every(s=>typeof s==='string'&&s&&[...s].length<=160) ||
                (r.clientProfile!==undefined && !['quick','full-hd'].includes(r.clientProfile)) ||
                !Number.isFinite(Date.parse(r.time)) || !Array.isArray(r.tests) || !r.tests.length ||
                new Set(r.tests.map(t=>t?.id)).size!==r.tests.length ||
                !r.tests.every(t=>t && rows.some(row=>row[0]===t.id) && ['pass','fail','blocked'].includes(t.status) &&
                typeof t.detail==='string' && t.metrics && typeof t.metrics==='object' && !Array.isArray(t.metrics) && coherent(t,r)))
                throw Error('请载入 Tenon 设备验收记录。');
            list.push(r);
        }
        $('error').hidden=true;records.push(...list);builds(list.at(-1)?.build);
    } catch (err) { $('error').textContent=err.message; $('error').hidden=false; }
}
$('save').onclick=()=>{
    const tree = document.documentElement.cloneNode(true);
    for (const id of ['summary','error','heads','body','metrics','release','result']) tree.querySelector('#'+id).replaceChildren();
    tree.querySelector('#records').textContent=JSON.stringify(records).replace(/</g,'\\u003c');
    const url=URL.createObjectURL(new Blob(['<!doctype html>',tree.outerHTML],{type:'text/html'}));
    const link=el('a');link.href=url;link.download='Tenon-Matrix.html';link.click();
    setTimeout(()=>URL.revokeObjectURL(url),10000);
};
$('files').onchange=async e=>{await load(e.target.files); e.target.value='';};
$('add').onclick=()=>$('files').click();
$('release').onchange=()=>{selected='';render();};
window.ondragover=e=>e.preventDefault();
window.ondrop=e=>{e.preventDefault();load(e.dataTransfer.files);};
builds();
