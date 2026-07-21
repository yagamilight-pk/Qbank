/* global process, console */

import { Buffer } from 'node:buffer';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { builtinModules } from 'node:module';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const stagingRoot = join(root, 'release', 'packaging-app');
const outputRoot = join(root, 'release', 'win-unpacked');
const outputTempRoot = join(root, 'release', 'win-unpacked.tmp');
const installerPath = join(root, 'release', 'STEPWISE-QBank-Extractor-Setup-0.1.0-x64.exe');
const rendererOutput = join(root, 'apps', 'desktop', 'out');
const certificateSha1 = process.env.STEPWISE_WINDOWS_CERTIFICATE_SHA1?.trim().toUpperCase();

if (certificateSha1 !== undefined && !/^[A-F0-9]{40}$/u.test(certificateSha1)) {
  throw new Error('STEPWISE_WINDOWS_CERTIFICATE_SHA1 must be a 40-character SHA-1 thumbprint.');
}

async function assertStandaloneBundle(path) {
  const source = await readFile(path, 'utf8');
  const importSpecifiers = [
    ...source.matchAll(/^\s*import(?:[^'";]*?\sfrom\s*)?['"]([^'"]+)['"]/gmu),
    ...source.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/gu),
    ...source.matchAll(/\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/gu),
  ].map((match) => match[1]);
  const builtins = new Set([
    ...builtinModules,
    ...builtinModules.map((name) => `node:${name}`),
  ]);
  const unexpected = importSpecifiers.filter(
    (specifier) =>
      specifier !== undefined &&
      !specifier.startsWith('.') &&
      specifier !== 'electron' &&
      !builtins.has(specifier),
  );
  if (unexpected.length > 0) {
    throw new Error(
      `Standalone bundle contains unpackaged runtime imports: ${[...new Set(unexpected)].join(', ')}`,
    );
  }
}

async function assertPreloadEntry(mainPath, preloadPath) {
  const [mainSource] = await Promise.all([
    readFile(mainPath, 'utf8'),
    readFile(preloadPath, 'utf8'),
  ]);
  if (!mainSource.includes('../preload/index.cjs')) {
    throw new Error(
      'The packaged main process does not reference the emitted preload/index.cjs.',
    );
  }
}

function segmentDistance(x, y, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSquared = dx * dx + dy * dy;
  const ratio =
    lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / lengthSquared));
  return Math.hypot(x - (x1 + ratio * dx), y - (y1 + ratio * dy));
}

function createStepwiseIcon() {
  const size = 256;
  const bitmapOffset = 22;
  const headerSize = 40;
  const pixelBytes = size * size * 4;
  const maskRowBytes = Math.ceil(size / 32) * 4;
  const imageBytes = headerSize + pixelBytes + maskRowBytes * size;
  const icon = Buffer.alloc(bitmapOffset + imageBytes);
  icon.writeUInt16LE(0, 0);
  icon.writeUInt16LE(1, 2);
  icon.writeUInt16LE(1, 4);
  icon.writeUInt8(0, 6);
  icon.writeUInt8(0, 7);
  icon.writeUInt8(0, 8);
  icon.writeUInt8(0, 9);
  icon.writeUInt16LE(1, 10);
  icon.writeUInt16LE(32, 12);
  icon.writeUInt32LE(imageBytes, 14);
  icon.writeUInt32LE(bitmapOffset, 18);
  icon.writeUInt32LE(headerSize, bitmapOffset);
  icon.writeInt32LE(size, bitmapOffset + 4);
  icon.writeInt32LE(size * 2, bitmapOffset + 8);
  icon.writeUInt16LE(1, bitmapOffset + 12);
  icon.writeUInt16LE(32, bitmapOffset + 14);
  icon.writeUInt32LE(0, bitmapOffset + 16);
  icon.writeUInt32LE(pixelBytes, bitmapOffset + 20);

  const railNodes = [76, 128, 180];
  const sPath = [
    [181, 72],
    [111, 72],
    [88, 91],
    [88, 113],
    [108, 130],
    [160, 130],
    [180, 147],
    [180, 174],
    [158, 190],
    [88, 190],
  ];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const cornerX = Math.max(48 - x, 0, x - (size - 49));
      const cornerY = Math.max(48 - y, 0, y - (size - 49));
      const inside = cornerX * cornerX + cornerY * cornerY <= 48 * 48;
      const gradient = Math.round(((x + y) / (size * 2)) * 30);
      let red = 10 + gradient;
      let green = 34 + gradient;
      let blue = 58 + gradient * 2;
      let alpha = inside ? 255 : 0;
      const onRail = Math.abs(x - 58) <= 5 && y >= 60 && y <= 196;
      const onNode = railNodes.some((nodeY) => Math.hypot(x - 58, y - nodeY) <= 13);
      let onLetter = false;
      for (let index = 1; index < sPath.length; index += 1) {
        const previous = sPath[index - 1];
        const current = sPath[index];
        if (
          previous !== undefined &&
          current !== undefined &&
          segmentDistance(x, y, previous[0], previous[1], current[0], current[1]) <= 11
        ) {
          onLetter = true;
          break;
        }
      }
      if (onRail || onNode) {
        red = 45;
        green = 212;
        blue = 191;
      }
      if (onLetter) {
        red = 245;
        green = 249;
        blue = 252;
      }
      const targetY = size - 1 - y;
      const offset = bitmapOffset + headerSize + (targetY * size + x) * 4;
      icon[offset] = blue;
      icon[offset + 1] = green;
      icon[offset + 2] = red;
      icon[offset + 3] = alpha;
    }
  }
  return icon;
}

