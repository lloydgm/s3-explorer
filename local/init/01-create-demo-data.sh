#!/bin/sh
set -eu

# Buckets may already exist when the Compose test volume is retained.
awslocal s3 mb s3://example-data-lake 2>/dev/null || true
awslocal s3 mb s3://example-reports 2>/dev/null || true

printf 'SKU,NAME\nSKU-001,Demo product\n' | awslocal s3 cp - s3://example-data-lake/published/products.csv
printf '[{"sku":"SKU-001","name":"Demo product"}]\n' | awslocal s3 cp - s3://example-data-lake/published/products.json
printf 'This is a locally seeded product-data fixture.\n' | awslocal s3 cp - s3://example-data-lake/published/README.txt
printf 'SKU,REGION,UNITS\nSKU-001,us-east-1,42\n' | awslocal s3 cp - s3://example-data-lake/published/2026/q3-inventory.csv

printf 'Local S3 Explorer test report\n' | awslocal s3 cp - s3://example-reports/monthly-report.txt
printf 'Quarterly report fixture\n' | awslocal s3 cp - s3://example-reports/quarterly-report.txt
printf '{"report":"summary","status":"approved"}\n' | awslocal s3 cp - s3://example-reports/report-summary.json
