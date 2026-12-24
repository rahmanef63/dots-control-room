// Only hashes of reviewed public, synthetic captures belong here. No runtime overrides.
import {createHash} from 'node:crypto';

const pins = new Map([
  ['docs/media/agents-table.png', {format:'png',size:75902,width:1440,height:790,frames:1,
    sha256:'847303527acf25ad6e6a7b3416e39a02979c9a9ed5454e33089dc624343b575a'}],
  ['docs/media/agents-kanban.png', {format:'png',size:90812,width:1440,height:790,frames:1,
    sha256:'b164071423edbd0154e403e1b970e1a071aee14d9a6769bc58db8e213e0f428f'}],
  ['docs/media/agent-walkthrough.gif', {format:'gif',size:2454578,width:936,height:637,frames:93,
    sha256:'4508787b52b040b6a1fb617c469308f5542371c74f0d0104e772d9559ef78761'}],
  ['docs/media/public-chat.png', {format:'png',size:128431,width:1440,height:900,frames:1,
    sha256:'aa0065284af69ee6651110fc8c56bba7701009f7d3eb9ae79a3b37e4b9de9818'}],
  ['docs/media/public-inspector.png', {format:'png',size:42696,width:390,height:844,frames:1,
    sha256:'eab03d386d7e72df7c29c17915bcdeef349ce990f06960e108704c078852d7dd'}],
  ['docs/media/public-agents-table.png', {format:'png',size:159482,width:1440,height:900,frames:1,
    sha256:'d04b2af666e9ed42683e01f7a103f4ea87c2dee709dcdab0404718458671f618'}],
  ['docs/media/public-agents-kanban.png', {format:'png',size:169159,width:1440,height:900,frames:1,
    sha256:'16701a7ea3b3ef93f158677162e51fe5de8ee12b313771f14b9736d0cfc2759d'}],
  ['docs/media/public-history.png', {format:'png',size:147590,width:1440,height:900,frames:1,
    sha256:'a03fabf2fef9faa5ef3d2fd93dbad9e7326fb7c019c4cd981a33139fb1084f4f'}],
  ['docs/media/public-workflow.gif', {format:'gif',size:301582,width:960,height:600,frames:78,
    sha256:'67d486464e83dee7081aa5e0f27bbecfbec2d2a0e5078718eceb0f3e4cbb9ac8'}],
  ['docs/media/v36-agents-kanban.png', {format:'png',size:145927,width:1440,height:900,frames:1,
    sha256:'43065733b138236d1724d4a5e473223f969d2e9e281f7da3e4e5ca7aeb349b88'}],
  ['docs/media/v36-agents-table.png', {format:'png',size:147948,width:1440,height:900,frames:1,
    sha256:'67321925bc20de39f35c3e8605c2c47058426cbf894f939899bcbcda5541dd15'}],
  ['docs/media/v36-chat.png', {format:'png',size:150326,width:1440,height:900,frames:1,
    sha256:'9fdf6e9df39ba69a640e87536312f05b95b83dc26cd2b2f35190ed392e7b8011'}],
  ['docs/media/v36-history.png', {format:'png',size:154218,width:1440,height:900,frames:1,
    sha256:'23cf952e889ed9c835ad3942da98c4d040705312e231eca958ab89756594c1c6'}],
  ['docs/media/v36-mobile-chat.png', {format:'png',size:51886,width:390,height:844,frames:1,
    sha256:'50c7be5f5d32117b20e37a10233cbbcadd41f1964d27cb51e71e2df3ca5e48cc'}],
  ['docs/media/v36-mobile-inspector.png', {format:'png',size:60729,width:390,height:844,frames:1,
    sha256:'1a454111d428acdf2b1114adb50089da7bcc042edfbc170b9a3f2ee590d1b014'}],
  ['docs/media/v36-tree.png', {format:'png',size:164220,width:1440,height:900,frames:1,
    sha256:'4a5732b77a9d26cd13dead8b510b7fa5c8eedc9fb68653f8e81e7e42783d54c4'}],
  ['docs/media/v36-workflow.gif', {format:'gif',size:793654,width:1088,height:680,frames:144,
    sha256:'f807c20a515991f97219697d949f6c7811d55025e5c4bbce84773eb8683a9bcc'}],
  ['docs/media/v44-agents-kanban.png', {format:'png',size:145895,width:1440,height:900,frames:1,
    sha256:'a642cc0c8c11d5f39d4b38114dfc44423e14065d74083b75d6d3b47f2508999b'}],
  ['docs/media/v44-agents-table.png', {format:'png',size:149150,width:1440,height:900,frames:1,
    sha256:'26d864874f69dff8a6c1c6f53f326616a355e91bbde6070255e503468b734ed3'}],
  ['docs/media/v44-chat.png', {format:'png',size:155364,width:1440,height:900,frames:1,
    sha256:'09e337b9612d4a3d84dc9fb497a13c7ca48c7ada84afb203e00ae2bfec764b3b'}],
  ['docs/media/v44-history.png', {format:'png',size:161390,width:1440,height:900,frames:1,
    sha256:'db4447ef32220ec09ac505bd77dc1fc13fad65bad7f16bf5c28bd13b0a623e10'}],
  ['docs/media/v44-mobile-chat.png', {format:'png',size:52112,width:390,height:844,frames:1,
    sha256:'5d596efcbf1fdc2d924ab976caeac63b1490a7015411c43ae980651ff0467f3a'}],
  ['docs/media/v44-mobile-inspector.png', {format:'png',size:56185,width:390,height:844,frames:1,
    sha256:'e6232e089a177de2bbd354625199bcb29892c9ee9ddc06ffdf68d482a3719c89'}],
  ['docs/media/v44-tree.png', {format:'png',size:162598,width:1440,height:900,frames:1,
    sha256:'24198e20ed2742d14678739d2d2f95af9d88610bb8caee80f4f670b085781adb'}],
  ['docs/media/v44-workflow.gif', {format:'gif',size:832596,width:1088,height:680,frames:144,
    sha256:'612f9c093921587c12b297fcc2b9d4cd298a49c48bcd9d1d1142f737f0adba58'}],
]);
for (const spec of pins.values()) Object.freeze(spec);
export const mediaPaths = Object.freeze([...pins.keys()]);
// A current README can present one reviewed generation while older artifacts
// remain pinned for checks against the same repository's public history.
export const mediaGalleries = Object.freeze([
  Object.freeze(mediaPaths.filter(path=>!path.startsWith('docs/media/public-')&&!path.startsWith('docs/media/v36-')&&!path.startsWith('docs/media/v44-'))),
  Object.freeze(mediaPaths.filter(path=>path.startsWith('docs/media/public-'))),
  Object.freeze(mediaPaths.filter(path=>path.startsWith('docs/media/v36-'))),
  Object.freeze(mediaPaths.filter(path=>path.startsWith('docs/media/v44-'))),
].filter(group=>group.length));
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
