import {contextEvents,program,shadow} from './preview-gl.js'
import {tr,el,log} from './core.js'
import {tint} from './physics-data.js'
import {geometry,vertex,fragment} from './physics-mesh.js'
import {basis} from './physics-space.js'

const size=1024
const color=s=>[1,3,5].map(k=>parseInt(s.slice(k,k+2),16)/255)
const depth=`#version 300 es
precision highp float;
void main(){}`

function mesh(gl,box){
    const points=geometry(box),buffer=gl.createBuffer(),array=gl.createVertexArray()
    gl.bindVertexArray(array)
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
    gl.bufferData(gl.ARRAY_BUFFER,points,gl.STATIC_DRAW)
    for(let i=0;i<2;i++){
        gl.enableVertexAttribArray(i)
        gl.vertexAttribPointer(i,3,gl.FLOAT,false,24,i*12)
    }
    return {array,buffer,count:points.length/6}
}

/** Render actual sampled poses in two passes. The colour pass fits the short side
 * of the canvas, matching the editor's projection and picking convention. */
function pipeline(gl){
    const shapes=[mesh(gl,true),mesh(gl,false),mesh(gl,'plane')]
    const light=program(gl,vertex,depth),view=program(gl,vertex,fragment),map=shadow(gl,size)
    gl.enable(gl.DEPTH_TEST)
    gl.clearColor(.125,.146,.181,1)
    function draw(v,poses,w,h){
        const camera=v.camera,{right,up,forward}=basis(camera)
        const k=Math.min(w,h)/Math.tan(camera.fov*Math.PI/360)
        function pass(shade){
            const {program,u}=shade?light:view
            gl.bindFramebuffer(gl.FRAMEBUFFER,shade?map.fb:null)
            gl.viewport(0,0,shade?size:w,shade?size:h)
            gl.clear(gl.DEPTH_BUFFER_BIT|(shade?0:gl.COLOR_BUFFER_BIT))
            gl.bindTexture(gl.TEXTURE_2D,shade?null:map.tex)
            gl.useProgram(program)
            gl.uniform1i(u('shadowPass'),shade)
            gl.uniform1f(u('scale'),camera.size)
            gl.uniform3fv(u('target'),camera.target)
            function body({p,q,h,r,box},rgb,selected=false,grid=false){
                const item=shapes[r===0?2:box?0:1]
                gl.uniform3fv(u('center'),p)
                gl.uniform4fv(u('rotation'),q)
                gl.uniform3fv(u('extent'),h)
                gl.uniform1f(u('radius'),r)
                if(!shade){
                    gl.uniform1i(u('selected'),selected?1:0)
                    gl.uniform1i(u('grid'),grid?1:0)
                    gl.uniform3fv(u('albedo'),rgb)
                }
                gl.bindVertexArray(item.array)
                gl.drawArrays(gl.TRIANGLES,0,item.count)
            }
            if(!shade){
                gl.uniform1i(u('shadows'),0)
                gl.uniform3fv(u('eye'),camera.pos)
                gl.uniform3fv(u('right'),right)
                gl.uniform3fv(u('up'),up)
                gl.uniform3fv(u('forward'),forward)
                gl.uniform2f(u('focal'),k/w,k/h)
                if(v.grid&&camera.pos[1]>0){
                    const s=camera.size*8
                    body({p:[camera.target[0],0,camera.target[2]],q:[0,0,0,1],
                        h:[s,.001,s],r:0,box:true},[.16,.18,.22],false,true)
                    gl.clear(gl.DEPTH_BUFFER_BIT)
                }
            }
            for(const [i,item] of poses.entries()){
                const b=v.data.bodies[i],floor=item.box&&b.mode==='static'&&item.h[0]>6*item.h[1]&&item.h[2]>4*item.h[1]
                body(item,floor?[.24,.27,.32]:color(tint(i,b)),v.group==='bodies'&&v.index===i,floor&&v.grid)
            }
        }
        pass(true)
        pass(false)
    }
    function destroy(){
        for(const m of shapes){gl.deleteBuffer(m.buffer);gl.deleteVertexArray(m.array)}
        for(const p of [light,view])gl.deleteProgram(p.program)
        gl.deleteFramebuffer(map.fb)
        gl.deleteTexture(map.tex)
    }
    return {draw,destroy}
}

export function renderer(host,refresh){
    const canvas=el('canvas','ph-canvas')
    host.append(canvas)
    const gl=canvas.getContext('webgl2',{alpha:false,antialias:true})
    let device
    function setup(){
        try{if(gl)device=pipeline(gl)}catch(e){log(tr('物理视口 · ','Physics viewport · ')+e.message,'warning')}
        canvas.hidden=!device
        host.dataset.backend=device?'webgl2':'wire'
    }
    setup()
    const stop=contextEvents(canvas,()=>{
        device=null
        canvas.hidden=true
        host.dataset.backend='wire'
        refresh()
    },()=>{setup();refresh()})
    function draw(v,poses,w,h){
        if(!device)return false
        if(canvas.width!==w)canvas.width=w
        if(canvas.height!==h)canvas.height=h
        device.draw(v,poses,w,h)
        return true
    }
    return {draw,close(){
        stop()
        device?.destroy()
        gl?.getExtension('WEBGL_lose_context')?.loseContext()
    }}
}
