/** Inspect the same hit that feeds lighting. Match port_attribute, including
 * the triangle hash, so CPU and GPU images can be compared directly. */
fn attributeColor(h:Surface,hit:Hit,z:f32) -> vec3f {
    let face=hit.id;
    let mode=u32(f[9].y);
    switch mode {
        case 1u: { return sqrt(saturate(h.base)); }
        case 2u: { return h.normal*0.5+0.5; }
        case 3u: { return vec3f(8./(8.+z)); }
        case 4u: { return vec3f(h.rough); }
        case 5u: { return vec3f(h.metal); }
        case 6u: { return vec3f(h.ao); }
        case 10u,11u: {
            let base=3u*face;
            let st=uv(verts[faces[base]])*(1.-hit.uv.x-hit.uv.y)
                +uv(verts[faces[base+1u]])*hit.uv.x+uv(verts[faces[base+2u]])*hit.uv.y;
            return vec3f(fract(select(st.xy,st.zw,mode==11u)),0.);
        }
        case 12u: { return tone(h.emission); }
        case 13u: { return vec3f(hit.alpha); }
        default: {
            var x=face+1u;
            if (mode==8u) { x=verts[faces[face*3u]].tag&0xffffffu; }
            if (mode==9u) { x=verts[faces[face*3u]].material+1u; }
            x=(x^(x>>16u))*0x7feb352du;
            x=(x^(x>>15u))*0x846ca68bu;
            return unpack4x8unorm(x^(x>>16u)).zyx;
        }
    }
}
