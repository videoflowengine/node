import { VideoFlowEngine } from '@videoflowengine/node';

// One client for the whole server. It reads VIDEOFLOWENGINE_API_KEY from the environment.
// This file is only imported by server code (route handlers and server components),
// so the key never reaches the browser.
export const vfe = new VideoFlowEngine();
