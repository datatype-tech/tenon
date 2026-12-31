"""Generate the installer emblem as a Tenon scene. No external asset downloads."""
from math import pi
from cmath import exp
from pathlib import Path
import shutil
import sys
from mesh import LEFT, RIGHT, Parts, mark, offset


def disk(p,r,n=36):
    return [p+exp(2j*pi*(i+.5)/n)*r for i in range(n)]


def bar(x,y,width,height):
    return [complex(x+i*width,y+j*height) for i,j in ((0,0),(1,0),(1,1),(0,1))]


def detail(parts,path,shift,z):
    """Index marks and recessed hex drives on the two halves of the emblem."""
    dark=((.035,.036,.04),.6,.35)
    nickel=((.29,.28,.27),.94,.26)
    insert=((.006,.006,.007),.25,.55)
    left=path is LEFT
    x=shift+(-1.061 if left else 1.061)
    for y in (-1.06,1.06):
        p=complex(x,y)
        parts.extrude(dark,disk(p,.049),z-.003,z+.002,.0016)
        parts.extrude(nickel,disk(p,.039),z+.002,z+.007,.0019)
        parts.extrude(insert,disk(p,.019,6),z+.007,z+.008,.0004)
    for i in range(21):
        length=.044 if i%5 else .108
        rx=shift+(1.15-length if not left else -1.15)
        parts.extrude(nickel,bar(rx,.045*i-.45,length,.007),z-.001,z+.001,.0003)


def badge(dest):
    dest.mkdir(parents=True,exist_ok=True)
    model=Parts()
    silver=((.60,.62,.64),.77,.245)
    vermilion=((.965,.055,.008),.37,.28)
    iron=((.125,.13,.139),.77,.33)
    black=((.009,.009,.011),.52,.32)
    for path,x,z,color in ((LEFT,-.218,.085,silver),(RIGHT,.218,0,vermilion)):
        edge=mark(path,x)
        model.extrude(color,edge,z-.40,z+.24,.028)
        model.extrude(black,list(offset(edge,.016)),z-.447,z-.40,.006)
        model.extrude(iron,edge,z-.626,z-.447,.014)
        detail(model,path,x,z+.24)
    model.write(dest)
    shutil.copyfile(Path(__file__).with_name('Tenon.tnm'),dest/'Tenon.tnm')


if __name__=='__main__':
    badge(Path(sys.argv[1]))
