const { spawn } = require('node:child_process');

process.title = 'zlab-launcher';

const workerCount = readPositiveInteger('WORKER_COUNT');
const workerLifetimeMs = readPositiveInteger('WORKER_LIFETIME_MS');
const exitDelayMs = readNonNegativeInteger('LAUNCHER_EXIT_DELAY_MS');

let spawnFailures = 0;

console.log(`launcher started: pid=${process.pid}, ppid=${process.ppid}`);

for (let workerIndex = 1; workerIndex <= workerCount; workerIndex += 1) {
  const worker = spawn('/bin/sleep', [String(workerLifetimeMs / 1_000)], {
    stdio: 'inherit',
  });

  worker.once('error', (error) => {
    spawnFailures += 1;
    console.error(`worker spawn failed: index=${workerIndex}, code=${error.code ?? 'unknown'}, message=${error.message}`);
  });

  console.log(`worker spawned: index=${workerIndex}, pid=${worker.pid}`);
  worker.unref();
}

setTimeout(() => {
  console.log(`launcher exiting: requestedWorkers=${workerCount}, spawnFailures=${spawnFailures}`);
  process.exit(spawnFailures === 0 ? 0 : 1);
}, exitDelayMs);

function readPositiveInteger(name) {
  const value = readInteger(name);

  if (value <= 0) {
    throw new Error(`${name} must be a positive integer; received ${value}.`);
  }

  return value;
}

function readNonNegativeInteger(name) {
  const value = readInteger(name);

  if (value < 0) {
    throw new Error(`${name} must be a non-negative integer; received ${value}.`);
  }

  return value;
}

function readInteger(name) {
  const rawValue = process.env[name];

  if (rawValue === undefined || !/^\d+$/.test(rawValue)) {
    throw new Error(`${name} must be an integer; received ${JSON.stringify(rawValue)}.`);
  }

  const value = Number(rawValue);

  if (!Number.isSafeInteger(value)) {
    throw new Error(`${name} must be a safe integer; received ${rawValue}.`);
  }

  return value;
}
