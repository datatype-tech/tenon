/** Classic scripts also work when an SDK copy is opened directly from disk. */
'use strict';
const TenonTrace = (() => {
    const numeric = n => Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER;
    const validId = n => numeric(n) && Number.isInteger(n);
    const text = s => typeof s === 'string' ? s.slice(0, 60) : '';
    const mib = n => numeric(n) ? n / 1048576 : undefined;
    const device = (gpu, scale) => {
        const units = n => numeric(n) ? n / scale : undefined;
        return {gpuTrace:units(gpu?.trace), gpuFill:units(gpu?.estimate ?? gpu?.fill),
            gpuPost:units(gpu?.resolve)};
    };
    const mips = m => ({tileCoverage:m?.coverage, mipBytes:mib(m?.bytes), mipBudget:mib(m?.budget), mipRoots:mib(m?.roots),
        mipRead:mib(m?.readBytes), mipUp:m?.promotions, mipDown:m?.drops, mipCount:m?.count,
        mipWaiting:m?.pending, mipErrors:m?.failed, mipLimited:m?.limited, mipStaged:mib(m?.staged),
        tileSampled:m?.feedbackBytes ? m.sampled : undefined, tilePrioritized:m?.feedbackBytes ? m.prioritized : undefined,
        tileFeedback:m?.feedbackBytes || undefined,
        tileIndex:m?.tableBytes || undefined, tileCount:m?.tableBytes ? m.tiles : undefined,
        tileWaiting:m?.tableBytes ? m.tilePending : undefined, tileLimited:m?.tableBytes ? m.tileLimited : undefined});
    const regions = r => ({regionBytes:mib(r?.bytes), regionBudget:mib(r?.budget), regionTotal:mib(r?.readBytes),
        regionReuse:r?.reused, regionSaved:mib(r?.reusedBytes),
        modelHits:r?.modelHits, modelSaved:mib(r?.modelSaved), modelBytes:mib(r?.modelBytes),
        modelBudget:mib(r?.modelBudget), modelMisses:r?.modelMisses, modelDrops:r?.modelDrops,
        reusedVertices:r?.reusedVertices,
        streamSources:r?.sources, streamRequests:r?.requested,
        streamResident:r?.resident, streamErrors:r?.prefetchErrors,
        regionEvictions:r?.evicted, regionPending:r?.pending,regionBlocks:r?.spent,
        regionEntities:r?.entities, regionDone:r?.done, regionCount:r?.total, regionPrepared:r?.prepared,
        regionHits:r?.hits, regionCancelled:r?.cancelled, regionFailed:r?.failed, regionTime:numeric(r?.prepareUs) ? r.prepareUs/1000 : undefined});
    const slots = p => ({gpuSlots:p?.active, gpuResident:p?.resident, gpuLimit:p?.budget,
        gpuBinding:mib(p?.binding), gpuFixed:mib(p?.fixed),
        heapBudget:p?.heapBudget>0 ? mib(p.heapBudget) : undefined,
        heapUsage:p?.heapBudget>0 ? mib(p.heapUsage) : undefined,
        gpuAllocated:p?.capacity, gpuHits:p?.hits, gpuEvicted:p?.evictions, vertexWrite:mib(p?.written)});
    const memory = b => ({buffers:mib(b?.total), used:mib(b?.used), texture:mib(b?.texture),
        textureSent:mib(b?.textureWritten), textureCopied:mib(b?.textureCopied),
        scene:mib(b?.scene), film:mib(b?.film), written:mib(b?.written)});
    const stages = {
        scene:'场景', bvh:'加速结构', trace:'光追', hud:'界面', pose:'姿态', submit:'场景提交',
        gi:'全局光照', water:'水体', atmosphere:'大气', weather:'天气', resolve:'重建',
        lens:'镜头', grade:'调色'
    };
    function web(s) {
        if (!validId(s?.frame) || !numeric(s.cpu) || !numeric(s.ms)) throw Error('网页采样记录不完整');
        const f=s.film, p=s.pages, b=p?.blocks||s.regions?.blocks||s.mips?.blocks;
        return {
            frame:s.frame, backend:text(s.renderer), host:s.cpu, interval:s.ms, tick:s.tick,
            deferred:s.deferred, wasm:mib(s.bytes), triangles:s.scene?.triangles, nodes:s.scene?.nodes,
            retainedTriangles:s.scene?.retainedTriangles,
            treeDepth:s.scene?.depth, leaf:s.scene?.leaf,
            rays:s.rays, width:f?.width, height:f?.height, aa:text(s.aa), filter:text(s.filter),
            pass:f?.coverage, passes:f?.passes, cached:f?.cached, tracking:f?.tracking,
            resident:p?.resident, total:p?.count, pending:p?.pending, decoded:mib(p?.bytes),
            budget:mib(p?.budget), reads:p?.reads, evicted:p?.evicted, requests:b?.requests, queued:b?.queued,
            received:mib(b?.received), blocks:b?.cached, active:b?.pending, failed:b?.failed,
            ...memory(s.buffers), ...slots(s.buffers?.pool), ...regions(s.regions), ...mips(s.mips), ...device(s.gpu, 1)
        };
    }
    function reconstruction(a) {
        if (!text(a.dlss)) return {};
        const jitter = Array.isArray(a.jitter) && a.jitter.length === 2 &&
            a.jitter.every(v=>Number.isFinite(v) && Math.abs(v) <= .5) ? a.jitter : undefined;
        return {dlss:text(a.dlss), rayReconstruction:a.rayReconstruction === true,
            dlssModel:text(a.dlssModel), dlssTarget:a.dlssTarget || undefined,
            dlssFrame:a.dlssFrame, dlssResets:a.dlssResets, dlssReset:a.dlssReset === true,
            dlssMs:a.dlssMs, dlssRows:a.rows, jitter, frameLimit:a.frameLimit,
            frameMultiplier:a.frameMultiplier, generated:a.generated, totalGenerated:a.totalGenerated,
            frameTarget:a.frameTarget || undefined, generationMs:a.generationMs};
    }
    function desktop(events) {
        const groups = new Map();
        for (const e of events) {
            if (e?.cat !== 'tenon' || e.ph !== 'X' || typeof e.name !== 'string' ||
                !Object.hasOwn(stages, e.name)) continue;
            const a = e.args, id = a?.frame;
            if (!validId(id) || !numeric(e.dur)) throw Error('桌面记录缺少有效的帧号或耗时');
            if (!groups.has(id)) groups.set(id, {frame:id, host:0, stages:{}, args:a});
            const row = groups.get(id);
            row.host += e.dur / 1000;
            row.stages[e.name] = (row.stages[e.name] || 0) + e.dur / 1000;
            if (e.name === 'trace') row.args = a;
        }
        return Array.from(groups.values(), ({frame, host, stages, args:a}) => ({
            frame, host, stages, backend:text(a.backend), triangles:a.triangles, nodes:a.nodes,
            retainedTriangles:a.retainedTriangles, presentation:text(a.presentation), reflex:text(a.reflex),
            treeDepth:a.depth, leaf:a.leaf,
            width:a.filmWidth, height:a.filmHeight, rays:a.rays, filter:text(a.filter), aa:text(a.aa),
            pass:a.pass, passes:a.passes, cached:a.cached, tracking:a.tracking,
            resident:a.pages ? a.resident : undefined, total:a.pages || undefined,
            pending:a.pages ? a.pending : undefined, decoded:a.pages ? mib(a.pageBytes) : undefined,
            reads:a.pages ? a.pageReads : undefined, evicted:a.pages ? a.pageEvictions : undefined,
            budget:a.pages ? mib(a.pageBudget) : undefined,
            ...reconstruction(a), ...memory(a.buffers), ...slots(a.pool), ...regions(a.regions), ...mips(a.mips), ...device(a.gpuUs, 1000)
        }));
    }
    function decode(raw) {
        const browser = Array.isArray(raw?.samples);
        let rows;
        if (browser && raw.version === 1) rows = raw.samples.map(web);
        else if (Array.isArray(raw?.traceEvents)) rows = desktop(raw.traceEvents);
        else throw Error('请选择 Tenon 网页导出的帧记录或桌面端 --trace 文件');
        if (!rows.length) throw Error('记录里没有 Tenon 帧');
        rows.sort((a, b) => a.frame - b.frame);
        const byId = new Map(rows.map(row => [row.frame, row]));
        if (byId.size !== rows.length) throw Error('帧号重复，请分开载入两次运行的记录');
        if (!browser) TenonTiming.attach(raw,byId);
        for (const row of rows) {
            if (validId(row.width) && validId(row.height) && row.width && row.height &&
                validId(row.width*row.height)) row.filmPixels=row.width*row.height;
        }
        const attach=(frame,script)=>{
            const row=byId.get(frame);
            if (!row || !validId(script?.tick) || typeof script.point!=='string' ||
                !script.values || typeof script.values!=='object' || Array.isArray(script.values)) return;
            (row.scripts??=[]).push(script);
        };
        if (browser && Array.isArray(raw.scripts)) for (const event of raw.scripts) attach(event?.frame,event);
        if (!browser) for (const e of raw.traceEvents)
            if (e?.cat==='tenon.script' && e.ph==='i') attach(e.args?.frame,e.args?.script);
        const pacing = browser ? undefined : TenonPacing.attach(raw,byId);
        return {browser, rows, byId, pacing};
    }
    /** Nearest rank. An absent timestamp must never count as a zero-duration dispatch. */
    function stats(rows, key) {
        const values = [];
        let peak = -1, index = -1, sum = 0;
        rows.forEach((row, i) => {
            const n = row?.[key];
            if (!numeric(n)) return;
            if (n > peak) { peak=n; index=i; }
            values.push(n);
            sum += n;
        });
        const count = values.length;
        if (!count) return null;
        values.sort((a, b) => a - b);
        return {count, peak, index, average:sum/count, p95:values[Math.ceil(count*.95)-1]};
    }
    const metrics = {
        host:['主机耗时','ms'], interval:['绘制间隔','ms'], gpuTrace:['设备光追','ms'],
        gpuFill:['缺失像素重建','ms'], gpuPost:['设备后处理','ms'], triangles:['三角形',''],
        retainedTriangles:['复用三角形',''],
        nodes:['BVH 节点',''], treeDepth:['BVH 深度',''], leaf:['最大叶节点','面'],
        queued:['排队请求','块'], active:['下载中','块'], resident:['已加载页','页'], decoded:['页缓存','MiB'], received:['累计下载','MiB'],
        textureSent:['贴图上传','MiB'],textureCopied:['贴图设备复制','MiB'],
        buffers:['计算缓冲','MiB'], written:['主机写入','MiB'], wasm:['Wasm 内存','MiB'],
        gpuSlots:['活跃几何块','块'], gpuHits:['复用几何块','块'], gpuEvicted:['淘汰几何块','块'],
        gpuLimit:['几何槽位上限','块'], gpuAllocated:['已分配槽位','块'],
        gpuFixed:['池外缓冲','MiB'], gpuBinding:['单缓冲上限','MiB'],
        heapUsage:['驱动估计用量','MiB'], heapBudget:['驱动预算','MiB'],
        mipBytes:['贴图驻留','MiB'], mipBudget:['贴图预算','MiB'], mipRead:['贴图累计读取','MiB'],
        mipUp:['累计升级','块或级'], mipDown:['累计回收','块或级'], mipErrors:['损坏贴图数据','块或级'],
        tileSampled:['采样瓦片','块'], tilePrioritized:['优先瓦片','块'], tileFeedback:['反馈位图','B'],
        tileCount:['驻留瓦片','块'], tileWaiting:['等待瓦片','块'], tileLimited:['受限瓦片','块'],
        regionReuse:['跨区复用纹理','次'],regionSaved:['累计复用纹理','MiB'],
        modelHits:['模型命中','次'],modelSaved:['累计复用模型','MiB'],modelBytes:['已解码模型','MiB'],
        modelBudget:['模型缓存上限','MiB'],modelMisses:['模型未命中','次'],modelDrops:['模型回收','次'],
        reusedVertices:['复用属性的顶点','个'],
        streamSources:['流送来源','个'], streamRequests:['请求区域','个'],
        streamResident:['已缓存区域','个'], streamErrors:['预取失败','次'],
        vertexWrite:['顶点写入','MiB'], regionTime:['场景准备','ms'], regionBytes:['区域缓存','MiB'], regionTotal:['区域累计读取','MiB'],
        dlssFrame:['DLSS 真实帧',''], dlssMs:['DLSS 帧间隔','ms'], dlssTarget:['动态分辨率目标','FPS'],
        frameLimit:['帧生成倍数上限','×'], frameMultiplier:['选定倍数','×'], generated:['本次插帧',''],
        totalGenerated:['累计插帧',''], generationMs:['插帧调用耗时','ms'], frameTarget:['呈现目标','FPS'],
        dlssRows:['DLSS 输入高度','px'], dlssResets:['DLSS 历史累计重置',''],
        rays:['射线宽度','px'], width:['采样宽度','px'], height:['采样高度','px'],
        filmPixels:['采样像素数','px'], ...TenonTiming.metrics, ...TenonPacing.metrics
    };
    function csv(rows) {
        const keys = Object.keys(metrics);
        const labels = keys.map(key => key + (['ms','MiB'].includes(metrics[key][1]) ? '_'+metrics[key][1] : ''));
        const plain = value => numeric(value) ? String(value) : '';
        const values = rows.map(r => [r.frame, ...keys.map(key=>plain(r[key]))].join(','));
        return ['frame,'+labels.join(','), ...values].join('\r\n') + '\r\n';
    }
    return {decode, stats, metrics, stages, numeric, csv};
})();
