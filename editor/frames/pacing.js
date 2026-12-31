'use strict';
/** Resolve asynchronous presentation reports by swapchain and presentation ID.
 * Queue timestamps and screen timestamps belong to separate clocks.
 */
const TenonPacing = (() => {
    const metrics = {
        sentReal:['提交真实帧','张'], sentGenerated:['提交生成帧','张'], sentRedraw:['窗口重绘','张'],
        sentMiss:['未提交成功','张'], seenImages:['显示时间样本','张'],
        queueBlock:['呈现调用总耗时','ms'], queueGap:['最长提交间隔','ms'],
        screenGap:['最长显示间隔','ms']
    };
    const valid = n => Number.isSafeInteger(n) && n >= 0;
    const u32 = n => valid(n) && n <= 4294967295;
    const key = p => u32(p?.id) && p.id && u32(p.swap) ? p.swap+'/'+p.id : null;
    const success = p => p.result === 'ok' || p.result === 'suboptimal';
    const live = p => p && success(p) && p.kind !== 'redraw';
    function slot(p,frames) {
        if (!key(p) || !frames.has(p.frame) || !['real','redraw','generated'].includes(p.kind)) return;
        const {id,swap,frame,kind,result,startUs,callUs} = p;
        const record = {id,swap,frame,kind,result};
        if (['skipped','timeout'].includes(result)) return record;
        if (['ok','suboptimal','stale','error'].includes(result) && valid(startUs) && valid(callUs))
            return {...record,startUs,callUs};
    }
    function attach(doc,frames) {
        const ids = new Map(), displayed = new Map(), entries = [];
        const meta = {google:false, errors:0, lost:0, rejected:0};
        function collect(b) {
            if (!b || !['queue','google'].includes(b.source)) return;
            if (!Array.isArray(b.presents) || !Array.isArray(b.display) ||
                b.presents.length > 64 || b.display.length > 64) {
                ++meta.rejected;
                return;
            }
            meta.google ||= b.source === 'google';
            if (u32(b.errors)) meta.errors += b.errors;
            if (u32(b.lost)) meta.lost += b.lost;
            for (const entry of b.presents) {
                const p = slot(entry,frames);
                if (!p) { ++meta.rejected; continue; }
                const k = key(p);
                ids.set(k,ids.has(k) ? null : p);
                entries.push(p);
            }
            if (b.source !== 'google') return;
            for (const s of b.display) {
                const k = key(s);
                if (!k || !valid(s.actualUs) || !s.actualUs) { ++meta.rejected; continue; }
                displayed.set(k,displayed.has(k) ? null : s);
            }
        }
        for (const e of doc.traceEvents)
            if (e?.cat === 'tenon' && e.ph === 'X' && e.name === 'trace') collect(e.args?.pacing);
        collect(doc.pacing);
        if (!entries.length) return;
        let last;
        for (const p of entries) {
            const k = key(p);
            if (ids.get(k) !== p) { ++meta.rejected; last = null; continue; }
            const row = frames.get(p.frame);
            if (!row.presents)
                Object.assign(row,{presents:[],sentReal:0,sentGenerated:0,sentRedraw:0,sentMiss:0});
            row.presents.push(p);
            if (success(p))
                ++row[p.kind === 'real' ? 'sentReal' : p.kind === 'redraw' ? 'sentRedraw' : 'sentGenerated'];
            else ++row.sentMiss;
            if (p.kind !== 'redraw' && valid(p.callUs))
                row.queueBlock = (row.queueBlock || 0) + p.callUs / 1000;
            const s = displayed.get(k);
            if (s && success(p)) {
                p.actualUs = s.actualUs;
                if (valid(s.marginUs)) p.marginUs = s.marginUs;
                if (valid(s.earliestUs) && s.earliestUs <= s.actualUs) p.earliestUs = s.earliestUs;
                row.seenImages = (row.seenImages || 0) + 1;
            }
            if (live(last) && live(p) && last.swap === p.swap && last.id + 1 === p.id &&
                last.frame <= p.frame && last.frame + 1 >= p.frame && p.startUs >= last.startUs) {
                p.priorFrame = last.frame;
                p.queueUs = p.startUs - last.startUs;
                row.queueGap = Math.max(row.queueGap || 0,p.queueUs / 1000);
                if (p.actualUs > last.actualUs) {
                    p.screenUs = p.actualUs - last.actualUs;
                    row.screenGap = Math.max(row.screenGap || 0,p.screenUs / 1000);
                }
            }
            last = p;
        }
        return meta;
    }
    /** Compute nearest-rank percentiles on adjacent successfully submitted images only. */
    function distribution(slots,key,first) {
        const values = [];
        let sum = 0, peak;
        for (const p of slots) {
            if (!valid(p[key]) || !(p.priorFrame >= first)) continue;
            values.push(p[key]);
            sum += p[key];
            if (!peak || peak[key] < p[key]) peak = p;
        }
        if (!values.length) return;
        values.sort((a,b) => a-b);
        const count = values.length;
        const at = n => values[Math.ceil(n*count/100)-1]/1000;
        const mean = sum/count;
        const variance = values.reduce((a,b) => a+(b-mean)**2,0)/count;
        return {count,mean:mean/1000,p50:at(50),p95:at(95),p99:at(99),
            sd:Math.sqrt(variance)/1000,peak:peak.frame,max:peak[key]/1000};
    }
    const columns = ['frame','swap','id','kind','result','startUs','callUs','queueUs',
        'actualUs','screenUs','earliestUs','marginUs'];
    const csv = entries => [columns.join(','), ...entries.map(p => columns.map(k=>p[k]??'').join(','))]
        .join('\r\n')+'\r\n';
    return {attach,metrics,distribution,csv,success};
})();