await rm(stagingRoot, { recursive: true, force: true });
await rm(outputRoot, { recursive: true, force: true });
await rm(outputTempRoot, { recursive: true, force: true });
await rm(installerPath, { force: true });
await assertStandaloneBundle(join(rendererOutput, 'main', 'index.js'));
await assertStandaloneBundle(join(rendererOutput, 'preload', 'index.cjs'));
await assertPreloadEntry(
  join(rendererOutput, 'main', 'index.js'),
  join(rendererOutput, 'preload', 'index.cjs'),
);
await mkdir(stagingRoot, { recursive: true });
await mkdir(join(stagingRoot, 'build'), { recursive: true });
await cp(rendererOutput, join(stagingRoot, 'out'), { recursive: true });
await writeFile(join(stagingRoot, 'build', 'icon.ico'), createStepwiseIcon());
await writeFile(
  join(stagingRoot, 'package.json'),
  `${JSON.stringify(
    {
      name: 'stepwise-qbank-extractor',
      version: '0.1.0',
      description: 'Authorized, auditable offline question-bank extraction console.',
      author: 'STEPWISE',
      main: 'out/main/index.js',
      build: {
        appId: 'com.stepwise.qbankextractor',
        productName: 'STEPWISE QBank Extractor',
        electronVersion: '43.1.1',
        asar: true,
        directories: { output: '..' },
        files: ['out/**/*', 'package.json'],
        win: {
          target: ['nsis'],
          icon: 'build/icon.ico',
          artifactName: 'STEPWISE-QBank-Extractor-Setup-${version}-${arch}.${ext}',
          ...(certificateSha1 === undefined
            ? {}
            : {
                signtoolOptions: {
                  certificateSha1,
                },
              }),
        },
        nsis: {
          oneClick: false,
          allowToChangeInstallationDirectory: true,
          createDesktopShortcut: true,
          createStartMenuShortcut: true,
          shortcutName: 'STEPWISE QBank Extractor',
        },
      },
    },
    null,
    2,
  )}\n`,
  'utf8',
);

const command =
  process.platform === 'win32'
    ? join(root, 'apps', 'desktop', 'node_modules', '.bin', 'electron-builder.CMD')
    : join(root, 'apps', 'desktop', 'node_modules', '.bin', 'electron-builder');
const { ELECTRON_RUN_AS_NODE: _electronRunAsNode, ...cleanEnvironment } = process.env;
void _electronRunAsNode;
const spawnCommand = process.platform === 'win32' ? `"${command}"` : command;
// The command and arguments are generated locally and never include operator input.
// shell is required only because Windows cannot directly spawn a .CMD shim.
const child = spawn(spawnCommand, ['--win', 'nsis', '--projectDir', stagingRoot], {
  cwd: root,
  env: {
    ...cleanEnvironment,
    ...(certificateSha1 === undefined ? {} : { ELECTRON_BUILDER_OFFLINE: 'true' }),
    npm_config_user_agent: 'npm/10.9.3 node/22.0.0 win32 x64',
    npm_execpath: 'npm-cli.js',
  },
  shell: process.platform === 'win32',
  windowsHide: true,
  stdio: 'inherit',
});

child.on('error', (error) => {
  console.error(error);
  process.exitCode = 1;
});
child.on('exit', (code, signal) => {
  if (signal !== null) process.kill(process.pid, signal);
  else process.exitCode = code ?? 1;
});
