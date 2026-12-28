import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const file=new URL('../../editor/ide/web/looks-module.js',import.meta.url)
const {looks}=await import('data:text/javascript;base64,'+readFileSync(file).toString('base64'))

const w=39,h=31,size=w*h*4
const x=await looks()
assert.equal(x.photo_prepare(w,0),0)
assert.equal(x.photo_prepare(1921,1080),0)
assert.equal(x.photo_prepare(2147483647,2147483647),0)
assert.equal(x.photo_preview(100,100,1,-1,0),0)
assert.equal(x.photo_preview(1920,1080,0,2,101),0)
const rgba=new Uint8Array(x.memory.buffer,x.photo_input(),size)
for(let i=0;i<size;i++)rgba[i]=i%4===3?255:(i*13+(i>>2)*17+(i>>4)*23+(i%91)**2)%256
const rgb=image=>Buffer.from(image.filter((_,i)=>i%4!==3))
const reference=spawnSync(process.argv[2],[],{input:rgb(rgba)})
assert.equal(reference.status,0)
assert.equal(x.photo_prepare(w,h),1)
let offset=0
for(let aa=0;aa<2;aa++){
    for(let style=0;style<8;style++){
        for(let strength=0;strength<=100;strength+=25){
            const ptr=x.photo_preview(w,h,aa,style,strength)
            assert.ok(ptr)
            const group=[aa,style,strength].join('/')
            const image=new Uint8Array(x.memory.buffer,ptr,size)
            assert.ok(image.every((x,i)=>i%4!==3||x===255),group)
            const out=rgb(image)
            assert.deepEqual(out,reference.stdout.subarray(offset,offset+out.length),group)
            offset+=out.length
        }
    }
}
assert.equal(reference.stdout.length,offset)
