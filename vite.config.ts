import { defineConfig, type Plugin } from 'vite';
import { fileURLToPath } from 'node:url';
import { spawn, execFileSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdirSync, renameSync, rmSync } from 'node:fs';

const here = (name: string) => fileURLToPath(new URL(`./${name}`, import.meta.url));

/**
 * Dev-server endpoints for export.html: frames are POSTed as raw RGBA pixels and piped straight into
 * ffmpeg (with the song as the audio track).
 *   POST /__render/start?fps=24&w=1920&h=1080&t0=0&frames=N   POST /__render/frame (body: w*h*4 RGBA bytes)   POST /__render/end
 *
 * Each render writes its own render/.<name>-<time>.partial.mp4 and is only renamed to render/<name>.mp4
 * after ffmpeg exits cleanly and the result has the expected number of frames, so an abandoned or
 * overlapping render can never corrupt the finished file.
 */
function renderPipe(): Plugin {
  interface Job { ff: ChildProcessWithoutNullStreams; tmp: string; out: string; frames: number; sent: number; closed: Promise<number | null> }
  let job: Job | null = null;
  const kill = (j: Job | null) => { if (j) { j.ff.kill('SIGKILL'); rmSync(j.tmp, { force: true }); } };
  process.on('exit', () => kill(job));
  const body = (req: import('node:http').IncomingMessage) => new Promise<Buffer>((res, rej) => {
    const parts: Buffer[] = [];
    req.on('data', c => parts.push(c));
    req.on('end', () => res(Buffer.concat(parts)));
    req.on('error', rej);
  });
  return {
    name: 'crab-render-pipe',
    apply: 'serve',
    configureServer(server) {
      server.httpServer?.on('close', () => { kill(job); job = null; });
      server.middlewares.use('/__render', async (req, res) => {
        try {
          const url = new URL(req.url ?? '/', 'http://x');
          const q = (k: string, d: string) => url.searchParams.get(k) ?? d;
          if (url.pathname === '/start') {
            kill(job);
            const name = q('name', 'the-crab').replace(/[^\w-]/g, '');
            mkdirSync(here('render'), { recursive: true });
            const tmp = here(`render/.${name}-${Date.now()}.partial.mp4`);
            const ff = spawn('ffmpeg', [
              '-y', '-loglevel', 'error',
              '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${q('w', '1920')}x${q('h', '1080')}`, '-framerate', q('fps', '24'), '-i', '-',
              '-ss', q('t0', '0'), '-i', here('public/the-crab.mp3'),
              // apad: the picture runs past the song (end card), so pad the audio with silence and
              // let -shortest end the file with the last video frame.
              '-map', '0:v', '-map', '1:a', '-af', 'apad', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p',
              '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', tmp,
            ]);
            ff.stderr.on('data', d => server.config.logger.warn(`[render] ${d}`));
            const closed = new Promise<number | null>(r => ff.on('close', code => r(code)));
            job = { ff, tmp, out: here(`render/${name}.mp4`), frames: +q('frames', '0'), sent: 0, closed };
            res.end('ok');
          } else if (url.pathname === '/frame') {
            const px = await body(req);
            const j = job;
            if (!j) throw new Error('no render in progress (was it restarted?)');
            if (!j.ff.stdin.write(px)) await new Promise(r => j.ff.stdin.once('drain', r));
            j.sent++;
            res.end('ok');
          } else if (url.pathname === '/end') {
            const j = job;
            job = null;
            if (!j) throw new Error('no render in progress');
            j.ff.stdin.end();
            const code = await j.closed;
            if (code !== 0) throw new Error(`ffmpeg exited with ${code}`);
            // Count the frames actually in the file before calling it done.
            const got = +execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-count_packets',
              '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', j.tmp]).toString().trim();
            if (j.frames && Math.abs(got - j.frames) > 1) throw new Error(`expected ${j.frames} frames, file has ${got}; kept ${j.tmp}`);
            renameSync(j.tmp, j.out);
            res.end(`${j.out} (${got} frames)`);
          } else { res.statusCode = 404; res.end(); }
        } catch (e) {
          res.statusCode = 500;
          res.end(String(e));
        }
      });
    },
  };
}

// Multi-page site: the front page, the video player and the demo pages. export.html (the offline
// render) only works with the dev server, so it is left out of the build. base './' keeps every URL
// relative, so dist/ can be hosted from any folder.
export default defineConfig({
  base: './',
  plugins: [renderPipe()],
  build: {
    rollupOptions: {
      input: {
        index: here('index.html'),
        video: here('video.html'),
        singer: here('singer.html'),
        scenery: here('scenery.html'),
        crowd: here('crowd.html'),
        about: here('about.html'),
        'find-your-mate': here('find-your-mate.html'),
        'crab-team': here('crab-team.html'),
      },
    },
  },
});
