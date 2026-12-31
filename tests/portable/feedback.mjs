/** Queue completion can follow heap growth, atlas retirement or a second submission. */
import assert from 'node:assert/strict'
import {pagePrefix,pageReadback} from '../../portable/web/transfers.js'

globalThis.GPUBufferUsage={COPY_DST:1,MAP_READ:2}
globalThis.GPUMapMode={READ:1}
const memory=new WebAssembly.Memory({initial:1})
const ptr=48
const packet=new Uint32Array(memory.buffer,ptr+152,2)
const bytes=8
const id=83
const wasm={memory,tenon_feedback:(who,n)=>who===id&&n===bytes?1024:0}
let release,created=0
const source=new Uint32Array(pagePrefix/4)
const device={
    createBuffer({size}){
        created++
        assert.equal(size,pagePrefix)
        let data
        return {
            mapAsync:(mode,start,n)=>new Promise(resolve=>{
                assert.deepEqual([mode,start,n],[1,0,bytes])
                release=resolve
            }),
            set:words=>data=words.slice().buffer,
            getMappedRange:(start,n)=>data.slice(start,start+n),
            unmap(){data=null}
        }
    }
}
const encoder={
    clearBuffer(buffer,start,n){buffer.fill(0,start/4,(start+n)/4)},
    copyBufferToBuffer(from,src,to,dst,n){
        assert.equal(dst,0)
        to.set(from.subarray(src/4,(src+n)/4))
    }
}
const pool=[]
const read=()=>pageReadback(device,pool,memory.buffer,ptr,wasm)
assert.equal(read(),undefined)
packet.set([id,3])
assert.throws(read,/feedback size/)
packet.set([id,pagePrefix+4])
assert.throws(read,/feedback size/)
packet.set([id,bytes])
function draw(){
    const pages=read()
    source.fill(42)
    pages.clear(encoder,source)
    assert.deepEqual([...source.slice(0,3)],[0,0,42])
    source[0]=0x80000001
    source[1]=4
    pages.copy(encoder,source)
    return pages.merge()
}
const waiting=draw()
memory.grow(1)
const marks=new Uint32Array(memory.buffer,1024,2)
marks.set([2,1])
release()
await waiting
assert.deepEqual([...marks],[0x80000003,5])
marks.fill(0)
new Uint32Array(memory.buffer,ptr+152,1)[0]=id+1
const stale=draw()
release()
await stale
assert.deepEqual([...marks],[0,0])
assert.equal(created,1)
assert.equal(pool.length,1)
