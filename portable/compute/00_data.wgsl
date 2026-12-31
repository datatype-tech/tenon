/** The same storage layout feeds WebGPU and Vulkan compute. Nothing in the
 * geometry buffers is ever bound as an index stream or drawn as polygons. */
struct Vertex {
    posNx: vec4f,
    nUv: vec4f,
    uv1: vec2f,
    material: u32,
    tag: u32, /** Mesh.object_id in bits 0..23, water slot in bits 24..31 */
}
struct Node {
    lo: vec3f,
    first: u32,
    hi: vec3f,
    count: u32,
}
struct Ray {
    org: vec3f,
    dir: vec3f,
    near: f32,
    far: f32,
}
struct Hit {
    t: f32,
    uv: vec2f,
    id: u32,
    alpha: f32,
}
struct Surface {
    pos: vec3f,
    normal: vec3f,
    geometric: vec3f,
    base: vec3f,
    emission: vec3f,
    rough: f32,
    metal: f32,
    ao: f32,
    water: u32,
    transmit: f32,
    ior: f32,
    f0: f32,
    absorption: vec3f,
    entering: bool,
}

@group(0) @binding(0) var<storage, read> f: array<vec4f>;
@group(0) @binding(1) var<storage, read> verts: array<Vertex>;
@group(0) @binding(2) var<storage, read> faces: array<u32>;
@group(0) @binding(3) var<storage, read> nodes: array<Node>;
/** The permutation is immutable during tracing. Its small prefix collects page IDs
 * without a ninth binding on WebGPU devices with the default limits. */
struct Traversal {
    sampled: array<atomic<u32>,8192>,
    order: array<u32>,
}
@group(0) @binding(4) var<storage, read_write> traversal: Traversal;
@group(0) @binding(5) var<storage, read> atlas: array<u32>;
@group(0) @binding(6) var<storage, read_write> film: array<vec4f>;
@group(0) @binding(7) var<storage, read_write> outputPixels: array<u32>;
/** The two post passes only bind 0, 6, 7 and 8. Trace and estimate still
 * use at most eight storage bindings on the base WebGPU profile. */
@group(0) @binding(8) var<storage, read_write> filtered: array<u32>;
const MISS = 0xffffffffu;
const PI = 3.14159265359;

const TABLE = 188u;
const MATERIAL_STRIDE = 21u;
fn row(mat:u32, slot:u32) -> vec4f { return f[TABLE + mat * MATERIAL_STRIDE + slot]; }
fn screen() -> vec2u { return vec2u(f[10].xy); }
fn fx() -> u32 { return u32(f[12].x); }
fn safe(v:vec3f) -> vec3f { return v * inverseSqrt(max(dot(v,v),1e-28)); }
fn sqr(x:f32) -> f32 { return x*x; }
fn top(v:vec3f) -> f32 { return max(v.x,max(v.y,v.z)); }
fn bottom(v:vec3f) -> f32 { return min(v.x,min(v.y,v.z)); }
fn tone(v:vec3f) -> vec3f {
    let c=max(v,vec3f(0));
    return sqrt(c/(0.81+c));
}
fn offset(h:Surface) -> vec3f {
    return h.pos + h.geometric * max(4e-5,1.5e-6*top(abs(h.pos)));
}
fn uv(v:Vertex) -> vec4f { return vec4f(v.nUv.zw,v.uv1); }
fn normal(v:Vertex) -> vec3f { return vec3f(v.posNx.w,v.nUv.xy); }
fn pixel(p:vec2f) -> vec2f {
    return (p/vec2f(screen())-0.5)*vec2f(f[2].w,-f[3].w)/f[1].w;
}
fn camera(p:vec2f) -> Ray {
    let q=pixel(p);
    let ortho=f[0].w>0.0;
    let z=f[1].xyz;
    let d=q.x*f[2].xyz+q.y*f[3].xyz;
    let dir=select(safe(z+d),z,ortho);
    return Ray(select(f[0].xyz,f[0].xyz+d,ortho),dir,0.04/max(1e-5,dot(dir,z)),1e9);
}
