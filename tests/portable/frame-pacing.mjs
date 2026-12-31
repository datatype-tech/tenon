import assert from 'node:assert/strict';

function trace(google=true) {
    const real = (id,frame,kind='real',swap=1) => ({
        id,frame,kind,swap,result:'ok',startUs:1000+id*8500,callUs:217
    });
    const seen = (id,time,swap=1) => ({id,swap,actualUs:time,earliestUs:time-3,marginUs:451});
    const batch = (presents,display=[]) => ({presents,display:google ? display : [],
        source:google ? 'google':'queue',lost:0,errors:0});
    const image = (frame,pacing) => ({cat:'tenon',ph:'X',name:'trace',dur:120,
        args:{frame,backend:'compute',pacing}});
    return {traceEvents:[
        image(0),image(1,batch([real(1,0),real(2,1,'generated')])),
        image(2,batch([real(3,1),real(4,2,'redraw'),real(5,2)], [seen(2,2000000),seen(1,1991000)]))
    ],pacing:batch([real(6,2,'real',2)], [seen(3,2023000),seen(5,2073000),seen(6,2103000,2)])};
}

export function verifyPacing(decode,api) {
    const doc = trace(), {rows,pacing} = decode(doc);
    assert.deepEqual(pacing,{google:true,errors:0,lost:0,rejected:0});
    const slots = rows.flatMap(r=>r.presents);
    assert.equal(rows[0].screenGap,undefined);
    assert.equal(rows[1].screenGap,23);
    assert.equal(rows[1].sentGenerated,1);
    assert.equal(rows[1].sentReal,1);
    assert.equal(rows[1].seenImages,2);
    assert.equal(rows[1].queueBlock,.434);
    assert.equal(rows[2].sentRedraw,1);
    assert.equal(rows[2].queueGap,undefined);
    assert.equal(rows[2].screenGap,undefined);
    assert.deepEqual(api.distribution(slots,'screenUs',0),
        {count:2,mean:16,p50:9,p95:23,p99:23,sd:7,peak:1,max:23});
    assert.equal(api.distribution(slots,'screenUs',1).count,1);
    assert.equal(api.distribution(slots,'screenUs',2),undefined);
    assert.equal(api.distribution(slots,'queueUs',0).mean,8.5);
    assert.match(api.csv(slots),/\r\n1,1,2,generated,ok,18000,217,8500,2000000,9000,1999997,451/);
    const minimal = decode(trace(false));
    assert.equal(minimal.pacing.google,false);
    assert.equal(minimal.rows[1].screenGap,undefined);
    assert.equal(minimal.rows[1].queueGap,8.5);
    const damaged = trace();
    const b = damaged.traceEvents[1].args.pacing;
    b.presents[1].result='timeout';
    b.lost=5;
    b.errors=1;
    b.presents.push({id:8}, {...b.presents[0],kind:'unrecognized'});
    const partial = decode(damaged);
    assert.equal(partial.pacing.rejected,2);
    assert.equal(partial.pacing.lost,5);
    assert.equal(partial.pacing.errors,1);
    assert.equal(partial.rows[1].sentMiss,1);
    assert.equal(partial.rows[1].seenImages,1);
    assert.equal(partial.rows[1].queueGap,undefined);
    assert.equal(partial.rows[1].queueBlock,.217);
    assert.equal(partial.rows[1].screenGap,undefined);
    doc.pacing.display.push(doc.pacing.display[0],{id:'<b>',swap:2,actualUs:123});
    assert.equal(decode(doc).rows[1].screenGap,9);
    doc.pacing.presents.push(doc.traceEvents[1].args.pacing.presents[1]);
    doc.pacing.display.push({id:1,swap:2,actualUs:1000});
    assert.equal(decode(doc).rows[1].screenGap,undefined);
    assert.equal(decode(doc).rows[0].presents[0].actualUs,1991000);
}

export async function browserPacing(script,open,until) {
    await open([['timed.json',JSON.stringify(trace())]]);
    await until('el("name").textContent==="timed.json"');
    assert.equal(await script('el("pacing").hidden'),false);
    assert.match(await script('el("pace-stats").textContent'),/显示间隔.*23\.000/);
    await script('el("pace-stats").querySelectorAll("button")[1].click()');
    assert.equal(await script('el("pace-frame").textContent'),'#1');
    assert.match(await script('el("pace-events").textContent'),/生成帧.*9\.000.*真实帧.*23\.000/);
    await script('el("pace-csv").click()');
    assert.match(await script('saved.text()'),/1,1,2,generated,ok,18000,217,8500,2000000,9000/);
    await script('el("skip").value=2;el("skip").onchange()');
    assert.match(await script('el("pace-stats").textContent'),/显示间隔相邻样本不足/);
    assert.ok(await script('document.body.scrollWidth <= innerWidth'));
    await open([['queued.json',JSON.stringify(trace(false))]]);
    await until('el("name").textContent==="queued.json"');
    assert.doesNotMatch(await script('el("pace-stats").textContent'),/显示间隔/);
    assert.match(await script('el("pace-source").textContent'),/驱动未提供/);
}
