# Anonymous usage telemetry

Self-hosted, open-source Browserless sends a small usage report by default when it starts, every 24 hours while it runs, and when it shuts down gracefully. This helps us understand which versions and images people use and how busy their instances are. Failed sends do not block startup or retry.

## What Browserless sends

| Field              | Value                                                                                                                                                                                                                                          |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema`           | Payload schema version, currently `1`.                                                                                                                                                                                                         |
| `event`            | `instance_started`, `instance_heartbeat`, or `instance_stopped`.                                                                                                                                                                               |
| `instance_id`      | Random UUID v4, reused when stored in the data directory or explicitly set.                                                                                                                                                                    |
| `version`          | Browserless package version.                                                                                                                                                                                                                   |
| `image`            | `chromium`, `chrome`, `edge`, `firefox`, `webkit`, `multi`, `sdk`, or `npm` when no recognized image is set.                                                                                                                                   |
| `arch`             | CPU architecture as reported by Node.js.                                                                                                                                                                                                       |
| `node`             | Node.js version.                                                                                                                                                                                                                               |
| `cpus`             | Number of logical CPUs reported by Node.js.                                                                                                                                                                                                    |
| `memory_gb`        | Total system memory reported by Node.js, rounded to the nearest GiB.                                                                                                                                                                           |
| `uptime_hours`     | Process uptime in hours, rounded to one decimal.                                                                                                                                                                                               |
| `id_persisted`     | Whether the ID came from the existing dotfile or `TELEMETRY_INSTANCE_ID`.                                                                                                                                                                      |
| `ci`               | Whether a recognized CI environment marker is set.                                                                                                                                                                                             |
| `kubernetes`       | Whether a Kubernetes environment marker is set.                                                                                                                                                                                                |
| `token_set`        | Whether a Browserless token is configured. The token itself is never sent.                                                                                                                                                                     |
| `concurrent_limit` | Configured maximum concurrent sessions, if within the supported range.                                                                                                                                                                         |
| `sessions`         | `successful`, `error`, `timedout`, `queued`, and `rejected` counts since the previous report, plus `max_concurrent`, the highest number of sessions running at once since startup. Omitted if custom metrics do not provide lifetime counters. |

The report does not include IP addresses, hostnames, visited URLs, tokens, raw environment variable values, scripts, user agents, or error messages. Like any HTTPS server, the receiver sees the source IP at the network layer; the telemetry records do not include it.

## Turn it off or preview it

Set `DISABLE_TELEMETRY=true` or `DO_NOT_TRACK=1` before starting Browserless to turn off all reporting. For example:

```sh
docker run --rm -p 3000:3000 -e DISABLE_TELEMETRY=true ghcr.io/browserless/chromium
```

Set `TELEMETRY_DEBUG=true` to print the JSON reports in the local logs without sending them. The opt-out settings take precedence over preview mode.

Browserless tries to save the random ID as `.browserless-telemetry-id` in its data directory. Without a writable, persistent directory, the ID can change on restart. Set `TELEMETRY_INSTANCE_ID` to a UUID v4 to use a stable ID instead.

## Where the reports go

The default destination is `https://api.browserless.io/v1/oss/telemetry`. Set `TELEMETRY_URL` to send to a different receiver. Browserless retains reports it receives for 13 months. To request deletion, email [support@browserless.io](mailto:support@browserless.io) with your `instance_id` from preview mode.
