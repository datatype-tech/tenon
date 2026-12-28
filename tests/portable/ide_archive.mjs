import assert from 'node:assert/strict'
import {webcrypto} from 'node:crypto'
import {zipSync} from '../../editor/ide/web/vendor.js'
import {encode,unpack} from '../../editor/ide/web/archive.js'

globalThis.crypto??=webcrypto
const bytes=s=>new TextEncoder().encode(s)
const tree={
    'Project/main.bid':bytes('var main() => 0;'),
    'Project/bid.mod':bytes('package game 1.0.0\n'),
    'Project/tenon.assets':bytes(''),
    'Project/assets/Site.tnw':bytes('{"version":1}'),
    'Project/assets/Tower.tvg':new Uint8Array([84,86,71,49,0,255]),
    'Project/assets/empty/':bytes(''),
    'Project/assets/Level.tnm':bytes('\uFEFFlevel Level {\r\n}\r\n'),
    'Project/assets/砂岩.jpg':bytes('image'),
    'Project/build/old.exe':bytes('ignored'),
    'Project/.git/config':bytes('ignored')
}
const parsed=unpack(zipSync(tree))
const maps=rows=>new Map(rows.map(e=>[e.path,e]))
const out=maps(parsed)
assert.equal(out.get('main.bid').kind,'script')
assert.equal(out.get('assets/Site.tnw').editable,true)
assert.equal(out.get('assets/Tower.tvg').kind,'data')
assert.equal(out.get('assets/empty').kind,'dir')
assert.equal(out.get('tenon.assets').kind,'config')
assert.equal(out.get('assets/Level.tnm').bom,true)
assert.equal(out.get('assets/Level.tnm').eol,'CRLF')
assert.equal(out.get('assets/砂岩.jpg').mime,'image/jpeg')
assert(!out.has('.git/config')&&!out.has('build/old.exe'))
const roundtrip=maps(unpack(encode(parsed)))
for(const [name,row] of out)assert.deepEqual(roundtrip.get(name).data,row.data)
for(const path of ['../other.tnm','assets/../main.bid','MAIN.bid','assets\\sample.txt','assets/A:Z.txt',
    'assets/prototype/foo.bid','game.exe','assets/砂岩.jpg/child.txt']){
    assert.throws(()=>unpack(zipSync({...tree,['Project/'+path]:bytes('')})),undefined,path)
}
assert.throws(()=>unpack(zipSync({'main.bid':bytes('no manifest')})))
const archive=zipSync(tree,{level:0})
assert.throws(()=>unpack(archive.subarray(0,archive.length-8)))
archive[30+bytes('Project/main.bid').length]^=4
assert.throws(()=>unpack(archive),/校验/)
console.log('Tenon ZIP · paths, text, empty folders, collision rules, integrity and round-trip OK')
