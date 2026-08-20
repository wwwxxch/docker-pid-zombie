const fs = require('node:fs');
const path = require('node:path');

const showAll = process.argv.includes('--all');
const processes = listProcesses();
const zombies = processes.filter((processInfo) => processInfo.state === 'Z');
const visibleProcesses = showAll
  ? processes
  : processes.filter((processInfo) => isLabProcess(processInfo) || processInfo.state === 'Z');

console.log(`pid1.cmdline=${readCmdline(1)}`);
console.log(`pids.current=${readCgroupValue('pids.current')}`);
console.log(`pids.max=${readCgroupValue('pids.max')}`);
console.log(`zombies=${zombies.length}`);
console.log('processes:');

for (const processInfo of visibleProcesses) {
  console.log(
    `pid=${processInfo.pid} ppid=${processInfo.parentPid} state=${processInfo.state} name=${processInfo.name}`,
  );
}

function listProcesses() {
  return fs.readdirSync('/proc', { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^\d+$/.test(entry.name))
    .map((entry) => readProcess(Number(entry.name)))
    .filter((processInfo) => processInfo !== undefined)
    .sort((left, right) => left.pid - right.pid);
}

function readProcess(pid) {
  let status;

  try {
    status = fs.readFileSync(path.join('/proc', String(pid), 'status'), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      return undefined;
    }

    throw error;
  }

  return {
    pid,
    name: readRequiredStatusValue(status, 'Name'),
    state: readRequiredStatusValue(status, 'State').split(/\s+/)[0],
    parentPid: readRequiredStatusValue(status, 'PPid'),
  };
}

function isLabProcess(processInfo) {
  return processInfo.name.startsWith('zlab-') || processInfo.name === 'sleep';
}

function readRequiredStatusValue(status, fieldName) {
  const line = status.split('\n').find((candidate) => candidate.startsWith(`${fieldName}:`));

  if (line === undefined) {
    throw new Error(`Could not read ${fieldName} from /proc status.`);
  }

  return line.slice(fieldName.length + 1).trim();
}

function readCmdline(pid) {
  const cmdline = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').replaceAll('\0', ' ').trim();

  if (cmdline.length === 0) {
    throw new Error(`Could not read a command line for PID ${pid}.`);
  }

  return cmdline;
}

function readCgroupValue(fileName) {
  return fs.readFileSync(`/sys/fs/cgroup/${fileName}`, 'utf8').trim();
}
