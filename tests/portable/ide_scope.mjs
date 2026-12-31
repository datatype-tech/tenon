/** A rename binds identifiers in the current draft. UTF-16 offsets, including
 * astral characters in comments and literals, are shared with CodeMirror. */
import assert from 'node:assert/strict'
import {parse,target} from '../../editor/ide/web/symbols.js'
import {scopeIndex} from '../../editor/ide/web/bid-scope.js'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const source=`private var weight=4;
var Player() => {
    var weight=7;
    var plus(weight) => this.weight+weight;
}
var count(weight) => {
    var value=weight; // 🌿 value
    var add=[&value](delta) => { value+=delta; return value; };
    var read(n) => value+n;
    for (i in 0..3) {
        const value=i;
        add(value);
    }
    for (var i=0; i<2; i++) add(i);
    if (weight>0) {
        const value=value+1;
        print(value);
    }
    return read(1);
}
var main() => {
    var unit=Player();
    print("value {num} {num}\\n",count(weight),unit.plus(2));
    return 0;
}`
const analyze=text=>scopeIndex(parse('main.bid',text))
const find=(text,s,add=0)=>{
    const pos=text.indexOf(s)
    assert(pos>=0,s)
    return analyze(text).focus(pos+add)
}
const apply=(text,{sites,conflict},name)=>{
    assert.equal(conflict(name),'')
    for(const {from,to} of [...sites].reverse())text=text.slice(0,from)+name+text.slice(to)
    return text
}
assert.equal(analyze(source).problem,'')
const local=find(source,'value=weight')
assert.deepEqual(local.sites.map(s=>s.line),[7,8,8,8,9,16])
assert.deepEqual(find(source,'add(value)',5).sites.map(s=>s.line),[11,12])
assert.deepEqual(find(source,'[&value]',3).sites,local.sites)
assert.deepEqual(find(source,'i in ').sites.map(s=>s.line),[10,11])
assert.deepEqual(find(source,'i<2').sites.map(s=>s.line),[14,14,14,14])
assert.deepEqual(find(source,'plus(weight)',5).sites.map(s=>s.line),[4,4])
assert.deepEqual(find(source,'weight=4').sites.map(s=>s.line),[1,23])
assert(find(source,'weight=7').reason)
assert(find(source,'Player()').reason)
assert(!find(source,'this.weight',6))
assert(!find(source,'🌿 value',3))
assert(!find(source,'"value',2))
for(const bad of ['9s','中','bad name','a.b','true','add','weight','delta','n','value','print',''])
    assert(local.conflict(bad),bad)
const revised=apply(source,local,'distance')
assert(revised.includes('const value=distance+1;'))
assert(revised.includes('// 🌿 value')&&revised.includes('"value {num}')&&revised.includes('[&distance]'))
assert(revised.includes('add(value)'))
assert.equal(target('main.bid',source.indexOf('add(value)')+6,source).line,11)
assert.equal(target('main.bid',source.indexOf('this.weight')+7,source).line,3)

const shadow='var test(obj) => { var x=0; if(obj){ var score=1; print(x); } return x; }'
assert(find(shadow,'x=').conflict('score'))
const range='var test(xs) => { for(xs in xs) print(xs); return xs; }'
assert.equal(apply(range,find(range,'xs in'),'item'),'var test(xs) => { for(item in xs) print(item); return xs; }')
const cases='var test(n) => { switch(n){case 1: const a=1; print(a); break; default: const a=2; print(a);} }'
assert.equal(find(cases,'a=1').sites.length,2)
const expr='var test(x) => map((x)=>x+2,x);'
assert.equal(apply(expr,find(expr,'x)=>'),'row'),'var test(x) => map((row)=>row+2,x);')
const ctor='var Unit() => { var value=0; var init(value) => { value=value; } }'
assert(find(ctor,'init(value)',5).reason)
assert(!find(ctor.replace('{ value=value','{ this.value=value'),'init(value)',5).reason)
assert(find('var f(x)=>{var y=0;return x;', 'x)').reason)
assert(find('var f(x)=>{var y=0; /* open', 'x)').reason)
assert.equal(find('var f(x)=>{var const y=x; return y;}','y=').item.symbol.type,'constant')
const name='var main()=>{var constructor=2; print(constructor); return 0;}'
assert.equal(find(name,'constructor').sites.length,2)
assert.equal(find('var f(x) => { var y=[&x](a)=>a; return y(1); }','x)').conflict('a').length>0,true)

if(process.argv[2]){
    const workspace=mkdtempSync(join(tmpdir(),'tenon-local-bid-'))
    function run(text){
        const file=join(workspace,'main.bid')
        writeFileSync(file,text)
        return execFileSync(process.argv[2],['run',file],{cwd:workspace,encoding:'utf8',timeout:30000})
    }
    try{
        const before=run(source)
        const after=run(apply(revised,find(revised,'weight=4'),'factor'))
        assert.equal(after,before)
        assert(before.includes("value 5 9"),before)
    }finally{rmSync(workspace,{recursive:true,force:true})}
}
