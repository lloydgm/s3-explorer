# S3 Explorer

A secure, read-only web interface for browsing and downloading Amazon S3 objects.

S3 Explorer runs on Node.js and lists only the buckets you configure. The Kubernetes workload role controls access to those buckets. Users sign in through oauth2-proxy and do not need individual long-lived IAM access keys.

S3 Explorer can also issue tightly scoped, short-lived AWS CLI credentials to approved users. Users who are not approved can submit an access request to an administrator by email.

## Contents

- [Features](#features)
- [Architecture](#architecture)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Configuration files and Helm values](#configuration-files-and-helm-values)
- [AWS and Kubernetes deployment](#aws-and-kubernetes-deployment)
- [Security checklist](#security-checklist)
- [Development and testing](#development-and-testing)
- [Continuous integration](#continuous-integration)
- [Logging](#logging)
- [Repository layout](#repository-layout)
- [License](#license)

## Features

- Presents only the buckets allowlisted in a ConfigMap, with friendly names, descriptions, and optional prefix restrictions.
- Provides a collapsible, lazy-loading folder tree alongside the object browser.
- Supports system-aware light and dark themes with a persistent user toggle.
- Supports individual object, multi-object, and recursive folder downloads.
- Redirects single-object downloads to a presigned S3 URL so file bytes bypass the Node.js server.
- Streams multi-object ZIP archives with backpressure and bounded concurrency.
- Refuses web downloads above a configurable size and directs users to the CLI workflow.
- Issues short-lived, bucket-scoped STS credentials only to allowlisted identities.
- Shows copy-ready AWS CLI verification, browsing, and download commands with generated credentials.
- Emails CLI-access requests through a configurable SMTP relay.
- Emits structured JSON request and security-audit logs.
- Includes a complete local environment using LocalStack and Mailpit.

## Architecture

```mermaid
flowchart LR
    User[Browser or AWS CLI]
    Proxy[oauth2-proxy]
    Explorer[S3 Explorer]
    Config[ConfigMaps]
    S3[Amazon S3]
    STS[AWS STS]
    SMTP[SMTP relay]

    User --> Proxy --> Explorer
    Config --> Explorer
    Explorer --> S3
    Explorer --> STS
    Explorer --> SMTP
    Explorer -. presigned URL .-> User
```

The bucket configuration defines what S3 Explorer presents and may further restrict prefixes. AWS IAM remains the authorization boundary and must independently grant the workload role access to every configured bucket.

## Quick start

Requirements:

- Docker Engine with Docker Compose v2
- Ports `3000`, `4566`, `1025`, and `8025` available locally

Start the isolated local environment:

```sh
docker compose -f local/docker-compose.yml up --build
```

Open:

- S3 Explorer: <http://localhost:3000>
- Mailpit inbox: <http://localhost:8025>

LocalStack creates sample buckets, folders, and objects automatically. Authentication is disabled and AWS credentials are test-only values in this environment. Do not expose the local stack outside a developer workstation.

Stop the environment with:

```sh
docker compose -f local/docker-compose.yml down
```

Add `-v` to delete the LocalStack volume and recreate the sample data on the next start.

## Configuration

### Application and AWS

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP listener port. |
| `AWS_REGION` | `us-east-1` | Region used by S3 and STS clients. |
| `AWS_CA_BUNDLE` | unset | Absolute path to a PEM CA bundle for S3 and STS HTTPS connections. |
| `S3_ENDPOINT` | AWS endpoint | Custom S3 endpoint, primarily for LocalStack. Also enables path-style requests. |
| `S3_PRESIGN_ENDPOINT` | `S3_ENDPOINT`/AWS endpoint | Browser-reachable endpoint used when producing presigned URLs. |
| `STS_ENDPOINT` | AWS endpoint | Custom STS endpoint, primarily for LocalStack. |
| `BUCKET_CONFIG_PATH` | `/app/config/buckets.json` | Path to the bucket allowlist, presentation metadata, and prefix restrictions. |
| `CLI_ALLOWLIST_PATH` | `/app/config/cli-allowlist.json` | Path to the CLI credential allowlist and session configuration. |
| `SHUTDOWN_TIMEOUT_MS` | `25000` | Time allowed for active requests to drain after SIGTERM before connections are forcibly closed. Keep this below the pod termination grace period. |

For a private AWS endpoint or TLS-inspecting proxy, mount the organization CA file and set `AWS_CA_BUNDLE` to its absolute path. This CA bundle replaces Node's default trust list for AWS SDK clients, so it must contain every required issuing CA. The process fails during startup if the file cannot be read.

### Authentication

| Variable | Default | Purpose |
| --- | --- | --- |
| `OAUTH_USER_HEADER` | `x-auth-request-email` | Trusted identity header set by oauth2-proxy. It takes precedence when present. |
| `OAUTH_JWT_HEADER` | `x-auth-request-access-token` | Header containing the fallback JWT. |
| `OAUTH_JWT_CLAIM` | `email` | Identity claim in the fallback JWT; nested paths such as `user.email` are supported. |
| `AUTH_DISABLED` | `false` | Set exactly to `true` to bypass identity validation for local development only. |
| `AUTH_DISABLED_USER` | `local-user` | Identity assigned while authentication is disabled. |
| `ALLOW_CLI_WITH_AUTH_DISABLED` | `false` | Allows an allowlisted local identity to request CLI credentials. Never enable this in a deployed environment. |

The fallback JWT is decoded but not independently verified because oauth2-proxy is expected to validate it. S3 Explorer must therefore be unreachable except through the proxy, and the proxy or ingress must remove client-supplied identity and token headers before setting trusted values.

### Download limits

| Variable | Default | Purpose |
| --- | --- | --- |
| `MAX_DOWNLOAD_BYTES` | `2147483648` (2 GiB) | Largest single object or estimated uncompressed ZIP available through the web UI. |
| `MAX_ARCHIVE_OBJECTS` | `100` | Maximum objects in one archive. |
| `MAX_CONCURRENT_ARCHIVES` | `2` | Active ZIP streams allowed per application replica. |
| `ZIP_COMPRESSION_LEVEL` | `0` | Compression level from 0–9; store mode (`0`) minimizes CPU for large or compressed files. |

The server checks authoritative S3 object sizes before starting. Oversized selections instruct the user to use temporary CLI credentials. A direct object download uses S3, while a ZIP archive passes through S3 Explorer one object stream at a time and is aborted when the browser disconnects.

### Access-request email

| Variable | Default | Purpose |
| --- | --- | --- |
| `ACCESS_REQUEST_ADMIN_EMAIL` | required to send | Administrator or group mailbox receiving requests. |
| `ACCESS_REQUEST_FROM_EMAIL` | admin email | Envelope sender accepted by the SMTP relay. |
| `ACCESS_REQUEST_COOLDOWN_SECONDS` | `300` | Per-replica cooldown between requests from one identity. |
| `SMTP_HOST` | required to send | SMTP relay hostname or address. |
| `SMTP_PORT` | `465` when secure; otherwise `587` | SMTP relay port. Port `25` is supported when configured explicitly. |
| `SMTP_SECURE` | `false` | Enables implicit TLS, normally on port 465. |
| `SMTP_REQUIRE_TLS` | `false` | Requires STARTTLS, commonly on port 587. |
| `SMTP_DISABLE_STARTTLS` | `false` | Disables STARTTLS for a trusted plaintext relay, commonly on port 25. |
| `SMTP_TLS_REJECT_UNAUTHORIZED` | `true` | Set to `false` only for controlled tests using an untrusted certificate. |
| `SMTP_TLS_SERVERNAME` | unset | TLS server name when it differs from `SMTP_HOST`. |
| `SMTP_CA_BUNDLE` | unset | Absolute path to a PEM CA bundle used only for SMTP TLS. |
| `SMTP_USER` | unset | Optional SMTP username. |
| `SMTP_PASSWORD` | unset | Optional SMTP password; inject this from a Kubernetes Secret. |

Typical SMTP combinations are:

| Mode | Settings |
| --- | --- |
| STARTTLS | `SMTP_PORT=587`, `SMTP_REQUIRE_TLS=true` |
| Implicit TLS | `SMTP_PORT=465`, `SMTP_SECURE=true` |
| Trusted plaintext relay | `SMTP_PORT=25`, `SMTP_DISABLE_STARTTLS=true` |

The CLI-access request form appears only after credential generation is denied. Successful submissions include the supplied name, email, reason, and authenticated identity.

## Configuration files and Helm values

### Bucket metadata

[`config/buckets.json`](config/buckets.json) defines the bucket allowlist and optional presentation metadata:

```json
{
  "buckets": {
    "example-data-lake": {
      "label": "Product data lake",
      "description": "Curated product and reference data",
      "prefixes": ["published/"]
    }
  }
}
```

The keys under `buckets` define the bucket allowlist. Only those buckets appear in the dropdown; the workload role must independently have `s3:ListBucket` and `s3:GetObject` permissions for them. An optional `prefixes` list further restricts browsing and web downloads for that bucket.

### CLI allowlist

[`config/cli-allowlist.json`](config/cli-allowlist.json) controls temporary credential issuance:

```json
{
  "users": ["analyst@example.com"],
  "durationSeconds": 3600,
  "allowedBuckets": ["example-data-lake", "example-reports"]
}
```

Identities are compared case-insensitively. Session duration is clamped to 15–60 minutes. The application uses the `AWS_ROLE_ARN` injected by EKS IRSA and the AWS SDK's injected workload credentials to assume a restricted session of the ServiceAccount role. No CLI role ARN is supplied through `cliConfig` or its ConfigMap. The application attaches an inline STS session policy limited to `s3:ListBucket` and `s3:GetObject` on `allowedBuckets`; the resulting permissions are the intersection of this policy and the ServiceAccount role's own policy.

The Helm chart renders both JSON documents from `bucketConfig` and `cliConfig` in [`values.yaml`](helm/s3-explorer/values.yaml). It also supports externally managed ConfigMaps through `bucketConfig.existingConfigMap` and `cliConfig.existingConfigMap`. Chart-managed configuration changes update Deployment checksums and automatically roll the pods so the files are reloaded.

## AWS and Kubernetes deployment

For an existing Helm release, follow the [upgrade instructions](helm/s3-explorer/README.md#upgrading-an-existing-release) to preserve resource names and the IRSA service account.

1. Build and publish the runtime image:

   ```sh
   docker build --target runtime -t registry.example.com/platform/s3-explorer:1.0.0 .
   docker push registry.example.com/platform/s3-explorer:1.0.0
   ```

2. Copy [`examples/values-production.yaml`](helm/s3-explorer/examples/values-production.yaml) and set the ServiceAccount name or annotations, bucket names, SMTP settings, and oauth2-proxy selectors for the environment.
3. Select the exact application image using independent registry, repository, and tag values:

   ```yaml
   image:
     registry: registry.example.com
     repository: platform/s3-explorer
     tag: "1.0.0"
   ```

4. Attach a least-privilege version of the [example IAM policy](helm/s3-explorer/examples/iam-policy.json) to the workload role and associate that role with the preconfigured ServiceAccount using EKS IRSA. CLI credential generation relies on IRSA injecting `AWS_ROLE_ARN`.
5. To enable CLI credentials, configure the ServiceAccount role to trust itself for `sts:AssumeRole` and `sts:SetSourceIdentity`. S3 Explorer uses the authenticated identity as the source identity and restricts each session to `cliConfig.allowedBuckets`. EKS IRSA must inject `AWS_ROLE_ARN`; no role ARN is configured in the Helm release.
6. Install the chart:

   ```sh
   helm upgrade --install s3-explorer ./helm/s3-explorer \
     --namespace s3-explorer \
     --create-namespace \
     --values values-production.yaml
   ```

7. Configure oauth2-proxy and ingress to route authenticated traffic to the chart's Service. The chart intentionally creates no Ingress because direct access would bypass the trusted authentication boundary.

Every application environment variable and the principal Kubernetes workload controls are configurable through the chart. See the [chart documentation](helm/s3-explorer/README.md) and its fully commented [`values.yaml`](helm/s3-explorer/values.yaml).

The workload role needs only the permissions represented by the sample policy:

- `s3:ListBucket` for permitted buckets.
- `s3:GetObject` for permitted object paths.
- `sts:AssumeRole` and `sts:SetSourceIdentity` on itself when CLI credential generation is enabled.

## Security checklist

- Ensure clients cannot route directly to S3 Explorer and bypass oauth2-proxy.
- Strip inbound identity/JWT headers before oauth2-proxy supplies trusted values.
- Keep `AUTH_DISABLED` and `ALLOW_CLI_WITH_AUTH_DISABLED` unset in deployed environments.
- Keep the ServiceAccount role least-privileged and permit self-assumption only when CLI credential generation is enabled; S3 Explorer applies the configured S3 session policy to issued credentials.
- Put SMTP credentials and other secrets in Kubernetes Secrets, never ConfigMaps or source control.
- Treat displayed STS credentials as secrets; they are shown once and should be allowed to expire.
- Set ingress and load-balancer timeouts and body limits deliberately.
- Review the container and dependency scan results before merging.
- Follow [SECURITY.md](SECURITY.md) when reporting a vulnerability.

## Development and testing

Local Node.js development requires Node.js 24 or newer and an AWS credential provider such as a profile, IRSA, or environment credentials.

```sh
npm ci
npm run test:ci
AWS_PROFILE=your-profile \
  BUCKET_CONFIG_PATH=config/buckets.json \
  CLI_ALLOWLIST_PATH=config/cli-allowlist.json \
  OAUTH_USER_HEADER=x-user-email \
  node src/server.js
```

For this header-based development mode, send `X-User-Email: analyst@example.com`. Never expose that listener to untrusted clients because the header can be forged without a trusted proxy.

Useful checks:

```sh
npm run check
npm test
npm audit --omit=dev --audit-level=high
docker build --target test .
docker build --target runtime .
```

## Continuous integration

The repository includes equivalent pipelines for both hosting platforms:

- [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs exact installs, syntax checks, unit tests, dependency auditing, Helm lint/render checks, test and runtime image builds, a runtime smoke test, and Trivy repository/image scans.
- [`.gitlab-ci.yml`](.gitlab-ci.yml) runs the same categories as separate test, Helm, build, and security jobs. Its container build uses Docker-in-Docker, so the GitLab runner must permit the DinD service.
- [`.github/dependabot.yml`](.github/dependabot.yml) checks npm, Docker, and GitHub Actions dependencies weekly.

Both security pipelines fail on fixed high or critical vulnerabilities. Trivy is pinned to an immutable multi-platform image digest so the scanner cannot change without a reviewed repository update.

## Logging

Every HTTP response produces a structured JSON log containing a request ID, method, path, status, duration, and authenticated identity. Query strings, request bodies, AWS keys, and session tokens are excluded.

Additional audit events include `cli_credentials_denied`, `cli_credentials_issued`, `access_request_sent`, `web_download_too_large`, and `request_error`. Use the `X-Request-Id` response header to correlate a browser error with container logs.

```sh
kubectl logs deployment/s3-explorer -f
docker compose -f local/docker-compose.yml logs -f s3-explorer
```

## Repository layout

| Path | Contents |
| --- | --- |
| `src/` | Express application, AWS services, authentication, mail, and logging. |
| `public/` | Browser interface and static assets. |
| `test/` | Node test-runner unit tests. |
| `config/` | Local example bucket metadata and CLI allowlist. |
| `local/` | Docker Compose, LocalStack initialization, and Mailpit setup. |
| `helm/` | Configurable Helm chart, production values example, and IAM-policy example. |

## License

S3 Explorer is licensed under the [Apache License, Version 2.0](LICENSE).
