import assert from 'node:assert/strict'

/** TML may express the same basis with other Euler angles or reflected scale signs. */
export async function transforms(module){
    await module.evaluate()
    const {components,matrix,moved,rounded,differences}=module.namespace
    const check=(actual,want)=>actual.forEach((v,i)=>assert(Math.abs(v-want[i])<2e-9,[i,v,want[i]]))
    for(const x of [-173,0,90,142])for(const y of [-142,-90,-89.99,-20,0,42,89.99,90,170])
        for(const z of [-180,0,75,101])for(const bits of [0,1,2,3,4,5,6,7]){
            const size=[.18,1,4.9012].map((v,i)=>bits&(1<<i)?-v:v)
            const fields={rot:[x,y,z],size,pos:[.123456789123,-.123456789123,123.456789123]}
            const prior=matrix(fields)
            assert.deepEqual(differences(prior,fields),{})
            const pose=components(prior)
            check(matrix(pose),prior)
            const displayed=Object.fromEntries(Object.entries(pose).map(([k,v])=>[k,v.map(rounded)]))
            assert.deepEqual(moved(prior,displayed),prior)
            displayed.pos[1]=.99
            const updated=moved(prior,displayed)
            const expected=prior.slice()
            expected[7]=.99
            assert.deepEqual(updated,expected)
            assert.deepEqual(Object.keys(differences(updated,fields)),['pos'])
        }
    const shear=[1,1,0,3,0,1,0,4,0,0,1,5]
    assert.deepEqual(components(shear),{pos:[3,4,5]})
    assert.deepEqual(moved(shear,{pos:[-1,4,5]}),[1,1,0,-1,0,1,0,4,0,0,1,5])
    assert.throws(()=>differences(shear,{}))
    assert.throws(()=>moved(shear,{pos:[0,NaN,0]}))
    assert.throws(()=>moved(shear,{pos:[0,0,0],size:[0,1,1]}))
}
