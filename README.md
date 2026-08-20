# Docker PID Zombie Lab

這個 lab 用 Node.js 22 展示 container 的 orphan process 如何變成 zombie，以及 `init: true` 如何避免 PID 用量累積。

```text
app.js (Node application)
└─ launcher.js (Node；模擬 browser process，很快退出)
   ├─ /bin/sleep (外部 worker；模擬 renderer / utility process)
   ├─ /bin/sleep
   └─ /bin/sleep
```

`launcher.js` 是 Node 程式，但 worker 使用 Linux 內建的 `/bin/sleep`。這模擬 Node app 啟動外部 Chrome process，也避免每個 worker 的 Node threads 搶先吃完 PID quota。

## Prerequisites

- Docker Desktop 已啟動
- Docker Compose v2

預設每次實驗約 30 秒。所有 service 都限制為 `pids_limit: 64`、`mem_limit: 128m`；限制只套用在 Docker Desktop 的 Linux VM 內的 demo container，不會耗盡 macOS host PID
準備 3 個 terminal window

## Choose one Compose file

整次實驗只選其中一份檔案，不要混用指令。

| File                       | Command prefix                               |
| -------------------------- | -------------------------------------------- |
| `compose.yaml`             | `docker compose`                             |
| `docker-compose-long.yaml` | `docker compose -f docker-compose-long.yaml` |

以下每一步都同時列出兩種完整指令。

## 1. Without init：看到 zombie

### 要觀察什麼

這個實驗回答：**launcher 結束後，外部 worker 由誰當 parent？worker 結束後有沒有被回收？**

你要取得兩次 `inspect` 輸出：

| 時間點                         | 關鍵輸出                       | 代表的事實                                   |
| ------------------------------ | ------------------------------ | -------------------------------------------- |
| launcher 已結束、worker 還活著 | `state=S name=sleep`、`ppid=1` | worker 已被 reparent 給 container PID 1。    |
| worker 生命週期結束後          | `state=Z name=sleep`、`ppid=1` | worker 已結束，但 PID 1 沒有 `wait` 回收它。 |

### 1-1. Start the scenario

選一組執行：

```sh
# compose.yaml
docker compose --profile without-init up --build --force-recreate -d
```

```sh
# docker-compose-long.yaml
docker compose -f docker-compose-long.yaml --profile without-init up --build --force-recreate -d
```

### 1-2. Watch the lifecycle log

選一組執行。`-f` 是 follow：持續顯示新 log；按 `Ctrl-C` 只會停止看 log，不會停止 container。

```sh
# compose.yaml
docker compose logs -f without-init
```

```sh
# docker-compose-long.yaml
docker compose -f docker-compose-long.yaml logs -f without-init
```

看到這行後，launcher 已結束、worker 還有約 30 秒會存活：

```text
app is now idle; orphaned workers will finish later.
```

### 1-3. Inspect while workers are alive

開另一個 terminal，選一組執行：

```sh
# compose.yaml
docker compose exec -T without-init node src/inspect.js
```

```sh
# docker-compose-long.yaml
docker compose -f docker-compose-long.yaml exec -T without-init node src/inspect.js
```

預期可看到：

```text
pid1.cmdline=zlab-app
zombies=0
pid=<number> ppid=1 state=S name=sleep
```

`sleep` 的 `ppid=1` 表示 launcher 已退出，worker 已被 reparent 給 Node PID 1。

### 1-4. Inspect after workers exit

回到 log terminal，等它出現：

```text
worker lifetime elapsed; inspect now to see the final zombie count.
```

再次執行上一步相同的 inspect command。預期：

```text
pid1.cmdline=zlab-app
zombies=24
pid=<number> ppid=1 state=Z name=sleep
```

worker 已結束，但 Node PID 1 沒有回收它們的 process-table entry；因此 zombie 與 PID 用量留下來。

### 為什麼這能證明

Linux 的 `State: Z` 只會出現在 **process 已經結束、但 parent 尚未 `wait`** 的情況。兩次輸出合起來排除了兩個其他解釋：

- `state=S` 時的 `ppid=1` 排除「worker 仍由 launcher 管理」；launcher 已退出，worker 已交給 PID 1。
- `state=Z` 時的 `ppid=1` 排除「worker 只是還在執行」；它已結束，但 Node PID 1 沒有回收它的 exit status。

因此這個實驗證明：**這個 container 的 Node PID 1 會留下 orphan worker 的 zombie entry。**

## 2. With init：確認 tini 回收 zombie

### 要觀察什麼

這是實驗 1 的對照組。image、worker 數量、worker 存活時間、`pids_limit` 都相同；唯一改變是 Compose 的 `init: true`。

