// Render the request sequence at fixed time steps. Run after building the web app.
const {chromium} = require('playwright');
const fs=require('node:fs'),{spawn}=require('node:child_process'),{once}=require('node:events');
const out=process.env.HOME+'/Movies/Envi/Launch/';
fs.mkdirSync(out,{recursive:true});
const duration=16, fps=60;
async function stage({W,H,font,logo}) {
 const face=await new FontFace("Inter","url(data:font/woff2;base64,"+font+")",{weight:"100 900"}).load();
 document.fonts.add(face);
 const brand=new Image();brand.src="data:image/png;base64,"+logo;await brand.decode();
 const cv=document.createElement('canvas');cv.width=W;cv.height=H;
 const c=cv.getContext('2d',{alpha:false}),v=W<H;
 const white='#f7f7f8',orange='#ff963c',muted='#a6a6aa',ink='#0b0b0c';
 const clamp=x=>Math.max(0,Math.min(1,x)),mix=(a,b,k)=>a+(b-a)*k;
 let t;
 const f=(a,b)=>clamp((t-a)/(b-a)),e=(a,b)=>{const u=f(a,b);return u*u*u*(10-15*u+6*u*u)};
 function group(alpha,fn){if(alpha<=0)return;c.save();c.globalAlpha*=alpha;fn();c.restore()}
 function box(x,y,w,h,r,fill,stroke){
  if(w<=0||h<=0)return;
  c.beginPath();c.roundRect(x-w/2,y-h/2,w,h,r);if(fill){c.fillStyle=fill;c.fill()}
  if(stroke){c.lineWidth=1;c.strokeStyle=stroke;c.stroke()}
 }
 function line(pts,col,w){
  c.lineJoin=c.lineCap='round';c.strokeStyle=col;c.lineWidth=w;c.beginPath();
  pts.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.stroke();
 }
 function label(str,x,y,size,color=white,weight=500,align='left',mono=false){
  c.font=weight+' '+size+'px '+(mono?'Menlo,monospace':'Inter');c.textAlign=align;
  c.letterSpacing=(mono?0:-size*.035)+'px';c.fillStyle=color;c.fillText(str,x,y+size*.36);
 }
 function dot(x,y,r,col){if(r>0)box(x,y,2*r,2*r,r,col)}
 function glow(x,y,r,alpha){
  group(alpha,()=>{const g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,'#ff7918');g.addColorStop(1,'#ff791800');c.fillStyle=g;c.fillRect(x-r,y-r,r*2,r*2)})
 }
 function avatar(x,y,d){
  for(let i=0;i<25;i++){
   const u=i%5,j=Math.floor(i/5),on=['10101','01110','11011','11111','01010'][j][u]==='1';
   dot(x+(u-2)*d,y+(j-2)*d,d*(on?.4:.21),on?orange:'#724223');
  }
 }
 function pointer(x,y,k){
  group(k,()=>{c.translate(x,y);c.scale(.86,.86);c.shadowBlur=6;c.shadowColor='#000a';
   line([[0,0],[3,25],[9,19],[15,30],[20,27],[14,16],[23,15],[0,0]],ink,2);c.fillStyle=white;c.fill()})
 }
 function track(keys){
  let a=keys[0];for(const b of keys.slice(1)){if(t<=b[0])return b.slice(1).map((n,i)=>mix(a[i+1],n,e(a[0],b[0])));a=b}
  return a.slice(1);
 }
 window.studio={cv,c,v,white,orange,muted,ink,box,line,dot,glow,label,group,avatar,pointer,track,clamp,mix,e,f,time:n=>{t=n}};
 window.frame=sec=>{
  t=sec;
  c.fillStyle='#080809';c.fillRect(0,0,W,H);
  const wash=c.createRadialGradient(W*.48,H*.45,0,W*.48,H*.45,Math.max(W,H)*.53);
  wash.addColorStop(0,'#151517');wash.addColorStop(1,'#070708');
  group(1-e(7.4,9.2),()=>{c.fillStyle=wash;c.fillRect(0,0,W,H)});
  c.save();c.translate(W/2,H/2);
  const p=e(.94,1.9),opening=e(3.2,3.69),close=e(5.12,5.82),guide=opening-close;
  const fy=v?64:0,fx=v?-67:67,bx=v?158:320,by=fy;
  const press=e(7.34,7.47)-e(7.47,7.65),shrink=e(7.5,8.17),lock=e(8.32,9.07);
  const home=e(8.01,9.13);
  const [cx,cy,span]=track([
   [0,-99,0,v?588:760],[.88,-89,0,v?548:632],
   [1.97,0,-30,v?540:1040],[2.7,0,-23,v?530:1000],
   [3.75,v?0:-23,v?107:53,v?530:945],[4.97,v?0:-15,v?113:54,v?508:907],
   [5.97,v?0:143,fy,v?510:568],[6.45,v?5:146,fy,v?490:548],
   [7.32,bx-24,by,v?314:368],[7.55,bx-14,by,v?300:355],
   [8.42,bx,by,v?239:376],[9.41,bx,by-11,v?360:633]
  ]);
  const lens=e(5.33,5.93)-e(7.65,8.32);
  const scale=W/span;c.scale(scale,scale);c.translate(-cx,-cy);
  const left=v?-212:-395,top=v?-114:-116,wide=v?459:830;
  const keyX=mix(-120,left+5,p),keyY=mix(0,v?-16:-15,p),size=mix(31,22,p);
  group(1-e(.95,1.48),()=>{
   label('const mail = new Resend(', -338,-60,31,'#646469',400,'left',true);
   label('process.env.',-344,0,31,'#a1a1a7',400,'left',true);
   label(');',-338,60,31,'#646469',400,'left',true);
   label('await mail.emails.send({',-338,120,31,'#39393e',400,'left',true);
  });
  group(1-e(7.58,8.28),()=>{
   // The code selection is also the request panel. Its anchor follows the identifier.
   const length=281*e(.08,.67),height=v?229:177;
   c.save();c.shadowColor='rgba(0,0,0,'+(.5*p)+')';c.shadowBlur=28;c.shadowOffsetY=12;
   box(mix(-128+length/2,0,p),mix(0,top+(height+guide*144)/2,p),mix(length,wide,p),mix(48,height+guide*144,p),mix(5,17,p),'#19191b',p>.15?'#39393e':null);c.restore();
   group(1-p,()=>box(-128+length/2,0,length,48,5,'#ff943e42'));
   group(e(1.34,1.99)*(1-.87*lens),()=>{
    label('waitlist',left,top-46,21,white,550);
    label('/',left+88,top-46,21,'#616165');
    label('development',left+108,top-46,21,muted);
    box(0,top+31,wide-2,60,[16,16,0,0],'#2d2119');
    c.beginPath();c.arc(left+17,top+30,7,0,Math.PI*2);c.lineWidth=2;c.strokeStyle=orange;c.stroke();
    line([[left+12,top+35],[left+3,top+44],[left+3,top+39]],orange,2);
    label('Agent requests',left+35,top+30,20,white,620);
    label('0 of 1 required ready',-left-5,top+31,16,'#e4c9af',460,'right');
    line([[-wide/2,top+61],[wide/2,top+61]],'#433226',1);
   });
   group(1-(v?.45:.89)*lens,()=>label('RESEND_API_KEY',keyX,keyY,size,white,600,'left',true));
   group(e(1.53,2.04)*(1-.85*lens),()=>{
    const y=keyY+33;avatar(left+15,y,4.1);label('Nika',left+33,y,17,muted);
    const touch=e(3.02,3.18)-e(3.18,3.37);
    label('Setup guide',left+89,y+touch*2,17,orange,560);
    line([[left+195,y-2+4*guide],[left+200,y+3-6*guide],[left+205,y-2+4*guide]],orange,1.8);
   });
   const gy=v?128:52;
   group(guide,()=>{
    const y=gy-16*(1-guide);
    box(0,y+49,wide-32,135,10,'#232326');
    label('What it’s for',left+17,y+6,16,muted,550);
    label('Send waitlist confirmations.',left+17,y+33,19);
    label('How to get it',left+17,y+67,16,muted,550);
    label('Resend   /   API Keys   /   Create API Key',left+17,y+94,18,white,500);
   });
   group(e(1.52,2.05),()=>{
    const width=v?276:322,focus=e(5.6,5.95)-e(6.8,7.29);
    box(fx,fy,width,54,9,'#101012','#45454a');
    group(focus,()=>box(fx,fy,width,54,9,null,'#f4a665'));
    group(1-e(5.96,6.12),()=>label('Enter missing value',fx-width/2+16,fy,17,'#95959c',430));
    for(let i=0;i<16;i++){
     const start=6+i*.022,r=e(start,start+.094);
     dot(fx-width/2+20+i*12,fy,3.4*r,white);
    }
    group(focus,()=>box(fx-width/2+15+12*Math.floor(f(6,6.35)*16),fy,1.2,21,0,orange));
   });
  });
  group(1-home,()=>{
   const [x,y]=track([[2.21,left+249,102],[3.07,left+167,16],[3.42,left+167,16],[4.04,left+271,129]]);
   pointer(x,y,e(2.22,2.55)-e(3.45,3.82));

  });
  c.restore();
  // Carry the button from its camera coordinates into the lock and then the wordmark.
  c.save();c.translate(W/2,H/2);
  const unit=mix(scale,v?4.0:4.05,home);
  c.translate((bx-cx)*scale*(1-home),(by-cy)*scale*(1-home));
  c.scale(unit,unit);
  const expand=e(9.28,9.98),compact=e(11.02,11.68),brandIn=e(12.15,12.92);
  const reveal=e(13,13.72);
  const buttonWidth=mix(136,54,shrink)*(1-.05*press);
  const dx=-expand*(v?0:98)+compact*(v?0:98)-reveal*57;
  const dy=lock*9-expand*(v?16:0)+compact*(v?16:0)-brandIn*18;
  const factor=1-expand*.6+compact*.6-brandIn*.27;
  group(e(1.67,2.12),()=>{
   c.translate(dx,dy);c.scale(factor,factor);
   glow(0,0,95,.07+.11*shrink-.16*brandIn);
   // The check splits into the lock pins as the shackle rises.
   const bent=e(8.17,8.92);
   group(1-brandIn,()=>{
    c.beginPath();c.moveTo(-12,-7);
    c.bezierCurveTo(-12,-7-40*bent,12,-7-40*bent,12,-7);
    c.strokeStyle=orange;c.lineCap='round';c.lineWidth=5*bent+.01;c.stroke();
   });
   const bw=mix(buttonWidth,52,lock)+brandIn*9,bh=mix(54*(1-.05*press),39,lock)-brandIn*22;
   box(0,0,bw,bh,mix(9,27,shrink)-lock*18,brandIn===1?white:orange);
   group(brandIn,()=>box(0,0,bw,bh,9,white));
   group(1-e(7.5,7.81),()=>label('Save value',0,0,18,ink,635,'center'));
   const check=e(7.82,8.14);
   group(check,()=>{
    const split=e(8.35,8.85);
    const pts=[[-10,0],[mix(-3,0,split),7*(1-split)],[mix(-3,11,check)-split,mix(7,-8,check)*(1-split)]];
    if(split<1)line(pts,ink,4*(1-split));
    if(split<1)for(const [x,y] of pts)dot(x,y,2+split,ink);
   });
   for(let j=-1;j<=1;j++){
    const d=e(12.14+(j+1)*.045,12.85+(j+1)*.045);
    dot(j*mix(10,22,d),d*33,mix(3,8.4,d)*e(8.68,8.85),ink);
    group(e(12.3,12.56),()=>dot(j*mix(10,22,d),d*33,mix(3,8.4,d),['#ff6a27',orange,'#ffb567'][j+1]));
   }
  });
  pointer((bx+mix(-160,19,e(6.58,7.3))-cx)*scale/unit,(by+mix(76,9,e(6.58,7.3))-cy)*scale/unit,e(6.57,6.9)-e(7.49,7.79));
  group(1-e(10.96,11.37),()=>{
   const words=['Keep','secrets','out','of','chat.'];
   let x=v?-109:dx+26*factor+10;
   words.forEach((w,i)=>{
    const u=e(9.63+i*.075,9.99+i*.075);
    group(u,()=>label(w,x,(v?38:0)+8*(1-u),v?19:18,i===4?orange:white,550));
    c.font='550 '+(v?19:18)+'px Inter';c.letterSpacing='-.7px';x+=c.measureText(w).width+5;
   });
  });
  if(reveal>0){
   c.save();c.beginPath();c.rect(dx+29,-60,170,120);c.clip();
   const h=55;
   c.drawImage(brand,brand.width*.34,0,brand.width*.66,brand.height,dx+29-110*(1-reveal),-30,110,h);
   c.restore();
  }
  group(e(13.6,14.15),()=>label('Envi Agents',0,47,12,white,520,'center'));
  c.restore();
  // Edge falloff during the macro move keeps cropped interface chrome quiet.
  group(lens*.8,()=>{
   const shade=c.createLinearGradient(0,0,W,0);
   shade.addColorStop(0,'#080809');shade.addColorStop(.14,'#08080900');
   shade.addColorStop(.86,'#08080900');shade.addColorStop(1,'#080809');
   c.fillStyle=shade;c.fillRect(0,0,W,H);
  });
  return cv.toDataURL('image/jpeg',.975).split(',')[1];
 };
}
function soundtrack(){
 const rate=48000,pcm=Buffer.alloc(duration*rate*4),tau=Math.PI*2;
 let seed=33,noise=0;
 const events=[.08,.67,1.49,2,3.15,3.43,5.35,5.89,6.03,6.15,6.27,7.43,7.51,8.11,8.86,9.65,11.48,12.67,13.6];
 for(let i=0;i<duration*rate;i++){
  const t=i/rate;
  seed=seed*16807%2147483647;
  const white=seed/1073741824-1;noise+=.051*(white-noise);
  const sin=Math.sin,exp=Math.exp;
  for(let ch=0;ch<2;ch++){
   let sample=0;
   for(let j=0;j<4;j++){
    const u=t-4*j;if(u<0||u>6)continue;
    const notes=[[65.406,130.81,196,246.94,293.66],[55,130.81,164.81,220,293.66],[43.65,130.81,174.61,220,329.63],[65.406,98,164.81,196,293.66]][j];
    const a=(1-exp(-3*u))*Math.min(1,(6-u)/2);
    for(const [k,hz] of notes.entries()){
     sample+=a*(k===0?.072:.023)*sin(tau*(hz+ch*k*.045)*u+.27*sin(1.4*u+k));
    }
    for(let m=0;m<8;m++){
     const dt=u-m*.5;if(dt<0||dt>1.9)continue;
     const hz=notes[[2,4,1,3,2,3,1,4][m]]*2;
     sample+=(m%2===ch?.035:.021)*sin(tau*hz*dt)*exp(-3.4*dt)*(1-exp(-110*dt));
    }
   }
   for(const [j,at] of events.entries()){
    const s=t-at;
    if(s<-.4||s>.7)continue;
    if([2,5,6,13,14,16,17].includes(j))sample+=.16*noise*exp(-10*Math.abs(s));
    if(s>=0){
     sample+=.06*white*exp(-290*s)+.058*sin(tau*(500+j*61)*s)*exp(-95*s);
     if([2,4,11,13,17].includes(j))sample+=.14*sin(tau*(53*s+.95*(1-exp(-45*s))))*exp(-13*s);
    }
   }
   const fade=Math.min(1,t*12,(duration-t)/1.4);
   pcm.writeInt16LE(Math.round(sample*fade*24500),4*i+ch*2);
  }
 }
 fs.writeFileSync(out+'score.pcm',pcm);
}
module.exports=stage;
if(require.main===module)(async()=>{
 const stills=process.argv.includes('--proof');
 if(!stills)soundtrack();
 const b=await chromium.launch({executablePath:process.env.CHROME});
 try{
  const base='web/.next/static/media/';
  const font=fs.readFileSync(base+fs.readdirSync(base).find(x=>x.endsWith('-s.p.woff2')),'base64');
  const logo=fs.readFileSync('web/public/envi-logo-with-text-dark-mode.png','base64');
  await Promise.all([[1920,1080,'Landscape'],[1080,1920,'Vertical']].map(async ([W,H,name])=>{
   const page=await b.newPage();
   await page.evaluate(stage,{W,H,font,logo});
   const render=async t=>Buffer.from(await page.evaluate(n=>window.frame(n),t),'base64');
   if(stills){
    for(const [i,t] of [.69,1.42,2.27,3.92,5.94,6.56,7.37,8.1,9.15,10.4,12.88,14.4].entries())fs.writeFileSync('/tmp/'+name+i+'.jpg',await render(t));
    return;
   }
   const enc=spawn('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-framerate',String(fps),'-vcodec','mjpeg','-i','-','-f','s16le','-ar','48000','-ac','2','-i',out+'score.pcm','-c:v','libx264','-threads','4','-preset','veryfast','-crf','15','-pix_fmt','yuv420p','-c:a','aac','-b:a','256k','-movflags','+faststart',out+'Envi-Agents-'+name+'.mp4'],{stdio:['pipe','inherit','inherit']});
   const closed=once(enc,'close');
   for(let i=0;i<fps*duration;i++){
    if(!enc.stdin.write(await render(i/fps)))await once(enc.stdin,'drain');
   }
   enc.stdin.end();if((await closed)[0])throw Error('Encoder failed');
  }));
 }finally{await b.close()}
})();
