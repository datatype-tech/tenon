import {tr} from './project-language.js'
/** Observe the WebGL-specific events even in browsers without matching on* properties. */
export function contextEvents(canvas,lost,restored){
    const onLoss=e=>{e.preventDefault();lost()}
    canvas.addEventListener('webglcontextlost',onLoss)
    canvas.addEventListener('webglcontextrestored',restored)
    return ()=>{
        canvas.removeEventListener('webglcontextlost',onLoss)
        canvas.removeEventListener('webglcontextrestored',restored)
    }
}

/** Compile a preview shader and cache uniform locations for each GL context. */
export function program(gl,vertex,source){
    const program=gl.createProgram()
    for(const [type,text] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,source]]){
        const shader=gl.createShader(type)
        gl.shaderSource(shader,text)
        gl.compileShader(shader)
        if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader))
        gl.attachShader(program,shader)
        gl.deleteShader(shader)
    }
    gl.linkProgram(program)
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
    const locations=new Map()
    function u(name){
        if(!locations.has(name))locations.set(name,gl.getUniformLocation(program,name))
        return locations.get(name)
    }
    return {program,u}
}

export function shadow(gl,size){
    const fb=gl.createFramebuffer(),tex=gl.createTexture()
    gl.bindFramebuffer(gl.FRAMEBUFFER,fb)
    gl.bindTexture(gl.TEXTURE_2D,tex)
    gl.texStorage2D(gl.TEXTURE_2D,1,gl.DEPTH_COMPONENT24,size,size)
    const set=(k,v)=>gl.texParameteri(gl.TEXTURE_2D,k,v)
    set(gl.TEXTURE_MIN_FILTER,gl.LINEAR)
    set(gl.TEXTURE_MAG_FILTER,gl.LINEAR)
    set(gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE)
    set(gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL)
    set(gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
    set(gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,tex,0)
    gl.drawBuffers([gl.NONE])
    gl.readBuffer(gl.NONE)
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error(tr('深度纹理不可用','Depth texture unavailable'))
    return {fb,tex}
}
