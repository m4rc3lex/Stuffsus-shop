/**
 * Stuffsus test runner.
 *
 * Starts an isolated instance of the API (temporary SQLite database and a copy
 * of wwwroot so uploads never touch the real project), then runs every suite
 * sequentially against it.
 *
 * Usage:
 *   npm test                 # build (Release) + run all suites
 *   npm test -- --only ui    # only suites whose name contains "ui" (comma = OR)
 *   TEST_BASE=http://localhost:5080 npm test   # use an already running server
 *
 * Environment:
 *   TEST_BASE    reuse a running server instead of starting one
 *   SKIP_BUILD   set to 1 to skip `dotnet build`
 *   KEEP_TMP     set to 1 to keep the temporary data/webroot folders
 */
import { spawn } from 'node:child_process';
import { cpSync, createWriteStream, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const suites = [
    'test-api.mjs',
    'test-features.mjs',
    'test-ui-features.mjs',
    'test-frontend.mjs',
    'test-frontend2.mjs',
    'test-upload.mjs',
    'test-bulk.mjs',
    'test-admin-sidebar.mjs',
    'test-admin-v12.mjs',
    'test-admin-ui-v12.mjs',
    'test-v13.mjs',
    'test-v14.mjs',
    'test-v15.mjs',
    'test-v16.mjs',
    'test-v17.mjs',
    'test-v18.mjs',
    'test-v19.mjs',
    'test-v20.mjs',
    'test-v21.mjs',
    'test-v22.mjs',
    'test-reviews.mjs',
];

const only = (() => {
    const index = process.argv.indexOf('--only');
    const value = index >= 0 ? (process.argv[index + 1] || '') : '';
    return value.split(',').map(s => s.trim()).filter(Boolean);
})();
const matches = name => only.length === 0 || only.some(fragment => name.includes(fragment));

const sleep = ms => new Promise(r => setTimeout(r, ms));

function freePort() {
    return new Promise((resolvePort, reject) => {
        const server = createServer();
        server.unref();
        server.on('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const { port } = server.address();
            server.close(() => resolvePort(port));
        });
    });
}

function run(command, args, options = {}) {
    return new Promise(resolveRun => {
        const child = spawn(command, args, { stdio: 'inherit', cwd: root, ...options });
        child.on('error', err => resolveRun({ code: 1, error: err }));
        child.on('exit', code => resolveRun({ code: code ?? 1 }));
    });
}

async function waitForHealth(base, server, logPath) {
    const deadline = Date.now() + 90000;
    while (Date.now() < deadline) {
        if (server.exitCode !== null) {
            throw new Error(`The API exited with code ${server.exitCode}. Log: ${logPath}`);
        }
        try {
            const res = await fetch(base + '/api/health');
            if (res.ok) {
                const body = await res.json();
                if (body.status === 'ok' && body.database) return;
            }
        } catch { /* server not ready yet */ }
        await sleep(500);
    }
    throw new Error(`The API did not become healthy in 90s. Log: ${logPath}`);
}

async function stopServer(server) {
    if (!server || server.exitCode !== null) return;
    const exited = new Promise(r => server.once('exit', r));
    server.kill('SIGTERM');
    const timer = setTimeout(() => server.kill('SIGKILL'), 5000);
    await exited;
    clearTimeout(timer);
}

