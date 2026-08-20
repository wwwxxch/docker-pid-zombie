const { spawn } = require('node:child_process');
const path = require('node:path');

process.title = 'zlab-app';

const workerCount = readPositiveInteger('WORKER_COUNT', 24);
const workerLifetimeMs = readPositiveInteger('WORKER_LIFETIME_MS', 30_000);
const launcherExitDelayMs = readNonNegativeInteger('LAUNCHER_EXIT_DELAY_MS', 100);
const launcherPath = path.join(__dirname, 'launcher.js');

console.log(`app started: pid=${process.pid}, ppid=${process.ppid}`);
console.log(
  `starting launcher: workers=${workerCount}, workerLifetimeMs=${workerLifetimeMs}, launcherExitDelayMs=${launcherExitDelayMs}`,
);

const launcher = spawn(process.execPath, [launcherPath], {
  env: {
    ...process.env,
    WORKER_COUNT: String(workerCount),
    WORKER_LIFETIME_MS: String(workerLifetimeMs),
    LAUNCHER_EXIT_DELAY_MS: String(launcherExitDelayMs),
  },
  stdio: 'inherit',
});

launcher.once('error', (error) => {
  throw new Error(`launcher could not start: ${error.message}`, { cause: error });
});

launcher.once('exit', (code, signal) => {
  console.log(`launcher exited: code=${code ?? 'null'}, signal=${signal ?? 'none'}`);
  console.log('app is now idle; orphaned workers will finish later.');

  setTimeout(() => {
    console.log('worker lifetime elapsed; inspect now to see the final zombie count.');
  }, workerLifetimeMs + 500);
});

// Keep the application alive after its known child has exited. At this point it
// has no direct relationship with the workers created by launcher.js.
setInterval(() => {}, 2_147_483_647);

function readPositiveInteger(name, defaultValue) {
  const value = readInteger(name, defaultValue);

  if (value <= 0) {
    throw new Error(`${name} must be a positive integer; received ${value}.`);
  }

  return value;
}

function readNonNegativeInteger(name, defaultValue) {
  const value = readInteger(name, defaultValue);

  if (value < 0) {
    throw new Error(`${name} must be a non-negative integer; received ${value}.`);
  }

  return value;
}

function readInteger(name, defaultValue) {
  const rawValue = process.env[name];

  if (rawValue === undefined) {
    return defaultValue;
  }

  if (!/^\d+$/.test(rawValue)) {
    throw new Error(`${name} must be an integer; received ${JSON.stringify(rawValue)}.`);
  }

  const value = Number(rawValue);

  if (!Number.isSafeInteger(value)) {
    throw new Error(`${name} must be a safe integer; received ${rawValue}.`);
  }

  return value;
}
