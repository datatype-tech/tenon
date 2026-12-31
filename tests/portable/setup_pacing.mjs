import assert from 'node:assert/strict'
import {pacing,rankSeries} from '../../tools/setup/installer/ui/bench-rank.js'

/** The UI must never count interpolated images toward the requested render rate. */
export function checkPacing(){
    const adapter={type:'2',name:'GPU',device:'1',vendor:'2',driver:'3'}
    const sample=(minWidth,normal,spikes=0,slow=17000)=>({
        adapter,minWidth,frames:40,generated:200,intervalsUs:Array.from({length:40},(_,i)=>i<spikes?slow:normal)
    })
    const native=sample(1920,20000)
    assert(!pacing(native,60).pass)
    assert(pacing(sample(1600,16000,2),60).pass)
    assert(!pacing(sample(1600,16000,2,50000),60).pass)
    assert(!pacing(sample(1600,16000,3),60).pass)
    assert.equal(pacing(sample(1600,16667),60).misses,40)
    assert.equal(pacing(sample(1600,16666),60).misses,0)
    for(const fps of [23,481,NaN,59.9])assert.equal(pacing(native,fps),null)
    const list=[sample(1600,16000,2),sample(1280,13000),sample(1920,16000,4),sample(960,18000)]
    const report={native,settings:{series:list.map((_,i)=>({mode:i}))},
        rows:list.map(device=>({device,phase:'done'}))}
    const order=fps=>rankSeries(report,fps).map(r=>r.index)
    assert.deepEqual(order(60),[0,1,2,3])
    assert.deepEqual(order(50),[2,0,1,3])
    assert.deepEqual(order(120),[1,0,2,3])
    report.rows[0].device.test=true
    assert.deepEqual(order(60),[1,2,3,0])
    report.rows[2].device.adapter={...adapter,driver:'42'}
    report.rows[3]={phase:'unsupported'}
    assert.deepEqual(order(60),[1,0])
    report.rows[1].device.intervalsUs.pop()
    assert.deepEqual(order(60),[0])
    assert.deepEqual(rankSeries({},60),[])
}