async function main() {
    const selected = suites.filter(matches);
    if (selected.length === 0) {
        console.error(`No suite matches "--only ${only.join(',')}".`);
        process.exitCode = 1;
        return;
    }

    if (!existsSync(join(root, 'node_modules', 'jsdom'))) {
        console.error('Missing dependencies. Run `npm install` first.');
        process.exitCode = 1;
        return;
    }

    let externalBase = process.env.TEST_BASE;
    let server = null;
    let tempDir = null;
    let base = externalBase;

    if (!externalBase) {
        if (process.env.SKIP_BUILD !== '1') {
            console.log('Building the API in Release…');
            const build = await run('dotnet', [
                'build', 'backend/Stuffsus.Api/Stuffsus.Api.csproj',
                '-c', 'Release', '--nologo', '-v', 'quiet',
            ]);
            if (build.code !== 0) {
                console.error('Build failed; tests were not run.');
                process.exitCode = build.code;
                return;
            }
        }

        const port = await freePort();
        base = 'http://127.0.0.1:' + port;
        tempDir = mkdtempSync(join(tmpdir(), 'stuffsus-tests-'));
        const dataDir = join(tempDir, 'data');
        const webRoot = join(tempDir, 'wwwroot');
        mkdirSync(dataDir, { recursive: true });
        cpSync(join(root, 'wwwroot'), webRoot, { recursive: true });

        const logDir = join(root, 'tests', '.tmp');
        mkdirSync(logDir, { recursive: true });
        const logPath = join(logDir, 'server.log');
        const log = createWriteStream(logPath);
        log.write(`# ${new Date().toISOString()} ${base}\n# data: ${dataDir}\n# webroot: ${webRoot}\n\n`);

        const binary = join(root, 'backend', 'Stuffsus.Api', 'bin', 'Release', 'net11.0',
            process.platform === 'win32' ? 'Stuffsus.Api.exe' : 'Stuffsus.Api');
        const args = [
            '--urls', base,
            '--Logging:LogLevel:Default=Warning',
            '--Logging:LogLevel:Microsoft.EntityFrameworkCore=Warning',
        ];
        const env = {
            ...process.env,
            STUFFSUS_DATA_DIR: dataDir,
            STUFFSUS_WEBROOT: webRoot,
            STUFFSUS_SEED_DEMO: '1',
            STUFFSUS_ORIGINS: base + ',http://localhost:5080,http://127.0.0.1:5080',
            // The suite fires hundreds of auth and checkout requests in seconds;
            // keep the production defaults but remove the per-IP ceiling in tests.
            STUFFSUS_RATE_AUTH: '100000',
            STUFFSUS_RATE_CHECKOUT: '100000',
            STUFFSUS_RATE_UPLOAD: '100000',
        };
        console.log(`Starting the API on ${base} with an isolated database…`);
        server = existsSync(binary)
            ? spawn(binary, args, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] })
            : spawn('dotnet', ['run', '--project', 'backend/Stuffsus.Api/Stuffsus.Api.csproj',
                '-c', 'Release', '--no-build', '--', ...args], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
        server.stdout.pipe(log);
        server.stderr.pipe(log);

        try {
            await waitForHealth(base, server, logPath);
        } catch (error) {
            console.error(error.message);
            await stopServer(server);
            if (tempDir && process.env.KEEP_TMP !== '1') rmSync(tempDir, { recursive: true, force: true });
            process.exitCode = 1;
            return;
        }
        console.log('API ready.\n');
    } else {
        console.log('Running against TEST_BASE=' + base + '\n');
    }

    // Always tear the server down, even on Ctrl+C.
    const failures = [];
    const keepTemp = () => process.env.KEEP_TMP === '1' || failures.length > 0;
    const suiteEnv = { ...process.env, TEST_BASE: base };
    if (tempDir) {
        suiteEnv.TEST_DATA_DIR = join(tempDir, 'data');
        suiteEnv.TEST_WEBROOT = join(tempDir, 'wwwroot');
    }
    const cleanup = async () => {
        await stopServer(server);
        if (tempDir && !keepTemp()) rmSync(tempDir, { recursive: true, force: true });
    };
    process.once('SIGINT', async () => { await cleanup(); process.exit(130); });
    process.once('SIGTERM', async () => { await cleanup(); process.exit(143); });

    for (let i = 0; i < selected.length; i++) {
        const name = selected[i];
        console.log(`\n▶ [${i + 1}/${selected.length}] ${name}`);
        const started = Date.now();
        const result = await run(process.execPath, [join('tests', 'suites', name)], {
            env: suiteEnv,
        });
        const seconds = ((Date.now() - started) / 1000).toFixed(1);
        if (result.code === 0) {
            console.log(`✔ ${name} (${seconds}s)`);
        } else {
            console.log(`✘ ${name} (${seconds}s, exit ${result.code})`);
            failures.push(name);
        }
    }

    await cleanup();

    console.log('\n' + '─'.repeat(60));
    console.log(`${selected.length - failures.length}/${selected.length} suites passed`);
    if (failures.length > 0) {
        console.log('Failed: ' + failures.join(', '));
        console.log('Server log: tests/.tmp/server.log');
        if (tempDir) console.log('Temporary data kept at: ' + tempDir);
        process.exitCode = 1;
    }
}

await main();
