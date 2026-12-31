'use strict';
(() => {
    const get = id => document.getElementById(id);
    const {decode, stats, metrics, numeric, csv} = TenonTrace;
    const {show, summary, format} = TenonDetails;
    const input = get('files'), metric = get('metric'), skip = get('skip');
    const plot = tenonTimeline(get('plot'), select);
    let primary, reference, rows, other, index, peak, comparing = false, serial = 0;
    function select(i) {
        index = Math.max(0, Math.min(i, rows.length-1));
        const row = rows[index], key = metric.value;
        const title = '#' + row.frame + ' · ' + format(row[key],metrics[key][1]);
        get('frame').textContent = title;
        get('previous').disabled = get('first').disabled = index === 0;
        get('next').disabled = get('last').disabled = index === rows.length-1;
        plot.focus(index,title);
        TenonPacingView.focus(row);
        show(row, other?.[index]);
    }
    function refresh(reset=false, initial) {
        const source = primary.rows;
        skip.max = source.length-1;
        const start = Math.max(0, Math.min(+skip.max, Math.floor(Number(skip.value) || 0)));
        skip.value = start;
        rows = source.slice(start);
        /** Frame IDs start at 1 in Web, 0 on desktop. Keep the original ordinal
         * even for the inspector's rolling window of the last 240 frames. */
        const offset = reference ? Number(reference.browser) - Number(primary.browser) : 0;
        other = reference && rows.map(r => reference.byId.get(r.frame+offset));
        const prior = initial ?? metric.value;
        metric.replaceChildren();
        for (const [key, [label]] of Object.entries(metrics)) {
            if (rows.some(r => numeric(r[key]))) metric.add(new Option(label, key));
        }
        if ([...metric.options].some(o => o.value === prior)) metric.value = prior;
        const key = metric.value;
        const a = stats(rows,key), b = other && stats(other,key);
        summary(key,a,b);
        peak = a.index;
        index = reset ? peak : Math.min(index,rows.length-1);
        plot.draw(rows, other, key, Math.max(a.peak, b?.peak || 0), index);
        TenonPacingView.report(rows,primary.pacing,select);
        select(index);
        const note = [primary.browser ?
            '网页主机耗时含提交命令。绘制间隔含排队和等待，首个采样或恢复后的首帧以主机耗时代替。' :
            '桌面主机耗时为所记录阶段之和，含同步与回读，未计入窗口显示。'];
        if (reference) {
            note.push('按绘制序号对齐。网页编号从 1 开始，桌面编号从 0 开始。');
            note.push(b ? '青色统计仅计入对照中对齐且有效的样本。' : '对照中没有对齐且有效的采样。');
            if (primary.browser !== reference.browser) note.push('网页与桌面的主机计时范围不同。');
        }
        note.push('GPU 时间可能重叠。计算缓冲只统计引擎分配的缓冲区。');
        get('note').textContent = note.join('');
    }
    function open(current, compare, initial) {
        ++serial;
        TenonTileUsers.reset();
        primary = current;
        reference = compare;
        get('alert').hidden = get('empty').hidden = true;
        get('report').hidden = get('actions').hidden = false;
        get('name').textContent = primary.name;
        get('origin').textContent = (primary.browser ? '网页' : '桌面') + ' · '+primary.rows.length+' 帧';
        get('second').hidden = !reference;
        get('other-name').textContent = reference?.name ?? '';
        get('reference').textContent = reference ? '更换对照' : '添加对照';
        skip.value = 0;
        refresh(true,initial);
    }
    function message(error) {
        get('alert').textContent = error;
        get('alert').hidden = false;
    }
    async function read(file) {
        if (file.size > 64 * 1048576) throw Error('单份文件请控制在 64 MiB 以内');
        const raw = await file.text();
        let content;
        try { content = JSON.parse(raw); }
        catch { throw Error('无法解析 JSON，请检查记录是否完整'); }
        return {...decode(content), name:file.name};
    }
    async function load(files, compare) {
        const request = ++serial;
        if (!files.length) return;
        if (files.length > (compare ? 1 : 2)) return message(compare ? '请选择一份对照记录' : '一次最多打开两份记录');
        try {
            const a = await read(files[0]);
            const b = files[1] && await read(files[1]);
            if (serial !== request) return;
            if (compare && primary) open(primary,a);
            else open(a,b);
        } catch (e) {
            if (serial === request) message(e.message);
        }
    }
    function choose(compare) {
        comparing = compare;
        input.multiple = !compare;
        input.value = '';
        input.click();
    }
    get('browse').onclick = get('open').onclick = () => choose(false);
    get('reference').onclick = () => choose(true);
    input.onchange = () => load(Array.from(input.files),comparing);
    window.ondragover = e => e.preventDefault();
    window.ondrop = e => { e.preventDefault(); load(Array.from(e.dataTransfer.files),false); };
    get('remove').onclick = () => open(primary);
    get('swap').onclick = () => open(reference, primary);
    metric.onchange = () => refresh();
    skip.onchange = () => refresh(true);
    get('first').onclick = () => select(0);
    get('last').onclick = () => select(rows.length-1);
    get('peak').onclick = () => select(peak);
    get('previous').onclick = () => select(index-1);
    get('next').onclick = () => select(index+1);
    get('csv').onclick = () => {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([csv(rows)], {type:'text/csv;charset=utf-8'}));
        link.download = 'tenon-frames.csv';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 5000);
    };
    const saved = get('capture');
    if (saved) {
        try {
            const capture = JSON.parse(saved.textContent);
            saved.remove();
            const [a,b] = capture.files.map(f => ({...decode(f.data),name:f.name}));
            if (a) open(a,b,capture.metric);
        } catch (e) { message(e.message); }
    }
})();
