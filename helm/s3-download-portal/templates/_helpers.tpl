{{/* Expand the chart name. */}}
{{- define "s3-download-portal.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/* Create a release-qualified name. */}}
{{- define "s3-download-portal.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{- define "s3-download-portal.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "s3-download-portal.selectorLabels" -}}
app.kubernetes.io/name: {{ include "s3-download-portal.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{- define "s3-download-portal.labels" -}}
helm.sh/chart: {{ include "s3-download-portal.chart" . }}
{{ include "s3-download-portal.selectorLabels" . }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- with .Values.commonLabels }}
{{ toYaml . | nindent 0 }}
{{- end }}
{{- end }}

{{- define "s3-download-portal.serviceAccountName" -}}
{{- if .Values.serviceAccount.create }}
{{- default (include "s3-download-portal.fullname" .) .Values.serviceAccount.name }}
{{- else }}
{{- default "default" .Values.serviceAccount.name }}
{{- end }}
{{- end }}

{{- define "s3-download-portal.image" -}}
{{- $repository := .Values.image.repository -}}
{{- if .Values.image.registry -}}
{{- $repository = printf "%s/%s" (trimSuffix "/" .Values.image.registry) (trimPrefix "/" $repository) -}}
{{- end -}}
{{- if .Values.image.digest -}}
{{- printf "%s@%s" $repository .Values.image.digest -}}
{{- else -}}
{{- printf "%s:%s" $repository (default .Chart.AppVersion .Values.image.tag) -}}
{{- end -}}
{{- end }}

{{- define "s3-download-portal.bucketConfigName" -}}
{{- default (printf "%s-buckets" (include "s3-download-portal.fullname" .)) .Values.bucketConfig.existingConfigMap -}}
{{- end }}

{{- define "s3-download-portal.cliConfigName" -}}
{{- default (printf "%s-cli" (include "s3-download-portal.fullname" .)) .Values.cliConfig.existingConfigMap -}}
{{- end }}

{{- define "s3-download-portal.smtpSecretName" -}}
{{- default (printf "%s-smtp" (include "s3-download-portal.fullname" .)) .Values.smtp.existingSecret -}}
{{- end }}

{{- define "s3-download-portal.bucketConfigPath" -}}
{{- default (printf "%s/%s" (trimSuffix "/" .Values.bucketConfig.mountPath) .Values.bucketConfig.fileName) .Values.bucketConfig.pathOverride -}}
{{- end }}

{{- define "s3-download-portal.cliConfigPath" -}}
{{- default (printf "%s/%s" (trimSuffix "/" .Values.cliConfig.mountPath) .Values.cliConfig.fileName) .Values.cliConfig.pathOverride -}}
{{- end }}
