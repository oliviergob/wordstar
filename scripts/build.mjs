/* One command to build (and optionally serve) WordDrop. Node only.

   npm run build                       build into generated/site
   npm start                           build, then serve at http://localhost:8000
   Options (after `--`):
     --output <dir>         output under generated/ (default generated/site; a previous build there is replaced)
     --allow-missing-audio  silent development build without recordings
     --skip-game            reuse the existing shooter build in games/polished-arcade-shooter/dist
     --serve                serve the result after building
     --port <number>        port for --serve (default 8000)
*/
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const gameDir = path.join(root, 'games/polished-arcade-shooter');

function parseArgs(argv) {
  const options = { output: path.join(root, 'generated/site'), allowMissingAudio: false, skipGame: false, serve: false, port: 8000 };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--output') options.output = path.resolve(argv[++i] ?? '');
    else if (arg === '--allow-missing-audio') options.allowMissingAudio = true;
    else if (arg === '--skip-game') options.skipGame = true;
    else if (arg === '--serve') options.serve = true;
    else if (arg === '--port') options.port = Number(argv[++i]);
    else throw new Error(`Unknown option: ${arg}`);
  }
  if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535) throw new Error('--port needs a number between 1 and 65535.');
  return options;
}

/* Use the npm that launched us when available, so no global npm is required. */
function npm(args, cwd = root) {
  const npmCli = process.env.npm_execpath;
  const [command, commandArgs, shell] = npmCli && /\.c?js$/.test(npmCli)
    ? [process.execPath, [npmCli, ...args], false]
    : ['npm', args, process.platform === 'win32'];
  const result = spawnSync(command, commandArgs, { cwd, stdio: 'inherit', shell });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  // First run on a fresh checkout: install pinned dependencies from the lockfiles.
  if (!fs.existsSync(path.join(root, 'node_modules/js-yaml'))) npm(['ci']);
  if (!options.skipGame) {
    if (!fs.existsSync(path.join(gameDir, 'node_modules'))) npm(['ci', '--ignore-scripts'], gameDir);
    npm(['--prefix', gameDir, 'run', 'build:embedded']);
  }

  const { assemble, serve } = await import('./site.mjs');
  const output = await assemble(options);
  if (options.serve) {
    await serve(output, { port: options.port });
    console.log(`\nWordDrop is running at http://localhost:${options.port}  (Ctrl+C to stop)`);
  }
}

main().catch(error => {
  console.error(`\nBuild failed: ${error.message}`);
  process.exit(1);
});
