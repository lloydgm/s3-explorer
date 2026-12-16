# S3 Explorer Helm chart

This chart installs S3 Explorer, its ServiceAccount, Service, bucket and CLI ConfigMaps, and an oauth2-proxy-restricted NetworkPolicy. Horizontal autoscaling and a PodDisruptionBudget are optional.

## Install

Create a values file for the environment, then install or upgrade the release:

```sh
helm upgrade --install s3-explorer ./helm/s3-explorer \
  --namespace s3-explorer \
  --create-namespace \
  --values values-production.yaml
```

To select a specific registry and immutable application version directly:

```sh
helm upgrade --install s3-explorer ./helm/s3-explorer \
  --namespace s3-explorer \
  --create-namespace \
  --set image.registry=registry.example.com \
  --set image.repository=platform/s3-explorer \
  --set-string image.tag=1.2.3
```

`image.digest` takes precedence over `image.tag` when set. Private registries can be configured with `imagePullSecrets`.

### Upgrading an existing release

When upgrading from an earlier chart name, keep the existing release name and namespace. Update the values file you already use for that release.

- Set `image.repository` to the repository where you published the new image, such as `platform/s3-explorer`. An explicit value in an older file overrides the new chart default. Check the tag or digest too.
- Keep your existing `nameOverride`. If it was empty, set it to the previous chart name to preserve resource names and immutable Deployment selectors. Retain any `fullnameOverride`.
- Keep the existing `serviceAccount.create`, `serviceAccount.name`, and `smtp.existingSecret` settings so the pods continue using the same IRSA identity and SMTP Secret.

## Configuration groups

All application environment variables and workload settings are represented in [`values.yaml`](values.yaml):

| Values path | Purpose |
| --- | --- |
| `image.*` | Registry, repository, tag, digest, and pull policy. |
| `serviceAccount.*` | ServiceAccount creation, name, token mounting, and IRSA/workload-identity annotations. |
| `aws.*` | AWS region, endpoints, and custom CA bundle path. |
| `auth.*` | oauth2-proxy headers, JWT claim, and local authentication bypass controls. |
| `download.*` | Web download size, object-count, archive concurrency, and ZIP compression limits. |
| `shutdownTimeoutMs` | Graceful request-drain timeout after SIGTERM; keep below `terminationGracePeriodSeconds`. |
| `accessRequest.*` | Administrator address, sender, and request cooldown. |
| `smtp.*` | SMTP address, port, credentials, and TLS behavior. |
| `bucketConfig.*` | Bucket allowlist, friendly metadata, prefix restrictions, file paths, and existing ConfigMap support. |
| `cliConfig.*` | Allowlisted users, session duration, bucket scope, and existing ConfigMap support. |
| `networkPolicy.*` | Allowed ingress sources, additional ingress, and optional egress rules. |
| `autoscaling.*` | HorizontalPodAutoscaler settings. |
| `podDisruptionBudget.*` | Voluntary disruption availability controls. |
| `resources`, scheduling, probes, and security contexts | Kubernetes runtime controls. |
| `extraEnv`, `extraEnvFrom`, `extraVolumes`, `extraVolumeMounts` | Organization-specific extensions. |

See [`examples/values-production.yaml`](examples/values-production.yaml) for a production-oriented starting point.

## AWS workload role

For a preconfigured ServiceAccount, set `serviceAccount.create=false` and provide `serviceAccount.name`. With EKS IRSA, AWS injects both the workload credentials and `AWS_ROLE_ARN` into the pod. The chart does not accept an IAM role ARN in `cliConfig`.

When CLI credential generation is enabled, S3 Explorer assumes a restricted session of that injected role. The role must allow and trust itself for `sts:AssumeRole` and `sts:SetSourceIdentity`. The session policy further limits access to `cliConfig.allowedBuckets`. If `AWS_ROLE_ARN` is not injected, browser access continues to use the AWS SDK credential chain, but CLI credential requests return HTTP 503.

## Secrets

Use a pre-created Secret for SMTP credentials whenever possible:

```sh
kubectl -n s3-explorer create secret generic s3-explorer-smtp \
  --from-literal=smtp-password='replace-me'
```

```yaml
smtp:
  existingSecret: s3-explorer-smtp
  passwordSecretKey: smtp-password
```

Setting `smtp.password` makes the chart create a Secret, but the value is then present in Helm release metadata and should not be used for production secrets.

## Existing ConfigMaps

Set `bucketConfig.existingConfigMap` or `cliConfig.existingConfigMap` to reuse externally managed ConfigMaps. They must contain keys matching the configured `fileName` values. When the chart manages these ConfigMaps, configuration checksums automatically roll the Deployment after a change.

## Custom CA bundles

Set `aws.caBundlePath` or `smtp.caBundlePath` and use `extraVolumes` plus `extraVolumeMounts` to mount the corresponding Secret or ConfigMap. For example:

```yaml
aws:
  caBundlePath: /etc/s3-explorer-ca/ca.pem
extraVolumes:
  - name: s3-explorer-ca
    secret:
      secretName: organization-ca
extraVolumeMounts:
  - name: s3-explorer-ca
    mountPath: /etc/s3-explorer-ca
    readOnly: true
```

## Authentication boundary

The chart deliberately does not create an Ingress. The application trusts identity headers supplied by oauth2-proxy, so direct client access must be prevented. Keep `networkPolicy.enabled=true` and adjust `networkPolicy.ingressFrom` to match the proxy namespace and labels, or enforce an equivalent policy outside this chart.
