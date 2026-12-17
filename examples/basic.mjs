// Run: VIDEOFLOWENGINE_API_KEY=vfhls_... node examples/basic.mjs ./intro.mp4
import { VideoFlowEngine, VideoFlowEngineError } from '../src/index.mjs';

const file = process.argv[2];
if (!file) { console.error('Usage: node examples/basic.mjs <video file>'); process.exit(1); }

const vfe = new VideoFlowEngine();
try {
    console.log('Minutes left:', (await vfe.credits()).credits_minutes);
    const { id } = await vfe.upload(file, { title: 'SDK example' });
    console.log('Uploaded, video id', id);
    await vfe.waitUntilReady(id, { onProgress: (v) => console.log(' ', v.status, v.progress == null ? '' : Math.round(v.progress) + '%') });
    console.log('Play this:', await vfe.playbackUrl(id));
} catch (e) {
    if (e instanceof VideoFlowEngineError) console.error(`Failed (${e.code}): ${e.message}`);
    else throw e;
    process.exit(1);
}
