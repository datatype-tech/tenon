/** Timeline transactions use the same row layout as the Bid cinematic runtime. */
import './timeline_properties.mjs'
import './timeline_collections.mjs'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {decode,encode,validate,lanes,stamp,startOf} from '../../editor/ide/web/timeline-format.js'
import {operation,createLane,insert,moveKey,splitClip,remove,scale,key} from '../../editor/ide/web/timeline-keys.js'

import {bezier,channelsFor,series,at,interpolated,ease,splitValue} from '../../editor/ide/web/timeline-sample.js'
const read=p=>decode(readFileSync(new URL('../../'+p,import.meta.url),'utf8'))
for(const name of ['Watch','Voyage','BlueHour']){
    const movie=read('samples/timelines/'+name+'.json')
    assert.deepEqual(decode(encode(movie)),movie)
}
const tour=read('samples/meridian/assets/Atrium.film.json')
assert.equal(lanes(tour).length,5)
const project=read('templates/motion/Rehearsal.film.json')
assert.equal(project.duration,6)
assert.equal(stamp(3.55,24),'00:03:13')
const selected={id:'camera',index:1}
const change=(g,fn,pick=selected)=>operation(g,pick,fn)
const edited=change(project,(g,lane,i)=>moveKey(g,lane,i,3.3))
assert.equal(edited.time,3.3)
assert.equal(edited.chosen.index,2)
assert.equal(decode(edited.text).camera[2][1][0],-1.66)
assert.equal(project.camera[1][0],2.4)
assert.throws(()=>change(project,(g,lane,i)=>moveKey(g,lane,i,3.1)),/递增/)
assert.equal(project.camera[1][0],2.4)
const take=change(project,(g,lane,i)=>insert(g,lane,[...lane.rows[i],35],i))
assert.equal(decode(take.text).camera[1][7],35)
const clips={id:'clips',index:1}
const split=change(project,(_,lane)=>splitClip(lane,1.25,'Jump'),clips)
assert.equal(split.time,1.25)
assert.equal(split.chosen.index,2)
const cut=decode(split.text)
assert.equal(cut.clips.length,6)
assert.deepEqual(cut.clips[2],['Jump',.67,1,0,true])
const right=change(cut,(g,lane)=>moveKey(g,lane,2,1.8),clips)
assert.deepEqual(decode(right.text).clips[2],['Jump',.12,1,0,true])
assert.throws(()=>change(cut,(g,lane)=>moveKey(g,lane,0,.5),clips),/第一个/)
assert.throws(()=>change(cut,(g,lane)=>moveKey(g,lane,2,.8),clips),/相邻/)
assert.deepEqual(decode(change(cut,remove,split.chosen).text).clips,project.clips)
const slow=decode(change(project,g=>{scale(g,9)}).text)
assert.equal(slow.fade,.27)
assert.equal(slow.camera[2][0],4.65)
assert.equal(startOf(lanes(slow).find(l=>l.kind==='clips'),2),2.88)
assert.equal(slow.captions[1][1],8.4)
assert.deepEqual(decode(change(slow,g=>{scale(g,6)}).text),project)
const blank={version:1,duration:6}
const ctx={node:'Actor',clip:'Jump',sound:'dialogue/intro.wav'}
for(const kind of ['camera','tracking','shake','clips','face','objects','properties','look','speech','captions','markers']){
    const made=createLane(blank,kind,1,ctx,kind==='look'?'exposure':'color')
    assert.deepEqual(made,key(lanes(blank).find(l=>l.kind===kind),0))
    assert.deepEqual(decode(encode(blank)),blank)
}
assert.equal(lanes(blank).length,11)
assert.throws(()=>change(blank,g=>createLane(g,'objects',3,ctx)),/重复/)
assert.throws(()=>change(blank,g=>{g.tracking[0][3]=1}),/渐变/)
assert.throws(()=>change(blank,g=>{g.shake[0][5]=0}),/震动/)
assert.throws(()=>change(blank,g=>{g.objects[0][1][0][0]=3}),/0 秒/)
assert.throws(()=>change(blank,g=>{g.captions.push([2,3,'a','b'])}),/重叠/)
assert.throws(()=>change(blank,g=>{g.speech[0][1]='../speech.wav'}),/音频/)
assert.throws(()=>change(blank,g=>{g.markers[0][0]=6}),/结尾/)
assert.throws(()=>change(blank,g=>{g.camera[0][2]=g.camera[0][1]}),/垂直/)
assert.throws(()=>change(blank,g=>{g.look[0][1][0][1]=13}),/曝光/)
assert.throws(()=>change(blank,g=>{g.face[0][2]=.9}),/峰值/)
assert.throws(()=>change(blank,(g,lane)=>remove(g,lane,0,true)),/需要镜头/)
assert.throws(()=>validate({...blank,duration:'2'}),/时长/)
assert.throws(()=>decode('{"version":1,"duration":1,"dura\\u0074ion":2}'),/重复/)
assert.throws(()=>validate({...blank,custom:[]}),/未知/)
assert.throws(()=>validate({...blank,clips:[['Idle',2,1,0,true]]}),/总长度/)
assert.throws(()=>decode(' '.repeat(1048577)),/1 MiB/)

const graph=structuredClone(tour),tracks=lanes(graph)
const lens=tracks.find(l=>l.kind==='camera')
const x=series(lens,channelsFor(lens)[0])
assert.equal(at(x,3.6249),.58)
assert.equal(at(x,3.625),1.17)
const light=tracks.find(l=>l.kind==='properties')
const green=series(light,channelsFor(light)[0],1)
assert.equal(at(green,0),.27)
assert(Math.abs(at(green,1)-.365)<1e-9)
assert.equal(at(green,8),.46)
const grade=tracks.find(l=>l.channel==='exposure')
ease(grade,1,'bezier')
const shape=[.2,0,.8,0]
grade.rows[1][3]=shape
assert.deepEqual(decode(encode(graph)),graph)
assert.equal(bezier(shape,.5),.125)
assert.equal(bezier([1,0,0,1],.5),.5)
assert.equal(bezier([0,0,0,0],.21),.21)
assert.deepEqual(interpolated(grade,1).slice(0,2),[1,.19])
assert.equal(at(series(grade,channelsFor(grade)[0]),3.624),.26)
const copy=structuredClone(grade)
copy.rows.splice(1,0,splitValue(copy,.76))
for(let i=0;i<=100;i++){
    const value=l=>at(series(l,channelsFor(l)[0]),i*.02)
    assert.ok(Math.abs(value(copy)-value(grade))<1e-6)
}
for(const bad of [[],[0,.3,.7],[0,0,1,.5,1],[-.1,0,1,1],[0,1,1,3],[0,0,'1',1]]){
    grade.rows[1][3]=bad
    assert.throws(()=>validate(graph),/控制点/)
}
ease(grade,1,'linear')
assert.equal(grade.rows[1].length,3)
assert.doesNotThrow(()=>validate(graph))
const actor={kind:'objects',rows:[[0,[0,0,0],[0,0,0],[1,1,1],true,false],
    [2,[2,4,6],[0,0,120],[3,3,5],false,false]]}
const half=interpolated(actor,1)
assert.deepEqual(half,[1,[1,2,3],[0,0,60],[2,2,3],true,false])
actor.rows[1][5]=true
assert.deepEqual(interpolated(actor,1).slice(1),actor.rows[0].slice(1))
console.log('Eleven Film tracks, cuts, easing handles, quaternion sampling, rollback and retiming passed')
