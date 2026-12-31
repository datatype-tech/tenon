/** Block size in output pixels. The last row and column include partial blocks. */
export const side=8

/** Preserve exact zeros and upper bounds while disclosing differences smaller than one display unit. */
export function rounded(value,digits=3,upper=null){
    if(value==null)return '—'
    const formatted=value.toFixed(digits)
    const unit=10**-digits
    if(value>0&&+formatted===0)return '<'+unit.toFixed(digits)
    if(value<0&&+formatted===0)return '>' +(-unit).toFixed(digits)
    if(upper!==null&&value<upper&&+formatted===upper)return '>'+(upper-unit).toFixed(digits)
    return formatted
}

/** Validate a half-open rectangle in original pixels before allocating review buffers. */
export function frameRegion(width,height,box){
    const {x,y,w,h}=box??{x:0,y:0,w:width,h:height}
    if(![x,y,w,h].every(Number.isSafeInteger)||x<0||y<0||w<1||h<1||x+w>width||y+h>height)
        throw RangeError('Frame region out of bounds')
    return {x,y,w,h}
}

/** SSIM with uniform non-overlapping windows on Rec.709 luma and population moments.
 * Luma uses integer coefficients. The 8 by 8 intermediate sums fit in exact doubles.
 * @param n Number of pixels in the window, including a partial edge window.
 */
function similarity(x,y,xx,yy,xy,n){
    const a=x/n,b=y/n
    const c1=25500**2,c2=76500**2
    const mean=(2*a*b+c1)/(a*a+b*b+c1)
    const va=Math.max(0,xx/n-a*a),vb=Math.max(0,yy/n-b*b)
    const texture=(2*(xy/n-a*b)+c2)/(va+vb+c2)
    return Math.min(1,Math.max(-1,mean*texture))
}

/** Keep the largest RGB MAE per tile across all matched frames. The map is bounded by
 * the output resolution, independent of sequence length. Equal errors keep the first frame.
 */
export function qualityMap(area){
    const {w,h}=area,cols=Math.ceil(w/side),rows=Math.ceil(h/side)
    const maximum=new Float64Array(cols*rows)
    const position=new Uint32Array(cols*rows)
    position.fill(0xffffffff)
    let worst,weight,pixels,peak
    function block(i){
        const x=i%cols*side,y=Math.floor(i/cols)*side
        return {x:area.x+x,y:area.y+y,w:Math.min(side,w-x),h:Math.min(side,h-y)}
    }
    return {
        cols,rows,maximum,position,area,block,
        begin(){pixels=weight=0;worst=null},
        /** For one contiguous strip aligned to the tile grid. Ignore alpha like the RGB metrics. */
        add(left,right,y,index){
            const lines=left.length/(w*4)
            if(left.length!==right.length||!Number.isInteger(lines)||lines<1||y*w!==pixels||
                y+lines>h||y%side||(lines%side&&y+lines!==h))throw Error('Invalid review strip')
            for(let v=0;v<lines;v+=side){
                const bottom=Math.min(v+side,lines)
                for(let u=0;u<w;u+=side){
                    const end=Math.min(u+side,w)
                    let a=0,b=0,aa=0,bb=0,ab=0,diff=0
                    for(let r=v;r<bottom;r++){
                        const last=(r*w+end)*4
                        for(let i=(r*w+u)*4;i<last;i+=4){
                            const x=2126*left[i]+7152*left[i+1]+722*left[i+2]
                            const z=2126*right[i]+7152*right[i+1]+722*right[i+2]
                            a+=x;b+=z;aa+=x*x;bb+=z*z;ab+=x*z
                            diff+=Math.abs(left[i]-right[i])+Math.abs(left[i+1]-right[i+1])+Math.abs(left[i+2]-right[i+2])
                        }
                    }
                    const count=(bottom-v)*(end-u),mae=diff/(count*3)
                    const ssim=similarity(a,b,aa,bb,ab,count)
                    const k=((y+v)*cols+u)/side
                    if(!worst||mae>worst.mae)worst={...block(k),mae,ssim}
                    if(!peak||mae>peak.mae)peak={...worst,position:index}
                    if(position[k]===0xffffffff||mae>maximum[k]){
                        maximum[k]=mae
                        position[k]=index
                    }
                    weight+=count*ssim
                    pixels+=count
                }
            }
        },
        end(){
            if(pixels!==w*h)throw Error('Incomplete quality map')
            return {ssim:weight/pixels,worstBlock:worst}
        },
        peak:()=>peak
    }
}
