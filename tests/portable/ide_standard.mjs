import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {state} from '../../editor/ide/web/core.js'
import {standard,standardNames} from '../../editor/ide/web/standard.js'
import {moduleFile} from '../../editor/ide/web/symbols.js'

/** Loading a page after the first completion must rebuild the affected module index. */
const pages=['bid-api.md','bid-platform.md']
for(const page of pages){
    const key='$sdk/guides/'+page
    state.sdk[key]=readFileSync(new URL('../../guides/'+page,import.meta.url),'utf8')
    if(page===pages[0]){
        assert(standard('std.io').entries.has('write_error'))
        assert(!standard('std.math'))
    }
}
let count=0
for(const name of standardNames()){
    const mod=standard(name)
    assert.equal(moduleFile(name),mod.path)
    const lines=state.sdk[mod.path].split('\n')
    assert.equal(lines[mod.line-1],'## '+mod.detail)
    for(const item of mod.entries.values()){
        if(item.type==='namespace')continue
        assert.equal(item.path,mod.path)
        assert.equal(lines[item.line-1],item.signature)
        for(const row of item.overloads){
            assert(lines.includes(row))
            count++
        }
    }
}
assert.equal(count,203)
assert.equal(standard('std').entries.get('math'),standard('std.math'))
assert.equal(standard('std.math').entries.get('min').overloads.length,2)
assert.equal(moduleFile('std.fs'),'$sdk/guides/bid-platform.md')
assert.equal(standard('std.native').entries.get('call').path,'$sdk/guides/bid-platform.md')
