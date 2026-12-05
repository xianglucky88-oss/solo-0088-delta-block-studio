export function demoSource() {
  const rate=16000;
  const samples=Float32Array.from({ length:rate*2+173 },(_,index) => {
    const time=index/rate;
    if (time<.26) return 0;
    const body = (.28 + .21*Math.sin(10*time)) * Math.sin(2*Math.PI*(142*time+62*time*time));
    const attack = .35 * Math.exp(-((time-.82)**2)/.0004)*Math.sin(2*Math.PI*760*time);
    return body + attack;
  });
  return { rate, samples };
}

// 双声道合成试听带：以 256 帧块网格划分内容段，覆盖题目中的三种典型
// 关系——左右几乎相同、明显反相、互不相关；并在第 24 段起点放入
// L=满幅正、R=满幅负的极端反相组合，检验中侧变换的范围覆盖。
export function stereoDemoSource() {
  const rate=16000;
  const block=256;
  const frames=rate*2+173; // 32173 帧 = 125 个完整块 + 1 个 173 帧尾块
  const left=new Float32Array(frames);
  const right=new Float32Array(frames);
  const tone=(time,freq,amp,phase=0) => amp*Math.sin(2*Math.PI*(freq*time+phase*time*time));
  for (let i=0; i<frames; i++) {
    const time=i/rate;
    const segment=Math.floor(i/block);
    if (segment<8) {
      // 段 0..7：左右完全相同（配音中常见的单声道式叠录），自动选择
      // 在同失真平局时优先中侧：侧分量为零，只需高质量编码中分量。
      const value=(.30+.08*Math.sin(2*Math.PI*.7*time))*tone(time,196,.9);
      left[i]=value;
      right[i]=value;
    } else if (segment<16) {
      // 段 8..15：明显反相，R ≈ -L，应倾向 MS。
      const value=(.32+.06*Math.sin(2*Math.PI*.5*time))*tone(time,330,.85);
      left[i]=value;
      right[i]=-value;
    } else if (segment<24) {
      // 段 16..23：左右为不同音高，相关性弱，LR 与 MS 由实测失真选择。
      left[i]=tone(time,220,.34)*(.8+.2*Math.sin(2*Math.PI*2*time));
      right[i]=tone(time,440,.30)*(.8+.2*Math.sin(2*Math.PI*1.3*time));
    } else if (segment===24) {
      // 段 24：整段持续极端反相满幅（L=+1 -> 32767，R=-1 -> -32768）。
      left[i]=1;
      right[i]=-1;
    } else {
      // 其余段：左声道复用单声道合成素材的韵律，右声道做轻微去相关。
      if (time>=.26) {
        const body=(.28+.21*Math.sin(10*time))*Math.sin(2*Math.PI*(142*time+62*time*time));
        const attack=.35*Math.exp(-((time-.82)**2)/.0004)*Math.sin(2*Math.PI*760*time);
        const value=body+attack;
        left[i]=value;
        right[i]=value*(.92+.08*Math.sin(2*Math.PI*11*time)) + .05*tone(time,523,.5);
      }
    }
  }
  return { rate, channels:2, tracks:[left,right], left, right, frames };
}
