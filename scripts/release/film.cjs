// Run with Node, Playwright Chromium and ffmpeg. No network or product data.
const {chromium}=require("playwright"), {spawn}=require("node:child_process"),fs=require("node:fs");
const out=process.env.HOME+"/Movies/Envi/";
fs.mkdirSync(out,{recursive:true});
const fps=30,duration=18;
function score(){
 const samples=Buffer.alloc(duration*48000*2);
 let seed=1,last=0;
 for(let i=0;i<samples.length/2;i++){
  const t=i/48000,b=t%.5,h=t%.25,s=t%2,n=Math.floor(t/2),tau=Math.PI*2;
  const root=[55,55,41.203,49,55,65.406,41.203,49,55][n];
  const sin=Math.sin,exp=Math.exp;
  seed=seed*16807%2147483647;
  const noise=seed/1073741824-1;
  let v=.32*sin(tau*(49*b+2.6*(1-exp(-39*b))))*exp(-11*b);
  v+=.22*sin(tau*root*s)*exp(-1.45*s);
  for(const m of [4,6,9,12])v+=.045*sin(tau*root*m*s)*sin(Math.PI*s/2);
  const pitch=root*[8,12,16,18,24,18,16,12][Math.floor(s*4)];
  v+=.095*sin(tau*pitch*h)*exp(-15*h);
  last+=.12*(noise-last);
  v+=noise*.065*exp(-70*h)+last*(.38*exp(-9*(2-s))+.17*exp(-8*s));
  if(t%1>.5)v+=noise*.09*exp(-27*b);
  samples.writeInt16LE(Math.round(30000*Math.tanh(v*1.6)*Math.min(1,(18-t)/1.4)),i*2);
 }
 fs.writeFileSync(out+"beat.pcm",samples);
}
function setup([W,H]){
 const canvas=document.createElement("canvas");canvas.width=W;canvas.height=H;
 const c=canvas.getContext("2d"),portrait=W<H;
 const orange="#ff933a",white="#faf9f6";
 const lines=[["Your secrets.","Your rules."],["Meet your","agents."],["Request keys.","Fill them in."],["Approve","one read."],["Set an","access limit."],["Pause access.","Anytime."],["Connect","Vercel."],["Sync by","environment."],["envi","envisecrets.com"]];
 const tags=["ENVI   /   RELEASE","AGENTS","PLACEHOLDERS","APPROVALS","30 MINUTES","SUSPENDED","INTEGRATIONS","PREVIEW   /   PRODUCTION",""];
 const shapes=[];
 for(let k=0;k<9;k++){
  const pts=[];
  for(let y=-32;y<=32;y++)for(let x=-32;x<=32;x++){
   const r=Math.hypot(x,y),a=Math.abs(x),b=Math.abs(y),key=Math.hypot(x+12,y+6);
   const logo=Math.hypot(Math.max(0,a-19),y+10)<7||Math.hypot(Math.min(a,Math.abs(a-19)),y-10)<7;
   const mask=[
    logo,
    (Math.hypot(Math.max(0,a-14),Math.max(0,b-8))<10&&!(Math.abs(a-10)<3&&b<6))||(a<2&&y<0&&y>-24)||Math.hypot(x,y+24)<4,
    (key<14&&key>7)||(x>=0&&x<27&&(Math.abs(y+6)<4||((x>12&&x<18||x>21)&&y>=-6&&y<4))),
    Math.abs(y-(x<-6?x+18:6-x))<5&&x>-22&&x<24,
    (r>20&&r<25)||(a<2&&y<1&&y>-16)||(Math.abs(y-.65*x)<2&&x>=0&&x<12),
    Math.abs(a-10)<6&&b<20,
    y<19&&y>-26&&a<(y+26)*.577,
    (a<24&&Math.abs(b-12)<4&&((x*y>0)||a<14))||(Math.abs(b-12)<10&&Math.abs(Math.abs(b-12)+a-23)<3&&x*y>0),
    logo][k];
   if(mask)pts.push({x,y});
  }
  shapes.push(pts.sort((a,b)=>Math.atan2(a.y,a.x)-Math.atan2(b.y,b.x)));
 }
 const N=Math.max(...shapes.map(a=>a.length)),clamp=x=>Math.min(1,Math.max(0,x)),ease=x=>x*x*(3-2*x);
 function text(str,x,y,size,color,mono=false){
  c.fillStyle=color;c.font=(mono?"500 ":"700 ")+size+"px "+(mono?"Menlo":"Helvetica Neue,Arial");c.letterSpacing=(mono?1:-size*.056)+"px";
  c.fillText(str,x,y);
 }
 window.draw=t=>{
  const k=Math.floor(t/2),s=t%2,next=Math.min(8,k+1),phase=k===8?0:clamp((s-1.38)/.62);
  const light=k===3||k===6,fg=light?"#101012":white,bg=light?"#f4f3ef":"#09090b";
  c.fillStyle=bg;c.fillRect(0,0,W,H);
  c.textAlign=portrait?"center":"left";
  const tx=portrait?W/2:145,ty=portrait?1210:510;
  const size=portrait?116:118;
  for(let j=0;j<2;j++){
   c.save();const y=ty+j*size;
   c.beginPath();c.rect(0,y-size*.79,W,size);c.clip();
   const offset=1-ease(clamp((s+.08-j*.055)/.36))-ease(clamp((s-1.64+j*.06)/.36))*(k===8?0:1);
   text(lines[k][j],tx,y+size*offset,k===8?(j?42:125):size,j&&(!light)?orange:fg,k===8&&j===1);
   c.restore();
  }
  text(tags[k],tx,ty-170,22,light?"#66401f":orange,true);
  c.save();c.translate(portrait?540:1410,portrait?650:540);
  const burst=Math.sin(phase*Math.PI);
  c.scale(12+burst*4,12+burst*4);
  c.rotate(burst*.22);
  for(let i=0;i<N;i++){
   const at=j=>shapes[j][Math.floor(i*shapes[j].length/N)];
   const p=at(k),q=at(next),f=ease(clamp(phase*1.4-.4*i/N));
   const wave=Math.sin(f*Math.PI),angle=i*2.39996+t*2;
   const z=wave*Math.sin(i*317)*.64,mag=(1+z)*(1+.012*Math.sin(4*t+i/N*6));
   const x=(p.x+(q.x-p.x)*f+wave*16*Math.cos(angle))*mag;
   const y=(p.y+(q.y-p.y)*f+wave*16*Math.sin(angle))*mag;
   c.fillStyle=(k===0||k===8?y>0:k===4?Math.atan2(x,-y)<s*3-3:k===1?y<-19:wave>.2&&i%3===0)?orange:fg;
   c.beginPath();c.arc(x,y,.425*mag,0,Math.PI*2);c.fill();
  }
  c.restore();
  return canvas.toDataURL("image/jpeg",.97).split(",")[1];
 };
}
(async()=>{
 score();
 const browser=await chromium.launch({executablePath:process.env.CHROME});
 try{await Promise.all([[1920,1080,"wide"],[1080,1920,"vertical"]].map(async ([w,h,id])=>{
  const page=await browser.newPage();await page.evaluate(setup,[w,h]);
  const proc=spawn("ffmpeg",["-loglevel","error","-y","-f","image2pipe","-framerate","30","-vcodec","mjpeg","-i","-","-f","s16le","-ar","48000","-i",out+"beat.pcm","-c:v","libx264","-threads","4","-preset","veryfast","-crf","15","-pix_fmt","yuv420p","-c:a","aac","-b:a","192k","-movflags","+faststart",out+id+".mp4"],{stdio:["pipe","inherit","inherit"]});
  const done=new Promise(resolve=>proc.once("close",resolve));
  for(let i=0;i<duration*fps;i++){
   const data=Buffer.from(await page.evaluate(t=>window.draw(t),i/fps),"base64");
   if(!proc.stdin.write(data))await new Promise(resolve=>proc.stdin.once("drain",resolve));
  }
  proc.stdin.end();if(await done)throw Error("encode failed");
 }));}finally{await browser.close()}
})();
