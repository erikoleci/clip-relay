// Clip pipeline used by the daily task (run with Claude in Chrome's javascript tool).
// 1) On a youtube.com/watch tab: paste RELAY + MAKE, then
//    await kdMakeClip({start, end, hook, tag, key})   -> records a 9:16 clip and stores it in the relay.
// 2) On a studio.youtube.com upload dialog (…/videos/upload?d=ud): paste RELAY + UPLOAD, then
//    await kdUpload(key, 'file-name.webm')            -> puts the clip into YouTube's file input.

// ---------- RELAY (both tabs) ----------
window.kdRelayInit = async () => { if (window.kdR && window.kdR.ok) return true; const f=document.createElement('iframe'); f.src='https://erikoleci.github.io/clip-relay/relay.html?t='+Date.now(); f.style.display='none'; document.body.appendChild(f); const ok=await new Promise(r=>{const h=e=>{if(e.source===f.contentWindow&&e.data&&e.data.kdrelay==='ready'){removeEventListener('message',h);r(true)}}; addEventListener('message',h); setTimeout(()=>r(false),10000)}); window.kdR={f,ok}; return ok; };
window.kdCall = (msg) => new Promise((res)=>{ const id=Math.random().toString(36).slice(2); const h=e=>{ if(e.source===window.kdR.f.contentWindow && e.data && e.data.id===id){ removeEventListener('message',h); res(e.data);} }; addEventListener('message',h); window.kdR.f.contentWindow.postMessage({...msg,id},'https://erikoleci.github.io'); setTimeout(()=>res({timeout:true}),60000); });

// ---------- MAKE (youtube.com watch tab) ----------
window.kdMakeClip = async ({start, end, hook, tag, key}) => {
  const mp=document.querySelector('#movie_player'); try{ mp.setPlaybackQualityRange('hd1080','hd1080'); }catch(e){}
  const v=document.querySelector('video'); v.pause(); v.volume=0.02; v.muted=false;
  const W=720,H=1280; const c=new OffscreenCanvas(W,H); const g=c.getContext('2d');
  const sm=new OffscreenCanvas(45,80); const sg=sm.getContext('2d');
  const wrap=(t,maxw,font)=>{g.font=font; const out=[]; let line=''; for(const w of t.split(' ')){const tt=line?line+' '+w:w; if(g.measureText(tt).width>maxw&&line){out.push(line); line=w;} else line=tt;} out.push(line); return out;};
  const HF='900 58px "Arial Black", Arial, sans-serif'; const hookLines=wrap(hook,650,HF);
  const draw=(f)=>{
    const vw=f.displayWidth, vh=f.displayHeight;
    const sc=Math.max(45/vw,80/vh); sg.drawImage(f,(45-vw*sc)/2,(80-vh*sc)/2,vw*sc,vh*sc);
    g.imageSmoothingEnabled=true; g.imageSmoothingQuality='high'; g.drawImage(sm,0,0,W,H);
    g.fillStyle='rgba(0,0,0,0.45)'; g.fillRect(0,0,W,H);
    const mh=Math.round(W/(vw*0.84/vh)); const y=Math.round((H-mh)/2)+40;
    g.drawImage(f, vw*0.08,0, vw*0.84,vh, 0,y, W,mh);
    g.textAlign='center'; g.textBaseline='top'; g.font=HF; g.lineJoin='round';
    let ty=y-30-hookLines.length*68;
    for(const l of hookLines){ g.lineWidth=12; g.strokeStyle='#000'; g.strokeText(l,W/2,ty); g.fillStyle='#fff'; g.fillText(l,W/2,ty); ty+=68; }
    g.font='700 30px Arial, sans-serif'; g.lineWidth=7; g.strokeStyle='#000'; g.strokeText(tag,W/2,y+mh+28); g.fillStyle='#ffd34d'; g.fillText(tag,W/2,y+mh+28);
  };
  v.currentTime=start; await new Promise(r=>v.addEventListener('seeked',r,{once:true}));
  const cs=v.captureStream(); const vt=cs.getVideoTracks()[0]; const at=cs.getAudioTracks()[0];
  const gen=new MediaStreamTrackGenerator({kind:'video'}); const wr=gen.writable.getWriter();
  const rec=new MediaRecorder(new MediaStream([gen, at]),{mimeType:'video/webm;codecs=vp9,opus', videoBitsPerSecond:6000000, audioBitsPerSecond:128000});
  const ch=[]; rec.ondataavailable=e=>{if(e.data.size)ch.push(e.data)};
  const rd=new MediaStreamTrackProcessor({track:vt}).readable.getReader();
  rec.start(1000); await v.play();
  let n=0, out=0, lastTs=-1e9, ads=0;
  while(true){
    const {value:f,done}=await rd.read(); if(done)break;
    if(document.querySelector('.ad-showing')) ads++;
    if(f.timestamp-lastTs>=32000){ lastTs=f.timestamp; draw(f); const nf=new VideoFrame(c,{timestamp:f.timestamp}); await wr.write(nf); nf.close(); out++; }
    f.close(); n++;
    if(v.currentTime>=end||v.ended) break;
  }
  rd.cancel(); v.pause(); rec.stop(); await new Promise(r=>rec.onstop=r); vt.stop(); wr.close().catch(()=>{});
  const blob=new Blob(ch,{type:'video/webm'}); window.kdLast=blob;
  await kdRelayInit(); const put=await kdCall({cmd:'put', key, blob});
  return {size:blob.size, in:n, out, dur:end-start, ads, put:put.ok};
};

// ---------- UPLOAD (studio.youtube.com upload dialog) ----------
window.kdUpload = async (key, name) => {
  await kdRelayInit(); const r=await kdCall({cmd:'get',key}); if(!r.blob) return 'no blob';
  const file=new File([r.blob],name,{type:'video/webm'});
  const deep=(root)=>{const out=[]; const walk=n=>{ if(!n) return; if(n.querySelectorAll){ n.querySelectorAll('input[type=file]').forEach(i=>out.push(i)); n.querySelectorAll('*').forEach(e=>{ if(e.shadowRoot) walk(e.shadowRoot); }); } }; walk(root); return out;};
  const inp=deep(document)[0]; if(!inp) return 'no input';
  const dt=new DataTransfer(); dt.items.add(file); inp.files=dt.files; inp.dispatchEvent(new Event('change',{bubbles:true}));
  await kdCall({cmd:'del',key});
  return {size:file.size};
};
