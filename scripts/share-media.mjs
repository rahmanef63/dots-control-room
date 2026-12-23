// Only hashes of reviewed public, synthetic captures belong here. No runtime overrides.
import {createHash} from 'node:crypto';

const pins = new Map([
  ['docs/media/agents-table.png', {format:'png',size:75902,width:1440,height:790,frames:1,
    sha256:'847303527acf25ad6e6a7b3416e39a02979c9a9ed5454e33089dc624343b575a'}],
  ['docs/media/agents-kanban.png', {format:'png',size:90812,width:1440,height:790,frames:1,
    sha256:'b164071423edbd0154e403e1b970e1a071aee14d9a6769bc58db8e213e0f428f'}],
  ['docs/media/agent-walkthrough.gif', {format:'gif',size:2454578,width:936,height:637,frames:93,
    sha256:'4508787b52b040b6a1fb617c469308f5542371c74f0d0104e772d9559ef78761'}],
]);
for (const spec of pins.values()) Object.freeze(spec);
export const mediaPaths = Object.freeze([...pins.keys()]);
export function mediaSpec(path) { return pins.get(path); }

const malformed = () => { throw Error('Unexpected demo media format or metadata'); };
const check = b => { if (!b) malformed(); };
const ascii = (b, i, end) => b.toString('latin1', i, end);

// No text, EXIF, ICC, arbitrary app chunks or bytes after the image. The approved
// full-file hash is the identity check; this small structural check is not a decoder.
export function inspectDemoImage(bytes, kind) {
  check(Buffer.isBuffer(bytes) && bytes.length <= 8 * 1024 * 1024);
  if (kind === 'png') {
    check(bytes.length >= 45 && bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])));
    let i=8, seenData=false, chunks=0, width=0, height=0;
    while (i+12<=bytes.length) {
      check(++chunks<=8192);
      const n=bytes.readUInt32BE(i), type=ascii(bytes,i+4,i+8), data=i+8, end=i+12+n;
      check(end<=bytes.length);
      if (chunks===1) {
        check(type==='IHDR' && n===13);
        width=bytes.readUInt32BE(data); height=bytes.readUInt32BE(data+4);
        check(width>0 && height>0 && width<=4096 && height<=4096);
      } else if (type==='IDAT') { seenData=true; }
      else if (type==='IEND') {
        check(n===0 && seenData && end===bytes.length);
        return {width,height,frames:1};
      } else {
        // Allow only bounded numeric/palette records needed for a static image.
        check(!seenData && (type==='PLTE' && n>0 && n<=768 && n%3===0 ||
          type==='tRNS' && n>0 && n<=256 || type==='sRGB' && n===1 && bytes[data]<=3 ||
          type==='gAMA' && n===4 || type==='cHRM' && n===32 || type==='pHYs' && n===9));
      }
      i=end;
    }
    malformed();
  }
  check(kind==='gif' && bytes.length>=14 && ['GIF87a','GIF89a'].includes(ascii(bytes,0,6)));
  const width=bytes.readUInt16LE(6), height=bytes.readUInt16LE(8);
  check(width>0 && height>0 && width<=4096 && height<=4096);
  let i=13, frames=0, loop=false, blocks=0;
  const advance = n => { check(i+n<=bytes.length); i+=n; };
  const next = () => { check(i<bytes.length); return bytes[i++]; };
  const palette = flags => { if (flags&128) advance(3 * (1 << ((flags&7)+1))); };
  palette(bytes[10]);
  while (i<bytes.length) {
    check(++blocks<=65536);
    const type=next();
    if (type===0x3b) { check(frames>0 && i===bytes.length); return {width,height,frames}; }
    if (type===0x21) {
      const label=next();
      if (label===0xf9) { check(next()===4); advance(4); check(next()===0); }
      else if (label===0xff) {
        check(!loop && next()===11 && ascii(bytes,i,i+11)==='NETSCAPE2.0');
        advance(11); check(next()===3 && next()===1); advance(2); check(next()===0); loop=true;
      } else malformed(); // no comments, plaintext, private application data or XMP
    } else if (type===0x2c) {
      check(i+9<=bytes.length && ++frames<=2000);
      const x=bytes.readUInt16LE(i), y=bytes.readUInt16LE(i+2);
      const w=bytes.readUInt16LE(i+4), h=bytes.readUInt16LE(i+6), flags=bytes[i+8];
      check(w>0 && h>0 && x+w<=width && y+h<=height);
      advance(9); palette(flags);
      const bits=next(); check(bits>=2 && bits<=8);
      let n=next(); check(n>0); while(n) { advance(n); n=next(); }
    } else malformed();
  }
  malformed();
}

export function verifyDemoMedia(bytes,path) {
  const spec=mediaSpec(path);
  if(!spec) throw Error('Unapproved demo media path');
  if(bytes.length!==spec.size) throw Error('Unexpected demo media byte length');
  const {width,height,frames}=inspectDemoImage(bytes,spec.format);
  if(width!==spec.width || height!==spec.height || frames!==spec.frames)
    throw Error('Unexpected demo media dimensions or frame count');
  if(createHash('sha256').update(bytes).digest('hex')!==spec.sha256)
    throw Error('Unexpected demo media digest');
}
