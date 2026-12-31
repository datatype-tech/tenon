"""Build the chamfered Tenon mark directly from the two paths of the project's SVG."""
import cmath
import json
from math import sqrt
import struct

LEFT = [4+4j,12.5+4j,12.5+13j,19.5+9.5j,19.5+22.5j,12.5+19j,12.5+28j,4+28j]
RIGHT = [13.7+4j,28+4j,28+28j,13.7+28j,13.7+20.94j,20.7+24.44j,20.7+7.56j,13.7+11.06j]


def turn(a,b,c):
    return ((b-a).conjugate()*(c-a)).imag


def triangles(vertices):
    """Ear clipping for the two concave faces, including the re-entrant dovetail."""
    points=list(vertices)
    while len(points)>2:
        for i,c in enumerate(points):
            a,b=points[i-2],points[i-1]
            if turn(a,b,c)<=0:
                continue
            if any(turn(a,b,d)>=0 and turn(b,c,d)>=0 and turn(c,a,d)>=0
                   for d in points if d not in (a,b,c)):
                continue
            yield a,b,c
            points.pop((i-1)%len(points))
            break
        else:
            raise ValueError("self-intersecting face")


def offset(points,radius):
    for i,p in enumerate(points):
        u,v=p-points[i-1],points[(i+1)%len(points)]-p
        a,b=u/abs(u),v/abs(v)
        yield p+1j*radius*(a+b)/(1+(a.conjugate()*b).real)


class Parts:
    """Write a small glTF using flat normals on milled faces and bevels."""

    def __init__(self):
        self.vertices={}

    def face(self,material,*points):
        a,b,c=points[:3]
        x,y,z=(j-i for i,j in zip(a,b))
        u,v,w=(j-i for i,j in zip(a,c))
        normal=(y*w-z*v,z*u-x*w,x*v-y*u)
        length=sqrt(sum(n*n for n in normal))
        if length<1e-10:
            raise ValueError('degenerate triangle')
        for i in range(2,len(points)):
            for point in (a,points[i-1],points[i]):
                self.vertices.setdefault(material,[]).append((*point,*(n/length for n in normal)))

    def extrude(self,material,path,z0,z1,bevel):
        rim=list(offset(path,bevel))
        for a,b,c in triangles(rim):
            self.face(material,(a.real,a.imag,z1),(b.real,b.imag,z1),(c.real,c.imag,z1))
            self.face(material,(a.real,a.imag,z0),(c.real,c.imag,z0),(b.real,b.imag,z0))
        rings=[(rim,z0),(path,z0+bevel),(path,z1-bevel),(rim,z1)]
        for (low,z),(high,w) in zip(rings,rings[1:]):
            for i,p in enumerate(low):
                a,b,c=low[i-1],high[i],high[i-1]
                self.face(material,(a.real,a.imag,z),(p.real,p.imag,z),
                          (b.real,b.imag,w),(c.real,c.imag,w))

    def write(self,folder):
        layout=[]
        data=bytearray()
        meshes=[]
        attrs=[]
        materials=[]
        for i,((color,metal,rough),vertices) in enumerate(self.vertices.items()):
            start=len(data)
            for row in vertices:
                data.extend(struct.pack('<6f',*row))
            layout.append(dict(buffer=0,byteOffset=start,byteLength=len(data)-start,byteStride=24,target=34962))
            bounds=dict(min=[min(p[j] for p in vertices) for j in range(3)],
                        max=[max(p[j] for p in vertices) for j in range(3)])
            for j in range(2):
                attrs.append(dict(bufferView=i,byteOffset=j*12,count=len(vertices),componentType=5126,
                                  type="VEC3",**(bounds if not j else {})))
            meshes.append(dict(attributes=dict(POSITION=2*i,NORMAL=2*i+1),material=i))
            materials.append(dict(pbrMetallicRoughness=dict(baseColorFactor=[*color,1],
                                     metallicFactor=metal,roughnessFactor=rough)))
        (folder/'Mark.bin').write_bytes(data)
        doc=dict(asset={"version":"2.0","generator":"Tenon"},scene=0,scenes=[dict(nodes=[0])],
                 nodes=[dict(mesh=0)],meshes=[dict(primitives=meshes)],accessors=attrs,materials=materials,
                 buffers=[dict(uri="Mark.bin",byteLength=len(data))],bufferViews=layout)
        (folder/'Mark.gltf').write_text(json.dumps(doc,separators=(',',':'))+'\n')


def mark(path,shift,angle=0):
    return [(p-16-16j).conjugate()*cmath.exp(1j*angle)*.1+shift for p in reversed(path)]
