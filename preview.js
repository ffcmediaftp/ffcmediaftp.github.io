// Decode only embedded JPEGs. Never transmit the RAW, original JPEG or EXIF data.
export function jpegRanges(bytes) {
  const out=[];
  for(let i=0;i+3<bytes.length && out.length<40;i++) {
    if(bytes[i]!==255||bytes[i+1]!==216||bytes[i+2]!==255)continue;
    let p=i+2,w=0,h=0;
    while(p+3<bytes.length && bytes[p]===255) {
      const tag=bytes[p+1], n=bytes[p+2]*256+bytes[p+3];
      if(tag===218) {
        if(w>=120 && h>=80 && w*h<=24000000) {
          for(let k=p+2+n;k+1<bytes.length;k++) {
            if(bytes[k]===255&&bytes[k+1]===217) {
              out.push({start:i,end:k+2,area:w*h});break;
            }
          }
        }
        break;
      }
      if(n<2||p+2+n>bytes.length||tag===217||tag===216)break;
      if([192,193,194].includes(tag)&&n>=8){
        h=bytes[p+5]*256+bytes[p+6];w=bytes[p+7]*256+bytes[p+8];
      }
      p+=2+n;
    }
  }
  return out.sort((a,b)=>b.area-a.area);
}
export async function thumbnail(entry) {
  const file=await entry.handle.getFile();
  if(file.size!==entry.size||file.lastModified!==entry.mtime)return null;
  const buf=new Uint8Array(await file.slice(0,16*1024*1024).arrayBuffer());
  for(const {start,end} of jpegRanges(buf).slice(0,4)){
    let bitmap;
    try {
      bitmap=await createImageBitmap(new Blob([buf.subarray(start,end)],{type:'image/jpeg'}));
      const canvas=document.createElement('canvas');
      const scale=Math.min(1,800/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.round(bitmap.width*scale);
      canvas.height=Math.round(bitmap.height*scale);
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
      for(const quality of [.72,.5,.34]){
        const image=canvas.toDataURL('image/jpeg',quality);
        if(image.startsWith('data:image/jpeg;base64,') && image.length<=160000)return image;
      }
    } catch {} finally {bitmap?.close()}
  }
  return null;
}
