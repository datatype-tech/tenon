import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'

/** The standalone device report must reject the same incomplete Live captures as the CLI. */
const source=readFileSync(new URL('../../editor/qualification/ngx_matrix.js',import.meta.url),'utf8')
const {validLive,liveRows}=vm.runInNewContext(source+'\n;({validLive,liveRows})')
const names=new Set(liveRows.map(row=>row[0]))
const cases=JSON.parse(readFileSync(0,'utf8'))
const hashes={client:'0'.repeat(64),liveModule:'1'.repeat(64)}
const passed=k=>k==='linux-gpu'
const digest=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v)
for(const [name,m,want] of cases){
    assert(names.has(name))
    assert.equal(validLive(name,m,hashes,passed,digest),want,JSON.stringify([name,m,want]))
    assert.equal(validLive(name,m,hashes,()=>false,digest),false)
}
assert.equal(new Set(cases.map(([name])=>name)).size,names.size)
