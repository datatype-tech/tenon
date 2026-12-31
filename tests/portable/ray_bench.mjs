import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {WASI} from 'node:wasi'

/** Initialize each engine outside the timed portion, without mounting any directories. */
async function load(file){
    const guest=new WASI({version:'preview1',args:[],env:{},returnOnExit:true})
    const {instance}=await WebAssembly.instantiate(readFileSync(file),{wasi_snapshot_preview1:guest.wasiImport})
    guest.initialize(instance)
    assert.equal(instance.exports.prepare(),1)
    return instance.exports.bench
}

const [a,b]=await Promise.all(process.argv.slice(2).map(load))
for(let i=0;i<5;i++)assert.equal(a(4),b(4))
const samples={a:[],b:[]}
let digest
for(const order of ['abba','baab','baab','abba']){
    for(const name of order){
        const run=name==='a'?a:b
        const begin=performance.now()
        const value=run(40)
        samples[name].push(performance.now()-begin)
        digest??=value
        assert.equal(value,digest)
    }
}
function median(values){
    const sorted=[...values].sort((x,y)=>x-y)
    return (sorted[3]+sorted[4])/2
}
const scalar=median(samples.a),simd=median(samples.b)
console.log(JSON.stringify({rays:40*8192,digest,scalar,simd,percent:100*(simd/scalar-1),samples}))
