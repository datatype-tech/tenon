const none=0xffffffff
const assert=condition=>{if(!condition)throw Error('TVG1')}

/** TVG1 stores FNV-1a over the directory and independently over each encoded page. */
function checksum(data,start,length){
    let hash=2166136261
    for(let i=start,end=start+length;i<end;i++)hash=Math.imul(hash^data[i],16777619)
    return hash>>>0
}

/** Validate the postorder tree before allocating any model vertices. Check the same
 * directory bounds, ownership, triangle totals and monotone errors as the renderer.
 */
export function readTVG(data){
    assert(data instanceof Uint8Array&&data.length>=20)
    const view=new DataView(data.buffer,data.byteOffset,data.length)
    const uint=i=>view.getUint32(i,true)
    const float=i=>view.getFloat32(i,true)
    const count=uint(4),source=uint(8),header=20+count*52
    assert(uint(0)===0x31475654&&count<=65535&&count%2===1&&source>0&&source<=524288)
    assert(uint(12)===data.length&&header<=data.length&&checksum(data,20,header-20)===uint(16))
    let at=header,decoded=0
    const nodes=[]
    for(let i=0;i<count;i++){
        const k=20+i*52,center=[float(k),float(k+4),float(k+8)],radius=float(k+12),error=float(k+16)
        const left=uint(k+20),right=uint(k+24),offset=uint(k+28),length=uint(k+32)
        const vertices=uint(k+36),faces=uint(k+40),mask=uint(k+44),hash=uint(k+48)
        const stride=12+(mask&1?12:0)+(mask&2?8:0)+(mask&4?8:0),width=vertices<=256?1:vertices<=65536?2:4
        assert([...center,radius,error].every(Number.isFinite)&&radius>=0&&error>=0)
        assert(faces>0&&faces<=source&&vertices>0&&vertices<=faces*3&&mask<=7)
        assert(offset===at&&length===vertices*stride+faces*3*width&&at+length<=data.length)
        at+=length
        const leaf=left===none&&right===none
        let total=faces
        if(leaf)assert(faces<=96)
        else{
            assert(left<i&&right<i&&left!==right)
            const a=nodes[left],b=nodes[right]
            assert(a.parent===null&&b.parent===null&&faces<=a.faces+b.faces)
            a.parent=b.parent=i
            total=a.total+b.total
            assert(total<=source&&error>=a.error&&error>=b.error)
        }
        const bytes=vertices*40+faces*12
        decoded+=bytes
        nodes.push({i,center,radius,error,left,right,leaf,parent:null,offset,length,vertices,faces,mask,
            hash,stride,width,total,bytes,slots:Math.ceil(faces/32),depth:0,verified:false})
    }
    const root=nodes.at(-1)
    assert(at===data.length&&source===root.total)
    let depth=0
    for(let i=count-2;i>=0;i--){
        const node=nodes[i]
        assert(node.parent!==null)
        node.depth=nodes[node.parent].depth+1
        depth=Math.max(depth,node.depth)
    }
    const index=(node,j)=>{
        const k=node.offset+node.stride*node.vertices+node.width*j
        return node.width===1?data[k]:node.width===2?view.getUint16(k,true):uint(k)
    }
    function verify(node){
        if(node.verified)return
        assert(checksum(data,node.offset,node.length)===node.hash)
        for(let i=node.offset,end=i+node.stride*node.vertices;i<end;i+=4)assert(Number.isFinite(float(i)))
        for(let i=0;i<node.faces*3;i++)assert(index(node,i)<node.vertices)
        node.verified=true
    }
    /** Normalize in double precision before sending coordinates to the GPU. */
    function geometry(selection){
        let count=0
        for(const node of selection){verify(node);count+=node.faces}
        assert(count<=source)
        const out=new Float32Array(count*3*8),scale=root.radius||1
        let at=0
        for(const node of selection){
            for(let i=0;i<node.faces*3;i++){
                const k=node.offset+node.stride*index(node,i)
                for(let j=0;j<3;j++){
                    const x=Math.fround((float(k+j*4)-root.center[j])/scale)
                    assert(Number.isFinite(x))
                    out[at++]=x
                }
                for(let j=0;j<3;j++)out[at++]=node.mask&1?float(k+12+j*4):0
                out[at++]=node.i
                out[at++]=node.depth
            }
        }
        return out
    }
    return {source,root,nodes,decoded,depth,geometry,verify,header}
}
