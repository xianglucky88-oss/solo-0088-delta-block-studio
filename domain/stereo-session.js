// 双声道会话入口别名：会话编排仍在 ./session.js（按容器格式分派），
// 素材读取与轨道归一化在 ./stereo-source.js。
export {
  openSession,
  fromSource,
  fromStereoSource,
  openStereoSession,
  audition,
  auditionStereo,
} from './session.js';
export { stereoSource, isStereoSource, stereoTracks } from './stereo-source.js';
export { audioSource } from './input-source.js';
