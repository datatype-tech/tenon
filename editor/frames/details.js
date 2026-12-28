'use strict';
const TenonDetails = (() => {
    const {metrics, stages, numeric} = TenonTrace;
    const el = (tag, value) => {
        const node = document.createElement(tag);
        if (value !== undefined) node.textContent = value;
        return node;
    };
    const digits = new Intl.NumberFormat('zh-CN', {maximumFractionDigits:2});
    function format(value, unit='') {
        if (!numeric(value)) return '—';
        const number = value > 0 && value < .01 ? '<0.01' : digits.format(value);
        return unit ? number + ' ' + unit : number;
    }
    function summary(key, primary, other) {
        const root = document.getElementById('summary');
        root.replaceChildren();
        for (const [field, label] of [['average','平均值'], ['p95','P95'], ['peak','峰值'], ['count','有效帧']]) {
            const box = el('div');
            const unit = field === 'count' ? '' : metrics[key][1];
            box.append(el('small', label), el('b', format(primary[field],unit)));
            if (other) box.append(el('em', format(other[field],unit)));
            root.append(box);
        }
    }
    function show(row, reference) {
        TenonTiles.show(row);
        const root = document.getElementById('details');
        root.replaceChildren();
        function card(label, values) {
            const box = el('article'), list = el('dl');
            for (const [name,value] of values) {
                if (value === undefined || value === '') continue;
                list.append(el('dt',name),el('dd',value));
            }
            if (!list.childElementCount) return;
            box.append(el('h3',label),list);
            root.append(box);
        }
        const n = (key, unit) => numeric(row[key]) ? format(row[key],unit) : undefined;
        if (row.scripts?.length) {
            const script=row.scripts.find(entry=>entry.break)||row.scripts.at(-1);
            const point=script.point+'  #'+script.tick;
            const place=typeof script.file==='string'?script.file+(script.line?':'+script.line:''):'';
            card((script.break?'断点 · ':'观察 · ')+point,[
                ['位置',place],['本帧命中',String(row.scripts.length)],
                ...Object.entries(script.values).slice(0,24).map(([k,v])=>[k,JSON.stringify(v)])
            ]);
        }
        const deviceNames = {webgpu:'WebGPU', 'wasm-rt':'Wasm RT', compute:'Vulkan Compute',
            vulkan:'Vulkan RT',cpu:'CPU'};
        const backend = Object.hasOwn(deviceNames,row.backend) ? deviceNames[row.backend] : row.backend;
        card('场景 · ' + (backend || '未知后端'), [
            ['三角形', n('triangles')], ['复用三角形', n('retainedTriangles')], ['BVH 节点', n('nodes')],
            ['BVH 深度',n('treeDepth')], ['最大叶节点',n('leaf','面')],
            ['场景像素', numeric(row.width) && numeric(row.height) ? row.width+' × '+row.height : undefined],
            ['射线宽度', n('rays','px')], ['抗锯齿',row.aa?.toUpperCase()],
            ['采样进度', numeric(row.pass) && numeric(row.passes) ? row.pass+' / '+row.passes : undefined],
            ['历史', row.tracking ? '重投影' : row.cached ? '命中缓存' : undefined],
            ['逻辑步', n('tick')], ['未绘制步数', n('deferred')]
        ]);
        const stageRows = Object.entries(row.stages ?? {}).map(([key,value])=>[stages[key],format(value,'ms')]);
        card('计时', [
            ['绘制间隔',n('interval','ms')], ['主机耗时',n('host','ms')], ...stageRows,
            ['设备光追',n('gpuTrace','ms')], ['设备重建',n('gpuFill','ms')], ['设备后处理',n('gpuPost','ms')]
        ]);
        card('内存与传输', [
            ['Wasm 内存',n('wasm','MiB')], ['计算缓冲',n('buffers','MiB')], ['有效数据',n('used','MiB')],
            ['场景',n('scene','MiB')], ['贴图',n('texture','MiB')], ['画面',n('film','MiB')],
            ['贴图上传',n('textureSent','MiB')], ['贴图设备复制',n('textureCopied','MiB')],
            ['本帧主机写入',numeric(row.written) ? format(row.written*1024,'KiB') : undefined]
        ]);
        card('贴图流送', [
            ['贴图数量',n('mipCount')], ['驻留用量',n('mipBytes','MiB')], ['预算',n('mipBudget','MiB')],
            ['常驻低清层',n('mipRoots','MiB')], ['已暂存',n('mipStaged','MiB')], ['累计读取',n('mipRead','MiB')],
            ['累计升级',n('mipUp')], ['累计回收',n('mipDown')], ['等待加载',n('mipWaiting')],
            ['预算受限',n('mipLimited')], ['读取失败',n('mipErrors')],
            ['页表字节',n('tileIndex')], ['驻留瓦片',n('tileCount')],
            ['瓦片待加载',n('tileWaiting')], ['瓦片受限',n('tileLimited')]
        ]);
        card('网格分页', [
            ['已加载页', numeric(row.resident) ? n('resident')+' / '+format(row.total) : undefined],
            ['等待读取',n('pending')], ['已读页',n('reads')], ['已淘汰',n('evicted')],
            ['解码缓存',n('decoded','MiB')], ['缓存预算',n('budget','MiB')]
        ]);
        card('显存中的分页几何', [
            ['活跃块',n('gpuSlots')], ['驻留块',n('gpuResident')], ['已分配槽位',n('gpuAllocated')],
            ['槽位上限',n('gpuLimit')], ['本帧复用',n('gpuHits')], ['本帧淘汰',n('gpuEvicted')],
            ['单缓冲上限',n('gpuBinding','MiB')], ['池外缓冲',n('gpuFixed','MiB')],
            ['驱动估计用量',n('heapUsage','MiB')], ['驱动预算',n('heapBudget','MiB')],
            ['顶点缓冲写入',numeric(row.vertexWrite) ? format(row.vertexWrite*1024,'KiB') : undefined]
        ]);
        card('区域流送', [
            ['编码缓存',n('regionBytes','MiB')], ['预算',n('regionBudget','MiB')], ['本轮请求块',n('regionBlocks')],
            ['等待读取',n('regionPending')], ['已淘汰',n('regionEvictions')], ['累计读取',n('regionTotal','MiB')],
            ['复用贴图',n('regionReuse','次')], ['累计复用',n('regionSaved','MiB')],
            ['已解码模型',n('modelBytes','MiB')], ['模型预算',n('modelBudget','MiB')], ['模型命中',n('modelHits','次')],
            ['未命中',n('modelMisses','次')], ['回收模型',n('modelDrops','次')],
            ['复用顶点',n('reusedVertices','个')], ['累计模型',n('modelSaved','MiB')],
            ['本轮实体',n('regionEntities')], ['已准备实体',n('regionDone')], ['声明数',n('regionCount')],
            ['场景准备',n('regionTime','ms')], ['候选已就绪',n('regionPrepared')], ['直接切换',n('regionHits')],
            ['取消准备',n('regionCancelled')], ['准备失败',n('regionFailed')]
        ]);
        card('资源传输', [
            ['已请求块',n('requests')], ['已缓存块',n('blocks')], ['正在请求',n('active')], ['排队中',n('queued')],
            ['请求失败',n('failed')], ['累计接收',n('received','MiB')]
        ]);
        if (reference) {
            const values = Object.entries(metrics).filter(([key]) => numeric(reference[key]));
            card('对照 · #' + reference.frame, values.map(([key,[label,unit]]) => [label,format(reference[key],unit)]));
        }
    }
    return {show, summary, format};
})();
