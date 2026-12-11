import { spawn } from 'node:child_process';

const extraArgs = process.argv.slice(2);

const fnProc = spawn(process.execPath, ['scripts/local-functions-server.mjs'], {
  stdio: 'inherit',
});

const ngProc = spawn(
  process.execPath,
  ['node_modules/@angular/cli/bin/ng.js', 'serve', '--proxy-config', 'proxy.conf.json', ...extraArgs],
  {
    stdio: 'inherit',
  },
);

function shutdown(code = 0) {
  if (!fnProc.killed) fnProc.kill();
  if (!ngProc.killed) ngProc.kill();
  process.exit(code);
}

fnProc.on('exit', (code) => {
  if (code && code !== 0) shutdown(code);
});

ngProc.on('exit', (code) => {
  shutdown(code ?? 0);
});

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