你要確認：

```text
pid1.cmdline=/sbin/docker-init ...
zombies=0
```

先停止並移除 `without-init`，再啟動有 `init: true` 的 service。`rm -s -f` 只處理指定 service，不會嘗試移除 network。

```sh
# compose.yaml
docker compose --profile without-init rm -s -f without-init
docker compose --profile with-init up --build --force-recreate -d
docker compose logs -f with-init
```

```sh
# docker-compose-long.yaml
docker compose -f docker-compose-long.yaml --profile without-init rm -s -f without-init
docker compose -f docker-compose-long.yaml --profile with-init up --build --force-recreate -d
docker compose -f docker-compose-long.yaml logs -f with-init
```

看到 `worker lifetime elapsed` 後，在另一個 terminal 選一組執行：

```sh
# compose.yaml
docker compose exec -T with-init node src/inspect.js
```

```sh
# docker-compose-long.yaml
docker compose -f docker-compose-long.yaml exec -T with-init node src/inspect.js
```

預期：

```text
pid1.cmdline=/sbin/docker-init -- docker-entrypoint.sh node src/app.js
zombies=0
```

這次 `tini` 是 PID 1。launcher 結束後，worker 被 reparent 到 tini；worker 結束後，tini 立即 `wait` 並回收它。

### 為什麼這能證明

與實驗 1 相比，唯一影響 reaping 責任的變因是 PID 1：

```text
without-init: Node is PID 1     → zombies=24
with-init:    tini is PID 1     → zombies=0
```

同一組 worker 都會先失去 launcher parent，再於 30 秒後結束。差異只出現在 PID 1 是否是 tini，所以這個對照證明：**`init: true` 讓 Docker 的 tini 回收 orphan worker，阻止 zombie PID 累積。**

## 3. Saturation：受控地碰到 PID limit

### 要觀察什麼

這個實驗回答：**當 PID quota 已滿，新的 process 會發生什麼事？**

它一次要求 96 個 worker，但 container 的 `pids.max=64`。重點不是觀察 zombie 數量，而是觀察：

```text
worker spawn failed: ... code=EAGAIN ...
```

這個 scenario 會故意讓 64 個 PID 都被用完。不要執行 `exec`，因為 container 可能沒有空間建立 inspection process；只看 host 的 log。

```sh
# compose.yaml
docker compose --profile with-init rm -s -f with-init
docker compose --profile saturation up --build --force-recreate -d
docker compose logs -f saturation
```

```sh
# docker-compose-long.yaml
docker compose -f docker-compose-long.yaml --profile with-init rm -s -f with-init
docker compose -f docker-compose-long.yaml --profile saturation up --build --force-recreate -d
docker compose -f docker-compose-long.yaml logs -f saturation
```

預期：

```text
worker spawn failed: ... code=EAGAIN ...
```

### 為什麼這能證明

`spawn /bin/sleep EAGAIN` 是 Node 從 Linux kernel 收到的建立 process 失敗結果。
在這個設定了 `pids_limit` 的實驗中，它證明 cgroup 的 PID/task 用量達到 pids.max 時，kernel 會拒絕建立新的 process，也就是如果主程式想要再新增 child process 會失敗，使原有功能故障

實驗 3 不證明 zombie 是怎麼累積的；那是實驗 1、2 的工作。它只證明 PID/task 用量達到 `pids.max` 後會出現的失敗結果。

```sh
# compose.yaml
docker compose down --remove-orphans
```

```sh
# docker-compose-long.yaml
docker compose -f docker-compose-long.yaml down --remove-orphans
```

## Reading the result

`src/inspect.js` 讀取 `/proc` 與 cgroup 檔案：

- `pid1.cmdline`：container 真正的 PID 1。
- `pids.current` / `pids.max`：PID/task 用量與上限。
- `zombies`：所有 `State: Z` process 的數量。
- `processes`：lab process 的 PID、PPID、state。

`docker compose exec` 會暫時建立一個 process，所以 `pids.current` 會稍高；`zombies` 不受影響。

## Clean up all demo containers

實驗結束時，啟用全部 profile 再執行一次 `down`。它會停止並移除 `without-init`、`with-init`、`saturation` 與它們使用的 network。

```sh
# compose.yaml
docker compose --profile without-init --profile with-init --profile saturation down --remove-orphans
```

```sh
# docker-compose-long.yaml
docker compose -f docker-compose-long.yaml --profile without-init --profile with-init --profile saturation down --remove-orphans
```

如果 Docker 仍顯示 `Network ... Resource is still in use`，先列出還連著該 network 的 container；不要直接刪除 network。

```sh
docker ps -a --filter network=docker-pid-zombie_default
```
