'use strict';

/** Optional driver counters stay separate from the measured timing and the pass decision. */
function memoryNote(key,memory) {
    const estimate=key==='fg';
    if (!memory || memory.kind!==(estimate?'estimated':'allocated')) return '';
    const label=estimate?'估算显存':'已分配显存（含缓存）';
    const {bytes,queryError}=memory;
    if (queryError==null && Number.isSafeInteger(bytes) && bytes>=0)
        return label+' '+(bytes/1048576).toFixed(2)+' MiB';
    if (bytes===null && typeof queryError==='string' && /^0x[0-9a-f]{8}$/i.test(queryError) && Number(queryError))
        return label+'未知 · 查询 '+queryError;
    return '';
}

function capabilityDetails(item,report) {
    for (const [key,label] of [['sr','超分 / DLAA'],['rr','光线重建'],['fg','帧生成']]) {
        const v = report[key];
        if (!v) continue;
        const lines = [v.available===true?'可用':v.available===false?'不可用':'未知'];
        if (v.needsDriverUpdate===true) lines.push('请更新 NVIDIA 驱动');
        if (typeof v.minimumDriver==='string') lines.push('最低版本 '+v.minimumDriver);
        if (typeof v.queryError==='string') lines.push('查询 '+v.queryError);
        else if (v.available===false && typeof v.initialization==='string') lines.push('初始化 '+v.initialization);
        const extra = v.available===true && memoryNote(key,v.memory);
        if (extra) lines.push(extra);
        item('驱动 · '+label,lines.join(' · '));
    }
}
