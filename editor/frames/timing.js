'use strict';

/** Resolve delayed GPU timestamps by the frame or present ID that produced the work. */
const TenonTiming = (() => {
    const stages = {
        build:['gpuBuild','加速结构构建'], texture:['gpuTexture','贴图迁移'],
        filter:['gpuFilter','降噪'], guides:['gpuGuides','引导图传输'], input:['gpuInput','重建输入'],
        sr:['gpuSR','DLSS 超分辨率或 DLAA'], rr:['gpuRR','DLSS 光线重建'],
        hud:['gpuHud','GPU 界面合成'],
        tone:['gpuTone','GPU 色调映射'], download:['gpuDownload','重建回读'], generation:['gpuGeneration','DLSS 帧生成'],
        blit:['gpuBlit','显示复制']
    };
    const counters = {
        tiles:['gpuTiles','光追分块','块'], evaluations:['gpuEvaluations','帧生成调用','次'],
        blits:['gpuBlits','显示复制次数','次'], batches:['gpuBatches','光追队列提交','次'],
        filmReadBytes:['gpuFilmRead','原始帧回读','MiB'],
        hudUploadBytes:['gpuHudUpload','界面绘制列表上传','MiB'],
        outputReadBytes:['gpuOutputRead','重建输出回读','MiB'],
        inputUploadBytes:['gpuInputUpload','重建输入上传','MiB']
    };
    const invocations = {
        compute:['gpuComputeThreads','计算光追着色器调用','次'],
        filter:['gpuFilterThreads','空间降噪着色器调用','次']
    };
    const geometry = {
        instances:['rtInstances','场景实例','个'], built:['rtBuilt','构建或更新底层结构','个'],
        reused:['rtReused','复用实例','个'], builtFaces:['rtBuiltFaces','构建或更新三角形','面'],
        reusedFaces:['rtReusedFaces','复用三角形','面'], evicted:['rtEvicted','淘汰底层结构','个'],
        inactiveBytes:['rtInactive','离场缓存','MiB'], retainedTop:['rtTop','复用顶层结构','次'],
        grouped:['rtGrouped','使用分组','次'], refit:['rtRefit','原位更新','次']
    };
    const pipelines = {
        created:['pipelineCount','启动时创建','条'],valid:['pipelineValid','有驱动反馈','条'],
        loaded:['pipelineBytes','启动缓存读入','MiB'],hits:['pipelineHits','应用缓存命中','条'],
        ns:['pipelineTime','已测创建时间','ms']
    };
    const latency = {
        simUs:['nvSim','模拟'], submitUs:['nvSubmit','提交'], gpuUs:['nvGpu','驱动报告的 GPU 渲染'],
        inputToGpuUs:['nvInput','输入采样至 GPU 完成'], driverUs:['nvDriver','驱动'],
        queueUs:['nvQueue','系统渲染队列'], presentUs:['nvPresentTime','呈现']
    };
    const metrics = {};
    for(const [id,label,unit] of [...Object.values(stages),...Object.values(counters),...Object.values(invocations),...Object.values(pipelines),...Object.values(geometry),...Object.values(latency)])
        metrics[id] = [label,unit || 'ms'];
    const valid = n => Number.isSafeInteger(n) && n >= 0;
    const validId = n => valid(n) && n > 0;
    function device(row, times) {
        if (!row || !times || typeof times !== 'object') return;
        for(const [name,[key]] of Object.entries(stages))
            if(valid(times[name]))row[key]=(row[key] || 0)+times[name]/1000;
        for(const [name,[key,,unit]] of Object.entries(counters))
            if(valid(times[name]))row[key]=(row[key] || 0)+times[name]/(unit==='MiB'?1048576:1);
    }
    function structures(row,g) {
        if(!g || !validId(g.instances) || typeof g.retainedTop!=='boolean')return;
        const {retainedTop,grouped,refit}=g;
        if(typeof grouped!=='boolean'||typeof refit!=='boolean'||(refit&&(grouped||g.built!==1)))return;
        const fields=['instances','built','reused','builtFaces','reusedFaces','evicted','inactiveBytes'];
        if(!fields.every(name=>valid(g[name])))return;
        if(g.instances!==g.built+g.reused || (retainedTop && g.built))return;
        for(const [name,[key,,unit]] of Object.entries(geometry))
            row[key]=Number(g[name])/(unit==='MiB'?1048576:1);
    }
    function startup(row,p) {
        if(!validId(p?.created)||!valid(p.valid)||p.valid>p.created||!valid(p.loaded))return;
        row.pipelineCount=p.created;
        row.pipelineValid=p.valid;
        row.pipelineBytes=p.loaded/1048576;
        if(!p.valid||!valid(p.hits)||p.hits>p.valid||!valid(p.ns))return;
        row.pipelineHits=p.hits;
        row.pipelineTime=p.ns/1e6;
    }
    function attach(doc,frames) {
        const ids = new Map(), samples = new Map();
        function collect(args){
            const display=args?.displayGpu;
            if(display)device(frames.get(display.frame),display.gpuUs);
            if(!Array.isArray(args?.nvTiming))return;
            for(const r of args.nvTiming) {
                if (!validId(r?.id) || ![r.simUs,r.submitUs,r.gpuUs,r.inputToGpuUs].every(valid) ||
                    r.inputToGpuUs < r.gpuUs || samples.has(r.id)) continue;
                samples.set(r.id,r);
            }
        }
        for(const e of doc.traceEvents){
            if(e?.cat!=='tenon'||e.ph!=='X')continue;
            const a=e.args, row=frames.get(a?.frame);
            if(!row||!Object.hasOwn(row.stages,e.name))continue;
            device(row,a.gpuUs);
            if(e.name==='trace'){
                startup(row,a.pipelines);
                structures(row,a.geometry);
            }
            if(e.name==='trace')for(const [name,[key]] of Object.entries(invocations)){
                const count=a.gpuInvocations?.[name]
                if(valid(count))row[key]=count
            }
            collect(a);
            if(e.name==='trace'&&validId(a.nvPresent)){
                row.nvId=a.nvPresent;
                ids.set(a.nvPresent,ids.has(a.nvPresent)?null:row);
            }
        }
        collect(doc);
        for (const [id,r] of samples) {
            const row=ids.get(id);
            if (!row) continue;
            for(const [name,[key]] of Object.entries(latency))
                if(valid(r[name]))row[key]=r[name]/1000;
        }
    }
    const fields=group=>Object.values(group).map(([key])=>key);
    return {attach,metrics,device:[...fields(stages),...fields(counters),...fields(invocations)],latency:fields(latency),pipelines:fields(pipelines),geometry:fields(geometry)};
})();
