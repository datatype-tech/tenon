import assert from 'node:assert/strict'
import {mergeLines,assembled} from '../../editor/ide/web/merge-lines.js'

function check(base,local,disk,expected){
    for(const [a,b] of [[local,disk],[disk,local]]){
        assert.equal(assembled(mergeLines(base,a,b)),expected)
    }
}
check('a\nb\nc\n','A\nb\nc\n','a\nb\nC\n','A\nb\nC\n')
check('A\nB','X\nA\nB','A\nB\n','X\nA\nB\n')
check('a\nb\n','a\nb\n','a\n','a\n')
check('a\nb\n','a\nx\nb\n','a\nx\nb\n','a\nx\nb\n')
check('a\nb\n','a\nx\nb\n','a\ny\nb\n',null)
check('a\nb\n','a\n','a\nB\n',null)
check('one\r\ntwo\r\n','1\r\ntwo\r\n','one\r\n2\r\n','1\r\n2\r\n')
check('树🌿\n空','树🌿\n','树🌳\n空','树🌳\n')
check('','x','y',null)
check('','x','','x')
const multiple=mergeLines('a\nb\nc\nd\n','z\nb\nw\nd\n','x\nb\ny\nd\n')
assert.equal(multiple.conflicts.length,2)
multiple.conflicts[0].result=multiple.conflicts[0].theirs
assert.equal(assembled(multiple),null)
multiple.conflicts[1].result=''
assert.equal(assembled(multiple),'x\nb\nd\n')

/** A one-sided or identical edit must round-trip exactly, even among repeated lines. */
let seed=1
const random=n=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n
const draft=()=>Array.from({length:random(30)},()=>String(random(7))).join('\n')
for(let i=0;i<700;i++){
    const a=draft(),b=draft()
    check(a,b,a,b)
    assert.equal(assembled(mergeLines(a,b,b)),b)
}
const large=Array.from({length:20000},(_,i)=>i+'\n').join('')
check(large,'start\n'+large,large+'end','start\n'+large+'end')
