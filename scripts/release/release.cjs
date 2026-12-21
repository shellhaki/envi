// The long cut uses the same timed request and logo rig as the short film.
const {chromium}=require('playwright'),fs=require('node:fs'),{spawn}=require('node:child_process'),{once}=require('node:events');
const stage=require('./launch.cjs');
const out=process.env.HOME+'/Movies/Envi/Release/', assets=(process.env.ENVI_FILM_ASSETS||process.env.HOME+'/Movies/Envi/Source/envi-shots')+'/', fps=60, seconds=46;
fs.mkdirSync(out,{recursive:true});
async function edit({W,H,shots}){
 const {cv,c,v,white,orange,muted,ink,box,line,dot,glow,label,group,avatar,pointer,track,clamp,mix,e,f,time}=window.studio;
 const image=async url=>{const im=new Image();im.src=url;await im.decode();return im};
 const photo={};
 for(const [key,data] of Object.entries(shots))photo[key]=await image(data);
 const short=window.frame;
 let t;
 const green='#6fe1a0',panel='#19191c',stroke='#39393e',gray='#8f8f96';
 function tick(x,y,k,color=green){
  group(k,()=>line([[x-8,y],[x-2,y+6],[x+9,y-7]],color,3));
 }
 function origin(span,x=0,y=0){
  c.setTransform(W/span,0,0,W/span,W/2-x*W/span,H/2-y*W/span);
 }
 function title(str,x,y,size,color=white){label(str,x,y,size,color,620,'center')}
 function mono(str,x,y,size=18,color=white){label(str,x,y,size,color,500,'left',true)}
 function typed(str,a,b){return str.slice(0,Math.ceil(f(a,b)*str.length))}
 function press(x,y,w,text,at,accent=orange){
  const k=e(at-.12,at)-e(at,at+.18);
  group(1,()=>{c.translate(x,y);c.scale(1-.06*k,1-.06*k);box(0,0,w,49,10,accent);title(text,0,0,18,ink)});
  pointer(x+19+74*(1-e(at-.5,at-.05)),y+10+46*(1-e(at-.5,at)),e(at-.48,at-.25)-e(at+.02,at+.21));
 }
 function shell(w,h,y=0){
  c.save();c.shadowColor='#0009';c.shadowBlur=44;c.shadowOffsetY=17;
  box(0,y,w,h,20,panel,stroke);c.restore();
 }
 function terminal(y,w,h,subtitle){
  shell(w,h,y);const top=y-h/2;
  ['#ff6058','#ffbd44','#28c840'].forEach((color,i)=>dot(24+i*19-w/2,top+24,6,color));
  title(subtitle,0,top+24,15,muted);
  line([[-w/2,top+48],[w/2,top+48]],stroke,1)
 }
 function camera(key,cues){
  const [x,y,w]=track(cues);
  origin(w,x,y);
  c.drawImage(photo[key],0,0,1440,900);
 }
 function toggle(x,y,k){
  box(x,y,47,27,14,'#424246');group(k,()=>box(x,y,47,27,14,orange));
  dot(x+mix(-10,10,k),y,10,white)
 }
 function intro(){
  const z=e(.94,1.51),shrink=e(2.18,2.65);
  origin(mix(v?570:853,v?525:716,e(0,1.93)));
  group(1-shrink,()=>{
   terminal(0,510,264,'orbit  —  local');
   mono('$ git commit',-227,-51,20);
   group(e(.27,.52),()=>mono('↳ Plaintext .env blocked',-226,-12,19,'#ff927b'));
   mono(typed('$ envi encrypt',.6,1.03),-226,33,20,orange);
   const cipher='xAk22T5zQ8mDGt9Ksz7dB4pL';
   mono('RESEND_API_KEY=',-227,79,17,muted);
   for(let i=0;i<10;i++)mono(t>1.03+i*.035?cipher[(i+(t<1.58?Math.floor(t*37):0))%cipher.length]:'•',-71+i*12,79,17,z>.5?green:white);
   tick(210,79,e(1.49,1.7))
  });
  group(shrink,()=>box(0,0,510-shrink*416,209-shrink*136,18,orange))
 }
 function signin(){
  const split=e(2.86,3.36),auth=e(3.63,3.96),end=e(4.42,4.88);
  origin(mix(v?548:770,v?504:670,e(2.65,4.3)));
  group(1-end,()=>{
   group(1-split,()=>{box(0,0,94,73,18,orange);line([[-32,-15],[0,8],[32,-15]],ink,4)});
   group(split,()=>{shell(474,290);title(auth>.5?'Two-step verification':'Check your email',0,-92+10*(1-split),27);
    title(auth>.5?'Use your authenticator app':'Enter your six-digit code',0,-54,17,muted);
    press(0,88,400,'Verify and continue',auth>.5?4.47:3.71)
   })
  });
  for(let i=0;i<6;i++){
   const x=(i-2.5)*66*split*(1-end),k=e(3.14+i*.05,3.24+i*.05)-auth+e(3.93+i*.054,4.04+i*.054);
   group(e(2.86,3.22),()=>box(x,11*split,56,61,10,split>.76?ink:orange,stroke));
   group((1-end)*k,()=>title((auth>.5?'231849':'804196')[i],x,11+9*(1-k),29))
  }
  group(end,()=>{box(0,0,54+end*120,58+end*116,17,orange);title('K',0,0,29+end*54,ink)})
 }
 function hardware(){
  let index=Math.min(35,Math.floor((t-4.88)*30));const shot=photo['k'+index];
  const w=Math.max(W,H*shot.width/shot.height)*(1+.1*e(5.65,6.08));
  c.drawImage(shot,(W-w)/2,(H-w*shot.height/shot.width)/2,w,w*shot.height/shot.width);
  group(e(5.52,5.82),()=>{
   origin(v?540:850,0,145*(1-e(5.78,6.08)));
   box(0,0,126,62,13,'#111114ed','#7776');title('⌘ K',0,0,32)
  })
 }
 function overview(){
  camera('overview',[[6.08,952,411,v?680:1170],[6.67,728,422,v?810:1440],[7.65,718,429,v?710:1260]]);
  const k=e(6.43,6.82),out=e(7.36,7.75);
  group(k,()=>{box(720,450,1700,1700,0,'#030305a8');origin(mix(v?625:955,v?550:778,k));
   box(0,0,500,152-out*92,17,panel,stroke);
   group(1-out,()=>{label(typed('agents',6.68,7),-210,-41,23);label('⌘ K',174,-41,17,muted)});
   box(0,29*(1-out),468,56,10,'#35271d');avatar(-202,29*(1-out),5);
   label('Agents',-173,29*(1-out),21,white,580);label('↵',194,29*(1-out),22,orange)
  })
 }
 function create(){
  const a=e(7.75,8.12),b=e(8.58,8.91),m=e(10.03,10.51);
  origin(mix(v?567:850,v?531:795,a),0,35*(1-a));
  shell(484,60+a*320-134*m);
  group(1-m,()=>{
   avatar(-207,-147*a,5);label('New agent',-179,-147*a,22,white,620);
   group(a,()=>{
    box(0,-86,426,52,9,ink,stroke);label(typed('Nika',8,8.39),-191,-86,21);
    label('Project access',-210,-25,17,muted);
    box(-193,16,23,23,6,b>.5?orange:ink,stroke);tick(-193,16,b,ink);
    label('orbit',-166,16,21);label('Includes production',192,16,17,orange,500,'right');
    label('Access expires',-206,75,18);group(e(9,9.25),()=>label('30 minutes',42,75,17,orange));
    toggle(183,75,e(8.96,9.22));
    pointer(-194+375*e(8.76,9.1),18+60*e(8.76,9.1),e(8.29,8.52)-e(9.19,9.42));
    press(0,143,424,'Create agent',9.85)
   })
  });
  group(m,()=>{
   avatar(-192,-74,8);label('Nika',-154,-74,28,white,630);label('Active',144,-74,17,green);
   label('MCP setup',-200,-8,20);mono('envi mcp',-200,58,18);
   press(114,58,178,t>11.2?'Copied':'Copy prompt',11.2)
  });
  const fly=e(11.3,11.93);
  group(fly,()=>{box(114*(1-fly),58*(1-fly),178+fly*336,49+fly*215,12,ink,stroke)})
 }
 function mcp(){
  origin(v?580:838);terminal(0,514,264,'orbit  —  MCP');
  mono('$ envi mcp',-225,-46,21,orange);
  group(e(12.04,12.32),()=>mono('envi_whoami     Nika',-225,1,20));
  group(e(12.31,12.6),()=>mono('envi_connections',-225,45,19,green));
  group(e(12.56,12.83),()=>mono('orbit / development',-225,89,18,muted));
 }
 function batch(){
  const choose=e(19.45,19.82),saved=e(20.62,21.09),shift=e(21.04,21.52);
  origin(v?572:817,0,15-24*e(19,21));
  label('Secrets',-238,-157,31,white,640);
  box(117,-157,243,46,9,ink,stroke);label(shift>.52?'Production':'Development',17,-157,18,shift>.52?orange:white);
  line([[205,-161],[211,-155],[217,-161]],white,2);
  shell(485,248,7);
  box(-201,-75,22,22,5,choose>.6?orange:ink,stroke);tick(-201,-75,choose,ink);
  label('Select all',-178,-75,18);press(130,-75,178,saved>.5?'Saved':choose>.5?'Save selected':'Save all',20.54);
  ['DATABASE_URL','ANALYTICS_ID'].forEach((key,j)=>{
   const y=-2+j*72;line([[-241,y-34],[241,y-34]],stroke,1);
   mono(key,-216,y,18);
   if(j)label('Optional',-70,y,14,muted);
   for(let i=0;i<7;i++)dot(85+i*13,y,3.3*e(19.8+i*.03,20.05+i*.03)*(1-shift),white);
   tick(201,y,saved*(1-shift));
   group(shift,()=>label('Missing',94,y,18,orange))
  });
  pointer(-197,-71,e(19.29,19.51)-e(19.74,19.95));pointer(206,-149,e(20.85,21.16)-e(21.31,21.54));
 }
 function run(){
  origin(v?588:844,0,-20*e(21.99,22.65)+24*e(23.46,24.15));
  terminal(0,531,307,'orbit  —  development');
  mono('envi_readiness',-234,-64,21,orange);
  group(e(21.93,22.16),()=>{tick(203,-64,1);mono('Ready',127,-64,18,green)});
  group(e(22.18,22.48),()=>mono('envi_task  ·  preview',-234,-16,20));
  group(e(22.46,22.76),()=>mono('RESEND_API_KEY   ••••••••',-234,24,18,muted));
  group(e(22.78,23.16),()=>mono('$ npm run dev',-234,68,21,white));
  group(e(23.34,23.62),()=>mono('Ready on localhost:3000',-234,111,19,green));
 }
 function approval(){
  camera('agents',[[24,916,385,v?812:1400],[24.71,902,465,v?906:1120],[25.55,780,492,v?672:985],[26.45,654,540,v?420:695]]);
  pointer(622,549,e(24.89,25.66)-e(26.07,26.36));
  group(e(26,26.37),()=>{
   origin(v?530:831);shell(465,212);
   label('Allow one read?',-201,-66,24,white,630);
   mono('production / MAIL_API_KEY',-201,-16,17,muted);
   press(98,54,185,'Allow one read',26.94);label('Cancel',-191,54,18);
  })
 }
 function access(){
  origin(v?561:820);
  const a=e(27.16,27.53),b=e(28.31,28.82);
  group(1-b,()=>{
   shell(482,206);
   label('Recent activity',-211,-61,20,white,620);avatar(-189,18,9);
   label('Nika',-147,4,22);label('One read approved',-147,38,18,muted);
   tick(195,15,a)
  });
  group(b,()=>{
   title('Project access',0,-165+24*(1-b),30);
   shell(475,233);
   line([[-219,0],[219,0]],stroke,1);
   avatar(-184,-57,9);label('Nika',-138,-66,22);label('30 minutes',-138,-36,17,muted);
   dot(-184,57,25,'#343439');title('AO',-184,57,17);label('Ari',-138,43,22);label('40 minutes',-138,74,17,muted);
   for(const j of [0,1]){
    const k=e(29.26+j*.57,29.52+j*.57),y=-56+j*112;
    box(147,y,125,42,9,k>.6?'#36271a':'#252529',stroke);title(k>.6?(j?'Paused':'Suspended'):(j?'Pause':'Suspend'),147,y,17,k>.6?orange:white)
   }
   pointer(164,-48+112*e(29.46,29.89),e(28.92,29.26)-e(30.03,30.34))
  })
 }
 function vercel(){
  const b=e(31.36,31.92),d=e(32.39,32.98);
  camera('integrations',[[30.52,718,395,v?848:1440],[31.13,507,402,v?548:987],[31.84,345,420,v?345:615]]);
  pointer(350,426,e(31,31.36)-e(31.44,31.78));
  group(b,()=>{
   origin(mix(605, v?546:820,b));
   box(0,0,2000,2000,0,'#0b0b0c');
   shell(465,261+40*d);
   const y=-78-23*d;
   box(-175,y,57,57,10,white);c.drawImage(photo.vercel,-199,y-24,48,48);
   label('Vercel',-130,y,24,white,620);label('Connected',95,y,17,green);
   group(1-d,()=>{label('Import project',-195,-9,18,muted);
    box(-184,59,22,22,5,orange);tick(-184,59,1,ink);label('orbit',-158,58,21);
    press(120,58,143,'Import',32.63)
   });
   group(d,()=>{
    label('orbit',-191,-34,26,white,610);label('Preview',96,-34,21,orange);
    const on=e(33.21,33.51);
    box(-179,25,23,23,5,on>.5?orange:ink,stroke);tick(-179,25,on,ink);
    label('Auto redeploy',-152,25,19);pointer(-174,26,e(32.89,33.24)-e(33.37,33.65));
    group(1-e(34.01,34.4),()=>press(0,95,383,'Enable sync',33.96));
    group(e(34.01,34.48),()=>{
     tick(-178,91,1);label(t<34.68?'Sync queued':'Synced · Redeploy requested',-152,91,19,green)
    })
   })
  })
 }
 function cli(){
  origin(v?584:813);terminal(0,534,203,'orbit  —  Vercel CLI');
  mono(typed('$ envi vercel push --env preview',35.37,36.19),-237,-10,21,white);
  group(e(36.21,36.57),()=>mono('Preview   /   RESEND_API_KEY',-237,53,20,orange));
  tick(221,53,e(36.69,36.95))
 }
 function orbit(){
  const done=e(39.88,40.47),k=e(41.12,41.82);
  origin(v?570:1014,0,0);
  const w=mix(v?490:884,265,k),h=mix(v?630:456,57,k);
  group(1-k,()=>{
   shell(w,h);const y=28-h/2;
   for(let i=0;i<3;i++)dot(28-w/2+17*i,y,5,['#ff635a','#f9bd47','#29c840'][i]);
   box(0,y,262,29,8,'#0d0d0e');title('orbit.example',0,y,14,muted);
   c.save();c.beginPath();c.roundRect(-w/2+1,y+26,w-2,h-55,[0,0,18,18]);c.clip();
   c.fillStyle='#f4f1eb';c.fillRect(-w/2,y+26,w,h);
   const x=v?0:216;
   c.save();c.translate(x,v?-92:22);c.scale(v?.79:1.1,v?.79:1.1);
   const burst=e(37.19,37.91),angle=t*1.46;
   for(let j=0;j<72;j++){
    const n=j/72;c.save();
    c.translate(42*Math.cos(n*4+angle),46*Math.sin(n*4+angle));
    c.rotate(n*2.4+angle*.36);c.beginPath();
    c.ellipse(0,0,(146-46*n)*burst,77*burst,0,0,Math.PI*2);
    c.strokeStyle='hsl('+(16+19*n)+' 97% '+(28+36*n)+'%)';c.lineWidth=3.3;c.stroke();c.restore()
   }
   c.restore();
   const left=v?-194:-389,yy=v?111:-59;
   label('Orbit',left,yy,69,ink,715);
   label(done>.5?'Check your inbox.':'Get early access.',left,yy+63,26,'#45423f',480);
   box(left+188,yy+140,376,58,29,'#fff','#ccbfb4');
   if(done<.5)label(typed('ari@example.com',38.14,39.17),left+22,yy+140,18,ink);
   else label('You’re on the list',left+23,yy+140,20,ink,570);
   const arrow=left+342;
   dot(arrow,yy+140,24,ink);
   if(done>.5)tick(arrow,yy+140,1,orange);
   else{line([[arrow-10,yy+140],[arrow+9,yy+140]],white,2);line([[arrow+2,yy+133],[arrow+9,yy+140],[arrow+2,yy+147]],white,2)}
   pointer(arrow+42*(1-e(39.35,39.88)),yy+146+20*(1-e(39.35,39.88)),e(39.22,39.57)-e(40,40.21));
   c.restore()
  });
  group(k,()=>{box(0,0,330-278*k,56-17*k,9,orange);
   for(const x of [-10,0,10])dot(x,0,3,ink)
   c.beginPath();c.moveTo(-12,-7);c.bezierCurveTo(-12,-7-40*k,12,-7-40*k,12,-7);c.lineWidth=5;c.strokeStyle=orange;c.stroke()
  })
 }
 window.frame=n=>{
  if(n>=13&&n<19.2)return short((n-13)*1.32);
  if(n>=41.82)return short(11.82+n-41.82);
  t=n;time(t);c.setTransform(1,0,0,1,0,0);c.fillStyle='#0a0a0b';c.fillRect(0,0,W,H);
  if(t<2.65)intro();
  else if(t<4.88)signin();
  else if(t<6.08)hardware();
  else if(t<7.75)overview();
  else if(t<11.93)create();
  else if(t<13)mcp();
  else if(t<21.84)batch();
  else if(t<24)run();
  else if(t<27.16)approval();
  else if(t<30.52)access();
  else if(t<35.33)vercel();
  else if(t<37.18)cli();
  else orbit();
  c.setTransform(1,0,0,1,0,0);
  if(v){
   const beats=[
    [0,2.45,'Catch it','before commit.'],
    [2.85,4.83,'Two steps.','One sign-in.'],
    [7.8,10.15,'Give your agent','a time limit.'],
    [10.35,12.94,'Connect','through MCP.'],
    [19.23,21.75,'One project.','Separate secrets.'],
    [21.89,23.97,'Preview the task.','Then run it.'],
    [27.25,30.46,'Pause access','at any time.'],
    [32.02,35.3,'Sync only','what you select.'],
    [35.39,37.14,'Or use','the CLI.']
   ];
   for(const [a,b,first,last] of beats)if(t>=a&&t<b){
    origin(540);
    [first,last].forEach((word,j)=>{
     const on=e(a+j*.095,a+.29+j*.095),off=e(b-.26,b);
     group(on*(1-off),()=>title(word,0,-332+j*46+24*(1-on)-20*off,39,j?orange:white))
    })
   }
  }
  c.setTransform(1,0,0,1,0,0);
  return cv.toDataURL('image/jpeg',.962).split(',')[1]
 }
}
function music(){
 const hz=48000,pcm=Buffer.alloc(seconds*hz*4);
 const {sin,exp,PI}=Math,twopi=2*PI;
 let seed=7,low=0;
 const cues=[.29,.96,1.54,2.51,3.32,3.71,4.47,5.69,6.6,7.56,8.62,9.14,9.86,11.2,12.23,13.77,15.41,17.66,18.67,19.58,20.55,21.28,22.76,23.5,24.52,26,26.94,27.49,29.43,29.98,31.4,32.63,33.29,33.96,34.72,36.62,37.19,39.89,40.22,41.81,42.69,43.6];
 let event=0;
 for(let i=0;i<seconds*hz;i++){
  const t=i/hz,q=t%2,beat=t%.5,hat=t%.25;
  seed=seed*16807%2147483647;const noise=seed/1073741824-1;low+=.1*(noise-low);
  while(event<cues.length&&t>cues[event]+.4)event++;
  for(let ch=0;ch<2;ch++){
   const drop=t>41?Math.max(0,(42-t)):1;
   let a=.088*sin(twopi*(49*beat+1.3*(1-exp(-54*beat))))*exp(-12*beat)*drop;
   a+=noise*(.011*exp(-80*hat)+.024*exp(-50*beat)*Number(q%1>.5))*drop;
   const r=[55,65.406,49,43.654,55,65.406,73.416,49][Math.floor(t/2)%8];
   a+=.062*sin(twopi*r*q)*Math.min(1,q*25,(2-q)*8);
   const n=[6,8,12,9,12,16,8,9][Math.floor(q*4)];
   a+=.025*sin(twopi*n*r*hat)*exp(-17*hat)*(ch===Math.floor(t*4)%2?1:.55);
   for(const m of [3,4,6,9])a+=.019*sin(twopi*(r*m+ch*.23)*q+.18*sin(5*q))*sin(PI*q/2);
   for(let j=event;j<cues.length&&cues[j]<t+.24;j++){
    const x=t-cues[j];a+=low*.093*exp(-14*Math.abs(x));
    if(x>=0)a+=.059*noise*exp(-290*x)+.053*sin(twopi*(460+73*(j%7))*x)*exp(-58*x);
    if(x>=0&&j===7)a+=.17*sin(twopi*144*x)*exp(-36*x)+.095*noise*exp(-55*x)
   }
   pcm.writeInt16LE(Math.round(25500*a*Math.min(1,t*15,(seconds-t)/1.5)),4*i+ch*2)
  }
 }
 fs.writeFileSync(out+'mix.pcm',pcm)
}
(async()=>{
 const proof=process.argv.includes('--proof');
 if(!proof)music();
 const b=await chromium.launch({executablePath:process.env.CHROME});
 const base='web/.next/static/media/',read=file=>fs.readFileSync(file,'base64');
 const font=read(base+fs.readdirSync(base).find(x=>x.endsWith('-s.p.woff2'))),logo=read('web/public/envi-logo-with-text-dark-mode.png');
 const shots={vercel:'data:image/png;base64,'+read('web/public/integrations/vercel.png')};
 for(const file of fs.readdirSync(assets).filter(x=>x.endsWith('.jpg'))){
  const key=file.split('.')[0].replace(/^k0/,'k');
  shots[key]='data:image/jpeg;base64,'+read(assets+file)
 }
 try{
  await Promise.all([[1920,1080,'Wide'],[1080,1920,'Reel']].map(async ([W,H,name])=>{
   const page=await b.newPage();
   await page.evaluate(stage,{W,H,font,logo});await page.evaluate(edit,{W,H,shots});
   const render=async t=>Buffer.from(await page.evaluate(n=>window.frame(n),t),'base64');
   if(proof){
    for(const [j,t] of [1.8,3.55,4.35,5.7,6.95,9.46,11.15,12.83,16.33,20.4,21.62,23.68,24.79,26.73,27.88,30.25,31.35,32.46,33.79,35.1,36.98,39.75,40.82,44.7].entries())fs.writeFileSync('/tmp/'+name+j+'.jpg',await render(t));
    return
   }
   const proc=spawn('ffmpeg',['-y','-loglevel','error','-f','image2pipe','-framerate',String(fps),'-vcodec','mjpeg','-i','-','-f','s16le','-ar','48000','-ac','2','-i',out+'mix.pcm','-c:v','libx264','-threads','4','-preset','veryfast','-crf','15','-pix_fmt','yuv420p','-c:a','aac','-b:a','256k','-movflags','+faststart',out+'Envi-'+name+'.mp4'],{stdio:['pipe','inherit','inherit']});
   const closed=once(proc,'close');
   for(let i=0;i<seconds*fps;i++){
    if(!proc.stdin.write(await render(i/fps)))await once(proc.stdin,'drain');
    if(i%600===0)console.log(name,i)
   }
   proc.stdin.end();if((await closed)[0])throw Error('encode failed')
  }))
 }finally{await b.close()}
})();
