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
