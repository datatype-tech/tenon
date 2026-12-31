/** Resolve only imported module values and keep unrelated receivers unchanged.
 * Run the same little program before and after renaming across module boundaries. */
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {state as S} from '../../editor/ide/web/core.js'
import {members,renameSites,target} from '../../editor/ide/web/symbols.js'

function load(files) {
    S.files=new Map(Object.keys(files).map(path=>[path,{path,kind:'script',editable:true}]))
    S.sources=files
}
const select=(path,key,offset=0)=>{
    const start=S.sources[path].indexOf(key)
    assert(start>=0,key)
    return renameSites(path,start+offset)
}
function apply(found,name){
    assert.equal(found.reason,'')
    assert.equal(found.conflict(name),'')
    const docs={...S.sources}
    for(const {from,to,path} of [...found.sites].reverse()){
        const text=docs[path]
        assert.equal(text.slice(from,to),found.item.name)
        docs[path]=text.slice(0,from)+name+text.slice(to)
    }
    return docs
}
const entry='main.bid'
const original={
    'unit.bid':`private var one=1;
var sum(x)=>x+one;
var triple(x)=>sum(x)+sum(x)+sum(x);
var Animal()=>{
    var n=0;
    var init(label);
    var static type_name();
}`,
    'methods.bid':`var model=import("unit");
implement model.Animal.init(label)=>{this.n=label;}
implement model.Animal::type_name()=>"animal";`,
    'other.bid':`var sum(x)=>x*3;`,
    'top.bid':`var unit=import("unit");`,
    'main.bid':`private var u=import("unit");
private var m=u;
private var methods=import("methods");
var Other()=>{var sum(x)=>x*4;}
var call(u)=>u.sum(3);
var main()=>{
    const a=(u);
    const f=import("unit").sum;
    print(f(3));
    print(import("top").unit.sum(2));
    print((import("unit")).sum(2));
    print((m).sum(4));
    print(a /* 🌱 */.sum(1));
    print(u.triple(2));
    print(import("other").sum(5));
    print(call(Other()));
    var pet=u.Animal(7);
    print(pet.n);
    print("u.sum");
    // u.sum(3)
    return 0;
}`
}
load(original)
const total=select('unit.bid','sum')
assert.equal(total.sites.length,9)
assert.deepEqual([...total.files.keys()],['unit.bid',entry])
assert.equal(total.watch.size,5)
const key='unit.sum(2)'
assert.deepEqual(select(entry,key,6).sites,total.sites)
assert.equal(select(entry,'u.sum(3)',3),undefined)
assert.equal(select(entry,'other").sum',9).item.symbol.path,'other.bid')
assert.equal(target(entry,original[entry].indexOf(key)+6).path,'unit.bid')
assert(total.conflict('one'))
assert(total.conflict('triple'))
load(apply(total,'plus'))
assert(S.sources[entry].includes('u.sum(3)'))
assert(S.sources[entry].includes('a /* 🌱 */.plus(1)'))
assert(S.sources[entry].includes('unit.plus(2)'))
const animal=select('methods.bid','model.Animal::',7)
assert.equal(animal.sites.length,4)
load(apply(animal,'Pet'))
const alias=select(entry,'unit.plus')
assert.equal(alias.sites.length,2)
load(apply(alias,'arithmetic'))
assert(S.sources[entry].includes('arithmetic.plus(2)'))
const renamed=S.sources
if(process.argv[2]){
    const workspace=mkdtempSync(join(tmpdir(),'tenon-module-bid-'))
    function run(files){
        for(const [path,text] of Object.entries(files))writeFileSync(join(workspace,path),text)
        return execFileSync(process.argv[2],['run',entry],{cwd:workspace,encoding:'utf8',timeout:30000})
    }
    try{
        const before=run(original)
        assert(before.includes("u.sum"))
        assert.equal(run(renamed),before)
    }finally{rmSync(workspace,{recursive:true,force:true})}
}

load({...original,'weird.bid':`var u=import("unit");
var f(x)=>x;
var pair()=>{return f(u).sum(4);}
var Team()=>{
    private var module=import("unit");
    var tick()=>this.module.sum(3);
}`})
assert.equal(select('weird.bid','f(u).sum',6),undefined)
assert.equal(select('weird.bid','module.sum',8).sites.length,10)
S.files.set('unindexed.bid',{path:'unindexed.bid',kind:'script'})
assert(select('unit.bid','sum').reason)
assert(!select('unit.bid','one').reason)
load({...original,'cycle.bid':'var a=b;var b=a;var x=a.sum(1);'})
assert.equal(select('unit.bid','sum').sites.length,9)
load({...original,'main.bid':'var c=import("unit"); var main()=>c.one;'})
assert(!select(entry,'c.one',3))
const src='var main()=>import("top").unit.'
load({...original,'main.bid':src})
const values=members(entry,src,src.length)
assert(values.some(s=>s.name==='sum'))
assert(!values.some(s=>s.name==='one'))
