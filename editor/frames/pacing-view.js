'use strict';
/** Aggregate the current range and keep the slot list in step with the selected frame. */
const TenonPacingView = (() => {
    const byId = id => document.getElementById(id);
    const {distribution,success,csv} = TenonPacing;
    const kinds = {real:'真实帧', generated:'生成帧', redraw:'窗口重绘'};
    const outcomes = {ok:'成功', suboptimal:'次优', timeout:'超时', skipped:'跳过', stale:'过期',error:'失败'};
    const ms = us => Number.isFinite(us) ? (us/1000).toFixed(3) : '—';
    let first;
    function node(tag, text, name) {
        const el = document.createElement(tag);
        if (name) el.className = name;
        el.textContent = text;
        return el;
    }
    function stats(label,sample,select) {
        const list = byId('pace-stats');
        const section = node('section','');
        section.append(node('h3',label));
        list.append(section);
        if (!sample) {
            section.append(node('p','相邻样本不足'));
            return;
        }
        const heading = node('p',sample.count+' 段 · 平均 '+sample.mean.toFixed(3)+' ms');
        const values = node('dl','');
        for (const [key,caption] of [['p50','P50'],['p95','P95'],['p99','P99'],['sd','标准差']])
            values.append(node('dt',caption),node('dd',sample[key].toFixed(3)+' ms'));
        const peak = node('button','峰值 '+sample.max.toFixed(3)+' ms  ·  #'+sample.peak);
        peak.onclick = () => select(sample.peak);
        section.append(heading,values,peak);
    }
    function save(slots) {
        const link = node('a','');
        link.href = URL.createObjectURL(new Blob([csv(slots)],{type:'text/csv;charset=utf-8'}));
        link.download = 'tenon-presents.csv';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href),5000);
    }
    function report(rows,meta,select) {
        if (first === rows[0]) return;
        first = rows[0];
        const root = byId('pacing');
        root.hidden = true;
        byId('pace-stats').replaceChildren();
        byId('pace-csv').onclick = null;
        if (!meta) return;
        const slots = [];
        const counts = {real:0,generated:0,redraw:0,miss:0,actual:0};
        for (const row of rows) {
            for (const p of row.presents || []) {
                slots.push(p);
                ++counts[success(p) ? p.kind : 'miss'];
                if (p.actualUs) ++counts.actual;
            }
        }
        if (!slots.length) return;
        root.hidden = false;
        byId('pace-csv').onclick = () => save(slots);
        const stat = node('section','','pace-count');
        stat.append(node('h3','提交结果'),node('p',slots.length+' 次尝试'));
        const dl = node('dl','');
        for (const [label,key] of [['真实帧','real'],['生成帧','generated'],['窗口重绘','redraw'],
            ['跳过或失败','miss'],['有显示时间','actual']])
            dl.append(node('dt',label),node('dd',counts[key]));
        stat.append(dl);
        byId('pace-stats').append(stat);
        const jump = frame => select(rows.findIndex(row=>row.frame===frame));
        stats('提交间隔',distribution(slots,'queueUs',first.frame),jump);
        if (meta.google) stats('显示间隔',distribution(slots,'screenUs',first.frame),jump);
        const notice = meta.google
            ? '显示时间来自 Vulkan 显示引擎。驱动可能延迟回报，空白表示未取得样本。'
            : '此记录只有提交时间。驱动未提供实际显示时间。';
        const issues = meta.errors || meta.lost || meta.rejected
            ? '全程溢出 '+meta.lost+' 次，查询失败 '+meta.errors+' 次，无效记录 '+meta.rejected+' 条。' : '';
        byId('pace-source').textContent = notice+'间隔只统计同一交换链中连续成功提交的真实帧和生成帧。'+issues;
    }
    function focus(row) {
        if (byId('pacing').hidden) return;
        byId('pace-frame').textContent = '#'+row.frame;
        const list = byId('pace-events');
        list.replaceChildren();
        const slots = row.presents || [];
        byId('pace-empty').hidden = slots.length !== 0;
        for (const p of slots.slice(-64)) {
            const item = node('tr','','pace-'+(success(p) ? p.kind : 'miss'));
            for (const value of [p.swap+' / '+p.id, kinds[p.kind],outcomes[p.result],
                ms(p.callUs),ms(p.queueUs),ms(p.screenUs),ms(p.marginUs)])
                item.append(node('td',value));
            list.append(item);
        }
    }
    return {report,focus};
})();
